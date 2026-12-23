"""Upgrade preservation policy: all old business cells, plus independently checked version metadata."""
import copy
import time
from contextlib import ExitStack, closing
from datetime import datetime, timezone
from pathlib import Path

from boundary import digest, require
from d1_snapshot import PreservationMismatch, export_database, open_snapshot, prove_preserved, row_hashes
from normal_inbox_preservation import prove_normal_sync
from object_snapshot import business_inventory, read_business_objects
from snapshot_bundle import private_directory


PLATFORM_TRANSIENT_TABLES = (
    'auth_rate_limits',
    'naccount_auth_codes',
    'normal_inbox_cleanup_state',
    'agent_inbox_cleanup_state',
    'outbox_cleanup_state',
    'google_oauth_attempts',
    'agent_google_oauth_attempts',
)


# Do not expose arbitrary schema identifiers, values, hashes or counts in public receipts.
RECEIPT_TABLES = frozenset('''
    settings address raw_mails raw_mail_resources mail_delete_operations address_delete_operations
    users sessions api_keys mailboxes messages outgoing_messages provider_health provider_sync_cursors
    provider_overrides normal_accounts normal_inbox_state normal_inbox_batches normal_inbox_requests
    normal_inbox_messages normal_inbox_search normal_message_state normal_server_folder_state
    normal_server_folder_catalogs normal_server_folder_sync_requests normal_inbox_object_deletions
    google_oauth_grants agent_inbox_automation agent_followups agent_inbox_state agent_inbox_requests
    agent_inbox_batches agent_incoming_messages agent_google_oauth_grants send_jobs normal_send_jobs
    agent_send_jobs board_tasks retention_runs mail_ai_result_cache d1_migrations
'''.split())


