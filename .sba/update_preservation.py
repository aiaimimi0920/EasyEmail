"""Upgrade preservation policy: all old business cells, plus independently checked version metadata."""
import copy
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


def prove_update_preserved(backup, api, store, config, directory, *, exporter=export_database, checks=None):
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
            prove_preserved(before, current['path'])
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
