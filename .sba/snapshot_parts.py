"""Bounded multi-part AES-256-GCM transport for large compressed SBA backups."""
import hashlib
import json
import os
from pathlib import Path

from boundary import DeploymentError, matches, require
from object_snapshot import PRIVATE_PREFIX

MAX_PART_PLAIN = 33554432
MAX_PARTS = 64
MAX_DESCRIPTOR_BYTES = 262144


def part_context(identity, index):
    return hashlib.sha256(f'{identity}:part:{index}'.encode('ascii')).hexdigest()


def validate_descriptor(loaded, identity, expected_parts, error_code):
    require(isinstance(loaded, dict) and set(loaded) == {'format', 'id', 'archiveBytes', 'archiveSha256', 'parts'}, error_code)
    require(loaded['format'] == 'easyemail-snapshot-v2' and loaded['id'] == identity
            and type(loaded['archiveBytes']) is int and 0 < loaded['archiveBytes'] <= MAX_PART_PLAIN * MAX_PARTS
            and matches(r'[a-f0-9]{64}', loaded['archiveSha256']), error_code)
    parts = loaded['parts']
    require(isinstance(parts, list) and 1 <= len(parts) <= MAX_PARTS
            and (expected_parts is None or len(parts) == expected_parts), error_code)
    for index, part in enumerate(parts):
        require(isinstance(part, dict) and set(part) == {'index', 'key', 'bytes', 'sha256', 'plainBytes', 'plainSha256'}
                and part['index'] == index and part['key'] == f'{PRIVATE_PREFIX}backups/{identity}.part-{index:04d}.eesba'
                and type(part['bytes']) is int and 0 < part['bytes'] <= MAX_PART_PLAIN + 128
                and type(part['plainBytes']) is int and 0 < part['plainBytes'] <= MAX_PART_PLAIN
                and matches(r'[a-f0-9]{64}', part['sha256']) and matches(r'[a-f0-9]{64}', part['plainSha256']), error_code)
    require(sum(part['plainBytes'] for part in parts) == loaded['archiveBytes'], error_code)
    return loaded