def activity_second(value):
    if not isinstance(value, str) or len(value) != 19:
        return None
    try:
        parsed = datetime.strptime(value, '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc)
        return int(parsed.timestamp()) if parsed.strftime('%Y-%m-%d %H:%M:%S') == value else None
    except (ValueError, OverflowError, OSError):
        return None


def address_activity(database):
    # The native address id must remain a single, unique integer key on both sides.
    info = database.execute('PRAGMA table_info(address)').fetchall()
    if [row[1] for row in info if row[5]] != ['id']:
        raise PreservationMismatch('address', 'rows')
    values = {}
    for key, stamp in database.execute('SELECT id, updated_at FROM address'):
        if type(key) is not int or key in values:
            raise PreservationMismatch('address', 'rows')
        values[key] = stamp
    return values


SYNC_FIELDS = ('id', 'synced_at', 'sync_revision', 'status', 'paused', 'disabled_at', 'released_at',
               'expired_at', 'sync_token', 'sync_lease_until', 'sync_error', 'sync_missing')


def mailbox_progress(database):
    info = database.execute('PRAGMA table_info(mailboxes)').fetchall()
    if [row[1] for row in info if row[5]] != ['id']:
        raise PreservationMismatch('mailboxes', 'rows')
    values = {}
    for key, stamp, revision, *state in database.execute('SELECT ' + ','.join(SYNC_FIELDS) + ' FROM mailboxes'):
        if not isinstance(key, str) or not key or key in values:
            raise PreservationMismatch('mailboxes', 'rows')
        values[key] = (stamp, revision, state)
    return values


def prove_mailbox_sync(previous, current, columns, start, end):
    # mailbox-sync.ts commits these two counters together, under a per-user 20/min quota.
    if not set(SYNC_FIELDS) <= set(columns):
        raise PreservationMismatch('mailboxes', 'rows')
    old, new = mailbox_progress(previous), mailbox_progress(current)
    if not old.keys() <= new.keys():
        raise PreservationMismatch('mailboxes', 'rows')
    for key, (prior, revision, state) in old.items():
        stamp, advanced, current_state = new[key]
        if (type(stamp) is type(prior) and stamp == prior and
                type(advanced) is type(revision) and advanced == revision):
            continue
        if not (state == current_state == ['active', 0, None, None, None, None, None, None, 0]
                and type(stamp) is int and start <= stamp <= end
                and (prior is None or (type(prior) is int and 0 <= prior < stamp))
                and type(advanced) is int and type(revision) is int and 0 <= revision < advanced
                and advanced - revision <= 20 * (stamp // 60 - start // 60 + 1)):
            raise PreservationMismatch('mailboxes', 'rows')
    return ('synced_at', 'sync_revision')


def prove_address_activity(previous, current, columns, start, end):
    # Listing the first page touches address.updated_at via datetime('now').
    if not {'id', 'updated_at'} <= set(columns):
        raise PreservationMismatch('address', 'rows')
    old, new = address_activity(previous), address_activity(current)
    if not old.keys() <= new.keys():
        raise PreservationMismatch('address', 'rows')
    for key, stamp in old.items():
        if type(stamp) is type(new[key]) and stamp == new[key]:
            continue
        prior, updated = activity_second(stamp), activity_second(new[key])
        if prior is None or updated is None or not (prior < updated and start <= updated <= end):
            raise PreservationMismatch('address', 'rows')
    return ('updated_at',)


def prove_database_update(before, path, role, original, start, checks, additions):
    verified = []
    with ExitStack() as stack:
        previous = None

        def verify_progress(current, table, entry):
            nonlocal previous
            end = int(time.time())
            if type(start) is not int or not 0 <= end - start <= 3600 or (role, table) not in (
                    ('email', 'address'), ('platform', 'mailboxes'), ('platform', 'normal_inbox_state')):
                raise PreservationMismatch(table, 'rows')
            if previous is None:
                previous = stack.enter_context(closing(open_snapshot(original)))
            columns = entry['columns']
            if row_hashes(previous, table, columns) != entry['rows']:
                raise PreservationMismatch(table, 'rows')
            if table == 'address':
                changed = prove_address_activity(previous, current, columns, start, end)
                verified.append('address-activity-verified')
            elif table == 'mailboxes':
                changed = prove_mailbox_sync(previous, current, columns, start, end)
                verified.append('mailbox-sync-progress-verified')
            else:
                changed = prove_normal_sync(previous, current, columns, start, end, additions)
                verified.append('normal-inbox-sync-verified')
            protected = [name for name in columns if name not in changed]
            return protected, row_hashes(previous, table, protected)

        prove_preserved(before, path, verify_progress=verify_progress if start is not None else None)
    if checks is not None:
        checks.extend({'id': label, 'passed': True} for label in verified)


def prove_objects(store, objects, additions):
    inventory = {bucket: [row['source'] for row in objects if row['bucket'] == bucket] for bucket in ('INBOX', 'OUTBOX')}
    current = business_inventory(store)
    expected = list(objects)
    if additions:
        old = {row['key'] for row in inventory['INBOX']}
        added = {row['key']: row for row in current['INBOX'] if row['key'] not in old}
        require(added.keys() == additions.keys(), 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')
        for key, (size, checksum) in additions.items():
            require(added[key]['size'] == size, 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')
            inventory['INBOX'].append(added[key])
            expected.append({'bucket': 'INBOX', 'source': added[key], 'sha256': checksum})
    for rows in inventory.values():
        rows.sort(key=lambda row: row['key'])
    require(digest(current) == digest(inventory), 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')
    read_business_objects(store, expected)
    require(digest(business_inventory(store)) == digest(inventory), 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')


def prove_update_preserved(backup, api, store, config, directory, *, exporter=export_database, checks=None, upgrade_started=None):
    directory = private_directory(directory)
    manifest, original = backup['manifest'], Path(backup['directory'])
    additions = {}
    for role in ('email', 'platform'):
        before = copy.deepcopy(manifest['databases'][role]['witness'])
        if role == 'email':
            database = open_snapshot(original / 'email.sql')
            try:
                require('settings' in before['tables'] and 'key' in before['tables']['settings']['columns'], 'EASYEMAIL_EMAIL_VERSION_MISMATCH')
                entry = before['tables']['settings']
                # Only db_version is migration metadata; all other settings and their full old cells remain protected.
                entry['rows'] = row_hashes(database, 'settings', entry['columns'], ' WHERE key IS NOT ?', ('db_version',))
            finally: database.close()
        elif role == 'platform':
            for transient in PLATFORM_TRANSIENT_TABLES:
                if transient in before['tables']:
                    before['tables'][transient]['rows'] = {}
            if 'sessions' in before['tables'] and 'expires_at' in before['tables']['sessions']['columns'] and 'revoked_at' in before['tables']['sessions']['columns']:
                database = open_snapshot(Path(backup.get('platformSql', original / 'platform.sql')))
                try:
                    cutoff = int(backup.get('createdAt', 0) // 1000) + 600
                    entry = before['tables']['sessions']
                    entry['rows'] = row_hashes(database, 'sessions', entry['columns'],
                                               ' WHERE expires_at > ? AND revoked_at IS NULL', (cutoff,))
                finally: database.close()
        current = exporter(api, config[role]['database']['id'], role, directory, phase='postupdate')
        try:
            source = original / 'email.sql' if role == 'email' else Path(backup.get('platformSql', original / 'platform.sql'))
            prove_database_update(before, current['path'], role, source, upgrade_started, checks, additions)
        except PreservationMismatch as error:
            if checks is not None:
                label = error.table.replace('_', '-') if error.table in RECEIPT_TABLES else 'other'
                checks.append({'id': f'preserve-{role}-{label}-{error.kind}', 'passed': False})
            raise
    prove_objects(store, manifest['objects'], additions)
