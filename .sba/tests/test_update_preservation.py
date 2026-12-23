import copy
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError
from update_preservation import prove_update_preserved
from snapshot_fixtures import MemoryStore, exported_sql
from fixtures import configuration


class UpdatePreservationTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='sba-preserved-', dir=os.environ['EASYEMAIL_TEST_ROOT']))
        self.email = "CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT,updated_at INTEGER); INSERT INTO settings VALUES('db_version','v0.0.8',1),('keep','business-value',1),(NULL,'null-key-value',1); CREATE TABLE raw_mails(raw_blob BLOB); INSERT INTO raw_mails VALUES(X'00FF');"
        self.platform = 'CREATE TABLE users(id TEXT,password_hash TEXT); INSERT INTO users VALUES(\'user\',\'keep-hash\');'
        self.manifest = {'databases': {}, 'objects': []}
        for role, sql in [('email', self.email), ('platform', self.platform)]:
            self.manifest['databases'][role] = exported_sql(self.root / (role + '.sql'), sql)
        self.backup = {'manifest': self.manifest, 'directory': self.root}
        self.store = MemoryStore()

    def prove(self, name, email=None, platform=None, checks=None, **window):
        def export(api, database, role, directory, **kwargs):
            self.assertEqual(kwargs, {'phase': 'postupdate'})
            return exported_sql(Path(directory) / (role + '.sql'), (email or self.email) if role == 'email' else (platform or self.platform))
        prove_update_preserved(self.backup, None, self.store, configuration(), self.root / name, exporter=export, checks=checks, **window)

    def test_address_activity_is_scoped_to_the_upgrade_and_preserves_every_other_cell(self):
        import time
        from datetime import datetime, timezone
        now = int(time.time())
        def stamp(offset):
            return datetime.fromtimestamp(now + offset, timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
        schema = ' CREATE TABLE address(id INTEGER PRIMARY KEY, name TEXT, password TEXT, source_meta BLOB, created_at TEXT, updated_at TEXT);'
        old = f" INSERT INTO address VALUES(1,'first','keep',X'01','created','{stamp(-50)}'),(2,'second',NULL,NULL,'created','{stamp(-15)}');"
        base = self.email + schema
        source = self.root / 'original'
        source.mkdir()
        self.backup['directory'] = source
        self.manifest['databases']['email'] = exported_sql(source / 'email.sql', base + old)
        touch = old.replace(stamp(-50), stamp(-2))
        checks = []
        self.prove('valid-touch', base + touch + " INSERT INTO address(id) VALUES(3);", checks=checks, upgrade_started=now - 30)
        self.assertIn({'id': 'address-activity-verified', 'passed': True}, checks)
        for index, sql in enumerate([
            '', touch.replace('first', 'renamed'), touch.replace('keep', 'changed'), touch.replace("X'01'", "X'02'"),
            touch.replace('created', 'changed'), touch.replace("1,'first'", "3,'first'"),
            touch.replace(stamp(-2), stamp(-35)), touch.replace(stamp(-15), stamp(-20)),
            touch.replace(stamp(-2), stamp(3600)), touch.replace(stamp(-2), 'invalid'),
            touch.replace("'" + stamp(-2) + "'", 'NULL'), touch + ' DELETE FROM address WHERE id=2;',
        ]):
            with self.subTest(index=index), self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
                self.prove('invalid-touch-' + str(index), base + sql, upgrade_started=now - 30)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
            self.prove('no-window', base + touch)

    def test_completed_sync_requires_paired_progress_and_unchanged_mailbox_business_cells(self):
        import time
        now = int(time.time())
        base = self.platform + ''' CREATE TABLE mailboxes(id TEXT PRIMARY KEY, user_id TEXT, address TEXT,
            credential_cipher TEXT, status TEXT, paused INTEGER, disabled_at INTEGER, released_at INTEGER,
            expired_at INTEGER, sync_token TEXT, sync_lease_until INTEGER, sync_error TEXT, sync_missing INTEGER,
            next_page INTEGER, synced_at INTEGER, sync_revision INTEGER);'''
        def row(stamp, rev):
            return f" INSERT INTO mailboxes VALUES('box','owner','address','cipher','active',0,NULL,NULL,NULL,NULL,NULL,NULL,0,2,{stamp},{rev});"
        original = self.root / 'mailbox-snapshot'
        original.mkdir()
        self.backup['platformSql'] = original / 'platform.sql'
        self.manifest['databases']['platform'] = exported_sql(self.backup['platformSql'], base + row(now - 60, 4))
        current = base + row(now - 1, 6)
        checks = []
        self.prove('valid-sync', platform=current, checks=checks, upgrade_started=now - 30)
        self.assertIn({'id': 'mailbox-sync-progress-verified', 'passed': True}, checks)
        for index, sql in enumerate([
            base, base + row(now - 1, 4), base + row(now - 1, 3), base + row(now - 1, 10000),
            base + row(now - 60, 5), base + row(now - 45, 5), base + row(now + 3600, 5),
            current.replace('owner', 'another'), current.replace("'cipher'", "'replaced'"),
            current.replace("'address'", "'different'"), current + ' UPDATE mailboxes SET paused=1;',
            current + " UPDATE mailboxes SET sync_token='busy';", current + ' UPDATE mailboxes SET next_page=3;',
            current + ' DELETE FROM users;',
        ]):
            checks = []
            with self.subTest(index=index), self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
                self.prove('bad-sync-' + str(index), platform=sql, checks=checks, upgrade_started=now - 30)
            self.assertFalse(checks[-1]['passed'])
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
            self.prove('no-sync-window', platform=current)

    def test_mismatches_fail_closed_with_only_bounded_schema_labels(self):
        cases = [
            (self.email.split('CREATE TABLE raw_mails')[0], None, 'email-raw-mails-table'),
            (None, 'CREATE TABLE users(id TEXT);', 'platform-users-columns'),
            (None, self.platform.replace('keep-hash', 'new-secret'), 'platform-users-rows'),
        ]
        for index, (email, platform, label) in enumerate(cases):
            checks = []
            with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
                self.prove('mismatch-' + str(index), email, platform, checks)
            self.assertEqual(checks, [{'id': 'preserve-' + label, 'passed': False}])
        self.manifest['databases']['platform']['witness']['tables']['private_tenant_identifier'] = {'columns': ['x'], 'rows': {}}
        checks = []
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
            self.prove('unknown-table', checks=checks)
        self.assertEqual(checks, [{'id': 'preserve-platform-other-table', 'passed': False}])

    def test_only_native_db_version_metadata_can_change_and_new_columns_rows_are_allowed(self):
        email = self.email.replace("'v0.0.8',1", "'v0.0.9',2")
        platform = self.platform + 'ALTER TABLE users ADD COLUMN note TEXT; INSERT INTO users(id,password_hash) VALUES(\'new\',\'new-hash\');'
        self.prove('valid', email, platform)

    def test_other_settings_business_blobs_and_existing_passwords_cannot_be_lost_or_changed(self):
        for index, (email, platform) in enumerate([(self.email.replace('business-value', 'changed'), None),
                                                 (self.email.replace('null-key-value', 'changed'), None),
                                                 (self.email.replace("X'00FF'", "X'00FE'"), None),
                                                 (None, self.platform.replace('keep-hash', 'reset-hash'))]):
            with self.subTest(index=index), self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
                self.prove('bad-' + str(index), email, platform)

    def test_private_backup_objects_are_not_business_but_any_business_object_change_fails(self):
        self.store.seed('OUTBOX', '_easyemail-sba/backups/current', b'backup')
        self.prove('private-only')
        self.store.seed('INBOX', 'new-business-object', b'changed')
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_UPDATE_OBJECTS_NOT_PRESERVED'): self.prove('changed')

    def test_transient_rate_limits_and_expired_sessions_can_be_swept_while_active_sessions_are_preserved(self):
        before_platform = (
            self.platform
            + " CREATE TABLE auth_rate_limits(bucket TEXT PRIMARY KEY,attempts INTEGER,expires_at INTEGER);"
            + " INSERT INTO auth_rate_limits VALUES('b1',1,100);"
            + " CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER,revoked_at INTEGER);"
            + " INSERT INTO sessions VALUES('expired_tok',100,NULL),('active_tok',9999999999,NULL);"
        )
        (self.root / 'platform.sql').unlink()
        self.manifest['databases']['platform'] = exported_sql(self.root / 'platform.sql', before_platform)
        self.backup['createdAt'] = 200_000
        swept_platform = (
            self.platform
            + " CREATE TABLE auth_rate_limits(bucket TEXT PRIMARY KEY,attempts INTEGER,expires_at INTEGER);"
            + " CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER,revoked_at INTEGER);"
            + " INSERT INTO sessions VALUES('active_tok',9999999999,NULL);"
        )
        self.prove('transient-swept', None, swept_platform)
        lost_active = swept_platform.replace("INSERT INTO sessions VALUES('active_tok',9999999999,NULL);", '')
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED'):
            self.prove('lost-active-session', None, lost_active)


if __name__ == '__main__': unittest.main()
