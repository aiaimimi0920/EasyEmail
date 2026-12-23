"""Upgrade preservation policy: all old business cells, plus independently checked version metadata."""
import copy
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from boundary import digest, require
from d1_snapshot import PreservationMismatch, export_database, open_snapshot, prove_preserved, row_hashes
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


def prove_database_update(before, path, role, original, upgrade_started, checks):
    try:
        prove_preserved(before, path)
        return
    except PreservationMismatch as error:
        if (role, error.table, error.kind) != ('email', 'address', 'rows') or upgrade_started is None:
            raise
        entry = before['tables']['address']
        if not {'id', 'updated_at'} <= set(entry['columns']):
            raise
        # Listing the first page touches address.updated_at via datetime('now').
        # Bind each timestamp to its own id, then re-prove all other typed cells, including that id.
        with closing(open_snapshot(original / 'email.sql')) as previous, closing(open_snapshot(path)) as current:
            if row_hashes(previous, 'address', entry['columns']) != entry['rows']:
                raise
            old = address_activity(previous)
            new = address_activity(current)
            end = int(time.time())
            if not 0 <= end - upgrade_started <= 3600 or not old.keys() <= new.keys():
                raise
            for key, stamp in old.items():
                if type(stamp) is type(new[key]) and stamp == new[key]:
                    continue
                prior, updated = activity_second(stamp), activity_second(new[key])
                if prior is None or updated is None or not (prior < updated and upgrade_started <= updated <= end):
                    raise
            columns = [name for name in entry['columns'] if name != 'updated_at']
            entry.update(columns=columns, rows=row_hashes(previous, 'address', columns))
        prove_preserved(before, path)
        if checks is not None:
            checks.append({'id': 'address-activity-verified', 'passed': True})


def prove_update_preserved(backup, api, store, config, directory, *, exporter=export_database, checks=None, upgrade_started=None):
    directory = private_directory(directory)
    manifest, original = backup['manifest'], Path(backup['directory'])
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
            prove_database_update(before, current['path'], role, original, upgrade_started, checks)
        except PreservationMismatch as error:
            if checks is not None:
                label = error.table.replace('_', '-') if error.table in RECEIPT_TABLES else 'other'
                checks.append({'id': f'preserve-{role}-{label}-{error.kind}', 'passed': False})
            raise
    inventory = {bucket: sorted([row['source'] for row in manifest['objects'] if row['bucket'] == bucket], key=lambda row: row['key'])
                 for bucket in ('INBOX', 'OUTBOX')}
    require(digest(business_inventory(store)) == digest(inventory), 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')
    read_business_objects(store, manifest['objects'])
    require(digest(business_inventory(store)) == digest(inventory), 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED')
