"""Read-only authority for exact empty or email-imported, object-restored preview states."""
from pathlib import Path

from boundary import matches, require
from d1_snapshot import export_database
from object_snapshot import PRIVATE_PREFIX, business_inventory
from snapshot_bundle import crypto_file, file_digest, open_backup, open_zip_backup, private_directory
from snapshot_links import rebind_outbox
from snapshot_parts import readback_chunked_backup


def load_source_backup(source, store, key, directory):
    expected = {field: source[field] for field in ('configuration', 'sourceSha', 'applicationVersion', 'taskId')}
    outbox_rows = store.list('OUTBOX')
    rows = [row for row in outbox_rows if row['key'].startswith(PRIVATE_PREFIX + 'backups/')
            and row['customMetadata'].get('format') in ('easyemail-snapshot-v1', 'easyemail-snapshot-v2')
            and all(row['customMetadata'].get(name) == value for name, value in {
                'task': source['taskId'], 'sourceSha': source['sourceSha'], 'version': source['applicationVersion']}.items())]
    require(len(rows) == 1, 'EASYEMAIL_PREVIEW_REPAIR_BACKUP_AMBIGUOUS')
    row = rows[0]; identity = row['customMetadata'].get('snapshot'); checksum = row['customMetadata'].get('sha256')
    require(matches(r'[a-f0-9]{64}', identity) and matches(r'[a-f0-9]{64}', checksum)
            and row['key'] == PRIVATE_PREFIX + 'backups/' + identity + '.eesba', 'EASYEMAIL_PREVIEW_REPAIR_BACKUP_INVALID')
    directory = private_directory(directory)
    if row['customMetadata'].get('format') == 'easyemail-snapshot-v2':
        reassembled = readback_chunked_backup(
            store, row, identity, key, directory, crypto_file, file_digest,
            part_rows=outbox_rows, error_code='EASYEMAIL_PREVIEW_REPAIR_BACKUP_INVALID',
        )
        manifest = open_zip_backup(reassembled, identity, directory / 'restored', expected, allow_deflate=True)
    else:
        archive = directory / 'persisted.eesba'
        require(store.get('OUTBOX', row, archive) == checksum, 'EASYEMAIL_PREVIEW_REPAIR_BACKUP_INVALID')
        manifest = open_backup(archive, key, identity, directory / 'restored', expected)
    return {'id': identity, 'createdAt': manifest['createdAt'], 'object': row,
            'manifest': manifest, 'directory': directory / 'restored'}


def empty_database(config, role, api):
    rows = api.query(config[role]['database']['id'],
        "SELECT type,name FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('_cf_METADATA','_cf_KV') ORDER BY type,name")
    require(rows == [], 'EASYEMAIL_PREVIEW_REPAIR_TARGET_NOT_EMPTY')


def empty_databases(config, api):
    for role in ('email', 'platform'): empty_database(config, role, api)


def reconcile_databases(config, api, backup, directory, *, imported_email=False, phase='repaircheck', exporter=export_database):
    require(phase in ('repaircheck', 'repairready'), 'EASYEMAIL_PREVIEW_REPAIR_PHASE_INVALID')
    if not imported_email:
        empty_databases(config, api); return
    empty_database(config, 'platform', api)
    directory = private_directory(directory)
    current = exporter(api, config['email']['database']['id'], 'email', directory, phase=phase)
    require(current['witness'] == backup['manifest']['databases']['email']['witness'],
            'EASYEMAIL_PREVIEW_REPAIR_IMPORTED_EMAIL_CHANGED')


def reuse_objects(store, backup, output):
    actual = {bucket: store.list(bucket) for bucket in ('INBOX', 'OUTBOX')}
    require(actual == business_inventory(store), 'EASYEMAIL_PREVIEW_REPAIR_OBJECTS_CHANGED')
    expected = backup['manifest']['objects']; copies = []
    require(sum(map(len, actual.values())) == len(expected), 'EASYEMAIL_PREVIEW_REPAIR_OBJECTS_CHANGED')
    for item in expected:
        rows = [row for row in actual[item['bucket']] if row['key'] == item['source']['key']]
        require(len(rows) == 1 and all(rows[0][field] == item['source'][field]
                for field in ('size', 'httpMetadata', 'customMetadata', 'storageClass'))
                and store.get(item['bucket'], rows[0]) == item['sha256'], 'EASYEMAIL_PREVIEW_REPAIR_OBJECTS_CHANGED')
        copies.append({**item, 'target': rows[0]})
    require({bucket: store.list(bucket) for bucket in actual} == actual, 'EASYEMAIL_PREVIEW_REPAIR_OBJECTS_CHANGED')
    rebind_outbox(Path(backup['directory']) / 'platform.sql', copies, output)
    return {'copies': copies, 'emailSql': Path(backup['directory']) / 'email.sql', 'platformSql': output}
