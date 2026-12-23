import copy
import os
import sys
import tempfile
import threading
import unittest
import zipfile
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError
from object_snapshot import business_inventory
from snapshot_bundle import crypto_file, file_digest, open_backup, open_zip_backup, seal_backup
from snapshot_lifecycle import capture_backup, restore_objects
from snapshot_parts import readback_chunked_backup
from snapshot_fixtures import MemoryStore, source_record, exporter_fixture, exported_sql


class SnapshotLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='sba-archive-', dir=os.environ['EASYEMAIL_TEST_ROOT']))
        self.source = MemoryStore()
        self.source.seed('INBOX', 'unsafe/../../邮件 ?#', b'raw-mail\x00')
        self.source.seed('OUTBOX', 'restore/attachment', b'attachment')
        self.source.seed('OUTBOX', '_easyemail-sba/backups/previous', b'prior-private-backup')
        self.record = source_record(); self.key = 'a1' * 32

    def capture(self, name='backup', exporter=None):
        return capture_backup(None, self.source, self.record, self.key, self.root / name, exporter=exporter or exporter_fixture(self.source))

    def test_two_databases_two_buckets_persist_encrypted_restore_proof_and_rebind(self):
        before = business_inventory(self.source); result = self.capture()
        self.assertEqual(business_inventory(self.source), before)
        self.assertEqual(self.source.writes, ['snapshot-archive-persisted'])
        self.assertGreaterEqual(self.source.reads.count(('OUTBOX', result['object']['key'])), 1)
        encrypted = self.source.rows['OUTBOX'][result['object']['key']][1]
        self.assertNotIn(b'CREATE TABLE', encrypted); self.assertNotIn('邮件'.encode(), encrypted)
        self.assertEqual(sum(len(rows) for rows in before.values()), len(result['manifest']['objects']))
        self.assertNotIn('_easyemail-sba/', str(result['manifest']['objects']))
        target = MemoryStore()
        restored = restore_objects(target, result['manifest'], result['directory'])
        self.assertEqual(restored['emailSql'].read_bytes(), (self.root / 'backup/data/email.sql').read_bytes())
        self.assertEqual({bucket: {key: body for key, (_, body) in target.rows[bucket].items()} for bucket in target.rows},
                         {bucket: {key: body for key, (_, body) in self.source.rows[bucket].items() if not (bucket == 'OUTBOX' and key.startswith('_easyemail-sba/'))} for bucket in target.rows})
        self.assertTrue(restored['platformSql'].is_file())

    def test_concurrent_reads_keep_manifest_order_and_never_publish_a_failed_read(self):
        exporter = exporter_fixture(self.source)
        original = self.source.get
        barrier = threading.Barrier(2, timeout=4)
        def get(bucket, row, path=None):
            if path is not None and path.suffix == '.object': barrier.wait()
            return original(bucket, row, path)
        self.source.get = get
        result = self.capture(exporter=exporter)
        self.assertEqual([row['bucket'] for row in result['manifest']['objects']], ['INBOX', 'OUTBOX'])
        def failed(bucket, row, path=None):
            if bucket == 'INBOX': raise DeploymentError('EASYEMAIL_OBJECT_CHANGED')
            return original(bucket, row, path)
        self.source.get = failed
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_OBJECT_CHANGED'):
            self.capture('broken', exporter=exporter)
        self.assertEqual(len(self.source.writes), 1)

    def test_detected_database_drift_blocks_persistent_backup_without_overwriting_source(self):
        original = exporter_fixture(self.source)
        def drifting(api, database, role, directory, **kwargs):
            if kwargs.get('phase') == 'sourcecheck' and role == 'email':
                return exported_sql(Path(directory) / 'email.sql', 'CREATE TABLE email_test(value); INSERT INTO email_test VALUES(\'changed\');')
            return original(api, database, role, directory, **kwargs)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SOURCE_DATABASE_CHANGED'): self.capture(exporter=drifting)
        self.assertEqual(self.source.writes, [])

    def test_native_samples_overlap_and_finish_before_download_or_replay(self):
        export = exporter_fixture(self.source); events = []
        def prepare(api, database, role, directory, *, phase):
            events.append((role, phase))
            def download():
                events.append((role, 'download'))
                return export(api, database, role, directory, phase=phase)
            return download
        with patch('snapshot_lifecycle.prepare_export', prepare, create=True):
            capture_backup(None, self.source, self.record, self.key, self.root / 'paired')
        self.assertEqual(events[:4], [('email', 'backup'), ('platform', 'backup'),
                                      ('platform', 'sourcecheck'), ('email', 'sourcecheck')])
        self.assertEqual([step for _, step in events[4:]], ['download'] * 4)

    def test_detected_object_drift_blocks_archive_persistence(self):
        exporter = exporter_fixture(self.source)
        original = self.source.list; count = 0
        def drifting(bucket):
            nonlocal count
            count += 1
            if count == 3: self.source.seed('INBOX', 'late-object', b'late')
            return original(bucket)
        self.source.list = drifting
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SOURCE_OBJECTS_CHANGED'): self.capture(exporter=exporter)
        self.assertEqual(self.source.writes, [])

    def test_wrong_source_and_wrong_key_cannot_open_a_persisted_archive(self):
        result = self.capture(); archive = self.root / 'backup/persisted.eesba'
        different = copy.deepcopy(self.record); different['sourceSha'] = 'c' * 40
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SNAPSHOT_SOURCE_MISMATCH'):
            open_backup(archive, self.key, result['id'], self.root / 'wrong-source', different)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_ARCHIVE_CRYPTO_FAILED'):
            open_backup(archive, 'b2' * 32, result['id'], self.root / 'wrong-key', self.record)

    def test_archive_extra_path_is_rejected_and_never_extracted(self):
        result = self.capture(); zipped = self.root / 'backup/snapshot.zip'
        with zipfile.ZipFile(zipped, 'a', compression=zipfile.ZIP_STORED) as file: file.writestr('../escaped', 'forbidden')
        bad = self.root / 'bad.eesba'; crypto_file('encrypt', zipped, bad, self.key, result['id'])
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SNAPSHOT_ARCHIVE_INVALID'):
            open_backup(bad, self.key, result['id'], self.root / 'bad-open', self.record)
        self.assertFalse((self.root / 'escaped').exists())

    def test_nonempty_restore_target_is_refused_before_any_write(self):
        result = self.capture(); target = MemoryStore(); target.seed('OUTBOX', '_easyemail-sba/owned', b'keep')
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_RESTORE_TARGET_NOT_EMPTY'):
            restore_objects(target, result['manifest'], result['directory'])
        self.assertEqual(target.writes, [])

    def test_bounded_quiet_window_retry_recovers_transient_cron_drift_without_weakening_exact_witness(self):
        original = exporter_fixture(self.source); pauses = []
        def transient_cron(api, database, role, directory, **kwargs):
            if kwargs.get('phase') == 'sourcecheck' and role == 'platform':
                return exported_sql(Path(directory) / 'platform.sql', "CREATE TABLE platform_test(value); INSERT INTO platform_test VALUES('cron-tick');")
            return original(api, database, role, directory, **kwargs)
        result = capture_backup(None, self.source, self.record, self.key, self.root / 'quiet-retry',
                                exporter=transient_cron, attempts=3, clock=lambda: 50, pause=pauses.append)
        self.assertEqual(self.source.writes, ['snapshot-archive-persisted'])
        self.assertEqual(pauses, [14, 14])
        self.assertEqual(len(result['manifest']['objects']), 2)

    def test_large_backup_uses_compressed_chunked_v2_parts_and_independent_reassembly_proof(self):
        self.source.seed('INBOX', 'bulk/mail-a.eml', os.urandom(6000))
        self.source.seed('INBOX', 'bulk/mail-b.eml', os.urandom(6000))
        before = business_inventory(self.source)
        result = capture_backup(
            None, self.source, self.record, self.key, self.root / 'chunked',
            exporter=exporter_fixture(self.source), part_size=4096,
        )
        self.assertEqual(business_inventory(self.source), before)
        part_keys = sorted(k for k in self.source.rows['OUTBOX'] if '.part-' in k)
        self.assertGreaterEqual(len(part_keys), 3)
        self.assertEqual(result['object']['customMetadata']['format'], 'easyemail-snapshot-v2')
        self.assertEqual(result['object']['customMetadata']['task'], self.record['taskId'])
        for part_key in part_keys:
            self.assertNotIn('task', self.source.rows['OUTBOX'][part_key][0]['customMetadata'])
        target = MemoryStore()
        restored = restore_objects(target, result['manifest'], result['directory'])
        self.assertTrue(restored['platformSql'].is_file())
        self.assertEqual(
            {b: {k: body for k, (_, body) in target.rows[b].items()} for b in target.rows},
            {b: {k: body for k, (_, body) in self.source.rows[b].items() if not (b == 'OUTBOX' and k.startswith('_easyemail-sba/'))} for b in target.rows},
        )
        # Verify v2 readback rejects wrong key, missing part, and deflate-disabled open_zip_backup.
        wrong_dir = self.root / 'v2-wrong-key'; wrong_dir.mkdir()
        with self.assertRaises(DeploymentError):
            readback_chunked_backup(self.source, result['object'], result['id'], 'b2' * 32,
                                    wrong_dir, crypto_file, file_digest)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SNAPSHOT_ARCHIVE_INVALID'):
            open_zip_backup(self.root / 'chunked/persisted.zip', result['id'], self.root / 'v2-no-deflate', self.record, allow_deflate=False)
        # Verify tampered compressed entry with forged content length or extra bytes is rejected.
        corrupted = self.root / 'corrupted-deflate.zip'
        with zipfile.ZipFile(self.root / 'chunked/persisted.zip', 'r') as src, zipfile.ZipFile(corrupted, 'w', compression=zipfile.ZIP_DEFLATED) as dst:
            for item in src.infolist():
                data = src.read(item.filename)
                if item.filename == 'objects/0.object':
                    data = data + b'extra-bomb-bytes'
                dst.writestr(item.filename, data)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SNAPSHOT_CONTENT_CHANGED'):
            open_zip_backup(corrupted, result['id'], self.root / 'v2-corrupted', self.record, allow_deflate=True)


if __name__ == '__main__': unittest.main()