def split_and_encrypt_archive(archive_path, identity, key, directory, crypto_file, file_digest, *, part_size=MAX_PART_PLAIN):
    archive_path = Path(archive_path)
    total = archive_path.stat().st_size
    archive_sha = file_digest(archive_path)
    require(0 < total <= part_size * MAX_PARTS, 'EASYEMAIL_SNAPSHOT_TOO_LARGE')
    parts = []
    with archive_path.open('rb') as source:
        offset = 0
        while offset < total:
            index = len(parts)
            require(index < MAX_PARTS, 'EASYEMAIL_SNAPSHOT_TOO_LARGE')
            plain_path = Path(directory) / f'part-{index:04d}.bin'
            enc_path = Path(directory) / f'part-{index:04d}.eesba'
            remaining = min(part_size, total - offset)
            hashed = hashlib.sha256()
            written = 0
            with os.fdopen(os.open(plain_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
                while written < remaining:
                    block = source.read(min(65536, remaining - written))
                    if not block:
                        break
                    hashed.update(block)
                    out.write(block)
                    written += len(block)
                out.flush()
                os.fsync(out.fileno())
            require(written == remaining, 'EASYEMAIL_SNAPSHOT_CONTENT_CHANGED')
            crypto_file('encrypt', plain_path, enc_path, key, part_context(identity, index))
            plain_path.unlink()
            enc_bytes = enc_path.stat().st_size
            enc_sha = file_digest(enc_path)
            parts.append({
                'index': index,
                'key': f'{PRIVATE_PREFIX}backups/{identity}.part-{index:04d}.eesba',
                'path': enc_path,
                'bytes': enc_bytes,
                'sha256': enc_sha,
                'plainBytes': written,
                'plainSha256': hashed.hexdigest(),
            })
            offset += written
    descriptor = {
        'format': 'easyemail-snapshot-v2',
        'id': identity,
        'archiveBytes': total,
        'archiveSha256': archive_sha,
        'parts': [{k: row[k] for k in ('index', 'key', 'bytes', 'sha256', 'plainBytes', 'plainSha256')} for row in parts],
    }
    raw = json.dumps(descriptor, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    require(len(raw) <= MAX_DESCRIPTOR_BYTES, 'EASYEMAIL_SNAPSHOT_TOO_LARGE')
    desc_plain = Path(directory) / 'descriptor.json'
    desc_enc = Path(directory) / 'snapshot.eesba'
    with os.fdopen(os.open(desc_plain, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
        out.write(raw)
        out.flush()
        os.fsync(out.fileno())
    crypto_file('encrypt', desc_plain, desc_enc, key, identity)
    desc_plain.unlink()
    return {
        'descriptor': descriptor,
        'parts': parts,
        'path': desc_enc,
        'bytes': desc_enc.stat().st_size,
        'sha256': file_digest(desc_enc),
    }


def readback_chunked_backup(store, desc_row, identity, key, directory, crypto_file, file_digest, *,
                            part_rows=None, expected_descriptor=None,
                            error_code='EASYEMAIL_SNAPSHOT_PERSISTENCE_UNCONFIRMED'):
    parts_meta = desc_row['customMetadata'].get('parts')
    require(isinstance(parts_meta, str) and parts_meta.isdigit() and 1 <= int(parts_meta) <= MAX_PARTS, error_code)
    desc_sha = desc_row['customMetadata'].get('sha256')
    require(matches(r'[a-f0-9]{64}', desc_sha), error_code)
    persisted_desc = Path(directory) / 'persisted.eesba'
    require(store.get('OUTBOX', desc_row, persisted_desc) == desc_sha, error_code)
    desc_plain = Path(directory) / 'persisted-descriptor.json'
    crypto_file('decrypt', persisted_desc, desc_plain, key, identity)
    require(desc_plain.stat().st_size <= MAX_DESCRIPTOR_BYTES, error_code)
    try:
        loaded = json.loads(desc_plain.read_bytes().decode('utf8'))
    except (OSError, ValueError, UnicodeError):
        raise DeploymentError(error_code) from None
    validate_descriptor(loaded, identity, int(parts_meta), error_code)
    if expected_descriptor is not None:
        require(loaded == expected_descriptor, error_code)
    rows_by_key = {row['key']: row for row in (store.list('OUTBOX') if part_rows is None else part_rows)}
    reassembled = Path(directory) / 'persisted.zip'
    with os.fdopen(os.open(reassembled, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
        for index, part in enumerate(loaded['parts']):
            row = rows_by_key.get(part['key'])
            require(row is not None and row['size'] == part['bytes'] and row['customMetadata'] == {
                'format': 'easyemail-snapshot-v2-part',
                'snapshot': identity,
                'part': str(index),
                'sha256': part['sha256'],
            }, error_code)
            enc_part = Path(directory) / f'persisted-part-{index:04d}.eesba'
            plain_part = Path(directory) / f'persisted-part-{index:04d}.bin'
            require(store.get('OUTBOX', row, enc_part) == part['sha256'], error_code)
            crypto_file('decrypt', enc_part, plain_part, key, part_context(identity, index))
            require(plain_part.stat().st_size == part['plainBytes']
                    and file_digest(plain_part) == part['plainSha256'], error_code)
            with plain_part.open('rb') as inp:
                for block in iter(lambda: inp.read(65536), b''):
                    out.write(block)
            enc_part.unlink()
            plain_part.unlink()
        out.flush()
        os.fsync(out.fileno())
    require(reassembled.stat().st_size == loaded['archiveBytes']
            and file_digest(reassembled) == loaded['archiveSha256'], error_code)
    return reassembled


def persist_and_readback_chunked(store, sealed, source, key, directory, crypto_file, file_digest):
    uploaded_parts = []
    for part in sealed['parts']:
        meta = {
            'size': part['bytes'],
            'httpMetadata': {'contentType': 'application/octet-stream'},
            'customMetadata': {
                'format': 'easyemail-snapshot-v2-part',
                'snapshot': sealed['id'],
                'part': str(part['index']),
                'sha256': part['sha256'],
            },
            'storageClass': 'Standard',
        }
        row = store.upload('OUTBOX', part['key'], part['path'], meta, part['sha256'], f"snapshot-part-{part['index']}-persisted")
        uploaded_parts.append(row)
    desc_meta = {
        'size': sealed['bytes'],
        'httpMetadata': {'contentType': 'application/octet-stream'},
        'customMetadata': {
            'format': 'easyemail-snapshot-v2',
            'snapshot': sealed['id'],
            'sha256': sealed['sha256'],
            'task': source['taskId'],
            'sourceSha': source['sourceSha'],
            'version': source['applicationVersion'],
            'parts': str(len(uploaded_parts)),
        },
        'storageClass': 'Standard',
    }
    desc_row = store.upload('OUTBOX', PRIVATE_PREFIX + 'backups/' + sealed['id'] + '.eesba',
                            sealed['path'], desc_meta, sealed['sha256'], 'snapshot-archive-persisted')
    # Independently download descriptor and every encrypted part, decrypt, reassemble, and verify archive SHA-256.
    require(desc_row['customMetadata'].get('sha256') == sealed['sha256'], 'EASYEMAIL_SNAPSHOT_PERSISTENCE_UNCONFIRMED')
    reassembled = readback_chunked_backup(
        store, desc_row, sealed['id'], key, directory, crypto_file, file_digest,
        part_rows=uploaded_parts, expected_descriptor=sealed['descriptor'],
    )
    return desc_row, reassembled
