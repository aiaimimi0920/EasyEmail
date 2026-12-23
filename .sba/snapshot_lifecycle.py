"""Capture and independently restore-check encrypted two-D1/two-R2 backups before upgrades."""
from pathlib import Path
import time

from boundary import DeploymentError, digest, require
from d1_snapshot import prepare_export, prove_preserved
from object_snapshot import PRIVATE_PREFIX, business_inventory, read_business_objects
from snapshot_bundle import MAX_OBJECT_BYTES, crypto_file, file_digest, private_directory, seal_backup, open_backup, open_zip_backup
from snapshot_links import rebind_outbox
from snapshot_parts import MAX_PART_PLAIN, persist_and_readback_chunked


def _align_quiet_window(clock, pause, force_next_minute=False):
    second = int(clock()) % 60
    if force_next_minute or second >= 42 or second <= 2:
        pause(((64 - second) % 60) or 4)


def _sample_consistent_state(api, store, config, directory, exporter, attempt, align, clock, pause):
    suffix = '' if attempt == 0 else f'-{attempt}'
    data = private_directory(directory / ('data' + suffix))
    inventory = business_inventory(store)
    require(sum(row['size'] for rows in inventory.values() for row in rows) <= MAX_OBJECT_BYTES, 'EASYEMAIL_SNAPSHOT_TOO_LARGE')
    sources = [{'bucket': bucket, 'source': row} for bucket, rows in inventory.items() for row in rows]
    objects = read_business_objects(store, sources, data)
    require(digest(business_inventory(store)) == digest(inventory), 'EASYEMAIL_SOURCE_OBJECTS_CHANGED')
    checks = private_directory(directory / ('sourcecheck' + suffix))
    def prepare(role, directory, phase):
        database = config[role]['database']['id']
        if exporter is None: return prepare_export(api, database, role, directory, phase=phase + suffix)
        result = exporter(api, database, role, directory, phase=phase + suffix)
        return lambda: result

    if align:
        _align_quiet_window(clock, pause, force_next_minute=attempt > 0)
    # Nest the two sampling intervals. No download, object listing or offline
    # SQLite replay between the two snapshots of the busy platform database.
    first = {role: prepare(role, data, 'backup') for role in ('email', 'platform')}
    second = {role: prepare(role, checks, 'sourcecheck') for role in ('platform', 'email')}
    databases = {role: finish() for role, finish in first.items()}
    for role in ('email', 'platform'):
        latest = second[role]()
        prove_preserved(databases[role]['witness'], latest['path'], exact=True)
    require(digest(business_inventory(store)) == digest(inventory), 'EASYEMAIL_SOURCE_OBJECTS_CHANGED')
    return databases, objects


def capture_backup(api, store, source, key, directory, *, exporter=None, attempts=1,
                   clock=time.time, pause=time.sleep, part_size=MAX_PART_PLAIN):
    require(type(attempts) is int and 1 <= attempts <= 4, 'EASYEMAIL_SNAPSHOT_SOURCE_INVALID')
    directory = private_directory(directory)
    config = source['configuration']
    databases = objects = None
    for attempt in range(attempts):
        try:
            databases, objects = _sample_consistent_state(
                api, store, config, directory, exporter, attempt, attempts > 1, clock, pause)
            break
        except DeploymentError as error:
            if error.code not in ('EASYEMAIL_SOURCE_DATABASE_CHANGED', 'EASYEMAIL_SOURCE_OBJECTS_CHANGED') or attempt + 1 == attempts:
                raise
    sealed = seal_backup(source, databases, objects, directory, key, part_size=part_size)
    # Prove the archive is recoverable before creating any persistent backup object.
    if sealed.get('format') == 'easyemail-snapshot-v2':
        manifest = open_zip_backup(sealed['archivePath'], sealed['id'], directory / 'local-restore-proof', source, allow_deflate=True)
        require(manifest == sealed['manifest'], 'EASYEMAIL_SNAPSHOT_CONTENT_CHANGED')
        row, persisted_zip = persist_and_readback_chunked(store, sealed, source, key, directory, crypto_file, file_digest)
        restore_dir = directory / 'persistent-restore-proof'
        require(open_zip_backup(persisted_zip, sealed['id'], restore_dir, source, allow_deflate=True) == manifest,
                'EASYEMAIL_SNAPSHOT_PERSISTENCE_UNCONFIRMED')
        return {'id': sealed['id'], 'createdAt': sealed['createdAt'], 'sha256': sealed['sha256'], 'object': row,
                'manifest': manifest, 'directory': restore_dir}
    manifest = open_backup(sealed['path'], key, sealed['id'], directory / 'local-restore-proof', source)
    require(manifest == sealed['manifest'], 'EASYEMAIL_SNAPSHOT_CONTENT_CHANGED')
    metadata = {'size': sealed['bytes'], 'httpMetadata': {'contentType': 'application/octet-stream'},
                'customMetadata': {'format': 'easyemail-snapshot-v1', 'snapshot': sealed['id'], 'sha256': sealed['sha256'],
                                   'task': source['taskId'], 'sourceSha': source['sourceSha'], 'version': source['applicationVersion']},
                'storageClass': 'Standard'}
    row = store.upload('OUTBOX', PRIVATE_PREFIX + 'backups/' + sealed['id'] + '.eesba', sealed['path'], metadata,
                       sealed['sha256'], 'snapshot-archive-persisted')
    # A second independent GET is decrypted and checked, not merely acknowledged by the upload API.
    persisted = directory / 'persisted.eesba'
    require(store.get('OUTBOX', row, persisted) == sealed['sha256'], 'EASYEMAIL_SNAPSHOT_PERSISTENCE_UNCONFIRMED')
    restore_dir = directory / 'persistent-restore-proof'
    require(open_backup(persisted, key, sealed['id'], restore_dir, source) == manifest,
            'EASYEMAIL_SNAPSHOT_PERSISTENCE_UNCONFIRMED')
    return {'id': sealed['id'], 'createdAt': sealed['createdAt'], 'sha256': sealed['sha256'], 'object': row,
            'manifest': manifest, 'directory': restore_dir}


def restore_objects(store, manifest, directory):
    """Restore into a separately approved empty target; conditional PUT never overwrites data."""
    require({bucket: store.list(bucket) for bucket in ('INBOX', 'OUTBOX')} == {'INBOX': [], 'OUTBOX': []}, 'EASYEMAIL_RESTORE_TARGET_NOT_EMPTY')
    copies = []
    for index, row in enumerate(manifest['objects']):
        path = Path(directory) / row['file']
        target = store.put(row['bucket'], row['source']['key'], path, row['source'], row['sha256'], 'snapshot-object-restored-' + str(index))
        copies.append({**row, 'target': target})
    expected = {bucket: sorted([row['target'] for row in copies if row['bucket'] == bucket], key=lambda row: row['key']) for bucket in ('INBOX', 'OUTBOX')}
    require(business_inventory(store) == expected, 'EASYEMAIL_RESTORE_OBJECTS_UNCONFIRMED')
    output = Path(directory) / 'platform-rebound.sql'
    rebind_outbox(Path(directory) / 'platform.sql', copies, output)
    return {'copies': copies, 'emailSql': Path(directory) / 'email.sql', 'platformSql': output, 'platformSha256': file_digest(output)}
