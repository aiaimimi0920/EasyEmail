import copy
import hashlib
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError
from d1_snapshot import prove_preserved
from fixtures import configuration
from snapshot_fixtures import MemoryStore, exported_sql
from update_preservation import prove_update_preserved


class NormalInboxPreservationTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='normal-progress-', dir=os.environ['EASYEMAIL_TEST_ROOT']))
        self.now = int(time.time()) - 2
        self.start = self.now - 30
        self.email = 'CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);'
        migrations = Path(__file__).resolve().parents[2] / 'service/cloudflare/migrations'
        self.base = '''CREATE TABLE users(id TEXT PRIMARY KEY,status TEXT);
            INSERT INTO users VALUES('owner','active');
            CREATE TABLE normal_accounts(id TEXT PRIMARY KEY,user_id TEXT,revision INTEGER,enabled INTEGER,deleted_at INTEGER,credential_cipher TEXT);
            INSERT INTO normal_accounts VALUES('acc','owner',2,1,NULL,'protected');
            CREATE TABLE mailboxes(id TEXT PRIMARY KEY, synced_at INTEGER, sync_revision INTEGER, status TEXT,
                paused INTEGER,disabled_at INTEGER,released_at INTEGER,expired_at INTEGER,sync_token TEXT,
                sync_lease_until INTEGER,sync_error TEXT,sync_missing INTEGER);
            INSERT INTO mailboxes VALUES('temp',1,4,'active',0,NULL,NULL,NULL,NULL,NULL,NULL,0);
            CREATE TABLE retention_runs(id TEXT PRIMARY KEY);
            CREATE TABLE drafts(normal_reply_message_id TEXT,state TEXT);
            CREATE TABLE normal_outgoing_messages(reply_message_id TEXT,state TEXT);'''
        for filename in ['0024_normal_inbox.sql', '0025_normal_inbox_access.sql', '0036_normal_inbox_retention.sql',
                         '0055_normal_server_folder_inbox.sql']:
            self.base += '\n' + (migrations / filename).read_text(encoding='utf8')
        self.base += '''ALTER TABLE normal_inbox_state ADD COLUMN future BLOB;
            INSERT INTO normal_inbox_state(account_id,source_hash,epoch_id,uid_validity,version,after_uid,updated_at,future)
            VALUES('acc','source','epoch','123',7,25,1,X'01');'''
        self.store = MemoryStore()
        old = self.store.seed('INBOX', 'prior', b'old')
        self.manifest = {'databases': {role: exported_sql(self.root / (role + '.sql'), sql)
                                       for role, sql in [('email', self.email), ('platform', self.base)]},
                         'objects': [{'bucket': 'INBOX', 'source': old, 'sha256': hashlib.sha256(b'old').hexdigest()}]}
        self.sequence = 0

    def batch(self, version=7, uid=25, items=None):
        items = items or []
        size = sum(item['rawBytes'] + item['contentBytes'] for item in items)
        manifest = json.dumps({'items': items, 'skipped': [], 'recent': []})
        return f'''INSERT INTO normal_inbox_requests VALUES('req{version}','acc','key{version}',2,{self.now-2},NULL,NULL);
            INSERT INTO normal_inbox_batches(id,account_id,account_revision,source_hash,from_version,epoch_id,
                uid_validity,after_uid,reset,complete,item_count,storage_bytes,manifest,status,created_at,committed_at,request_id)
            VALUES('b{version}','acc',2,'source',{version},'epoch','123',{uid},0,1,{len(items)},{size},'{manifest}',
                'committed',{self.now},{self.now},'req{version}');
            UPDATE normal_inbox_state SET version={version+1},after_uid={uid},updated_at={self.now};'''

    def prove(self, changes, window=True):
        def export(api, database, role, directory, **kwargs):
            sql = self.email if role == 'email' else self.base + changes
            return exported_sql(Path(directory) / (role + '.sql'), sql)
        self.sequence += 1
        self.checks = []
        prove_update_preserved({'manifest': self.manifest, 'directory': self.root}, None, self.store, configuration(),
                               self.root / str(self.sequence), exporter=export, checks=self.checks,
                               upgrade_started=self.start if window else None)

    def test_concurrent_temp_and_normal_sync_reprove_all_other_cells_without_mutating_backup(self):
        original = copy.deepcopy(self.manifest)
        sql = self.batch() + self.batch(8) + f'UPDATE mailboxes SET synced_at={self.now},sync_revision=5;'
        self.prove(sql)
        self.assertEqual({c['id'] for c in self.checks if c['passed']},
                         {'normal-inbox-sync-verified', 'mailbox-sync-progress-verified'})
        self.assertEqual(self.manifest, original)
        with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_SOURCE_DATABASE_CHANGED'):
            prove_preserved(original['databases']['platform']['witness'], self.root / '1/platform.sql', exact=True)
        with self.assertRaisesRegex(DeploymentError, 'ROWS_NOT_PRESERVED'):
            self.prove(sql, window=False)
        with self.assertRaisesRegex(DeploymentError, 'ROWS_NOT_PRESERVED'):
            self.prove(sql + "UPDATE normal_accounts SET credential_cipher='lost';")

    def test_incomplete_or_unrelated_commits_do_not_explain_progress(self):
        for change in ["DELETE FROM normal_inbox_state;", 'UPDATE normal_inbox_state SET version=9;',
                       'UPDATE normal_inbox_state SET after_uid=26;', 'UPDATE normal_inbox_state SET updated_at=2;',
                       "UPDATE normal_inbox_state SET claim_token='busy',claim_revision=2,claim_lease_until=5;",
                       'UPDATE normal_inbox_state SET cache_generation=2;', "UPDATE normal_inbox_state SET future=X'02';",
                       "UPDATE normal_inbox_state SET epoch_id='other';", 'UPDATE normal_inbox_batches SET account_revision=3;',
                       'UPDATE normal_inbox_batches SET reset=1;', 'UPDATE normal_inbox_batches SET retired_at=2;',
                       "UPDATE normal_inbox_batches SET status='staged',committed_at=NULL;",
                       "UPDATE normal_inbox_batches SET server_folder_id='other';", 'UPDATE normal_inbox_batches SET created_at=2;',
                       "UPDATE normal_inbox_requests SET error_code='failed';", 'UPDATE normal_inbox_batches SET item_count=1;',
                       'UPDATE normal_inbox_batches SET request_id=NULL;',
                       'UPDATE normal_inbox_batches SET from_version=6;', 'UPDATE normal_inbox_batches SET from_version=7.5;',
                       "UPDATE normal_inbox_batches SET manifest='[]';", 'UPDATE normal_inbox_state SET version=8.5;',
                       'UPDATE normal_inbox_batches SET after_uid=24; UPDATE normal_inbox_state SET after_uid=24;',
                       self.batch(8) + 'UPDATE normal_inbox_batches SET from_version=7;']:
            with self.subTest(change=change), self.assertRaisesRegex(DeploymentError, 'ROWS_NOT_PRESERVED'):
                self.prove(self.batch() + change)
            self.assertEqual(self.checks[-1], {'id': 'preserve-platform-normal-inbox-state-rows', 'passed': False})

    def test_new_mail_requires_exact_message_and_both_verified_objects(self):
        item = {'id': 'msg', 'uid': 26}
        for kind, suffix in [('raw', 'eml'), ('content', 'json')]:
            key = 'normal-inbox/v1/owner/acc/b7/26.' + suffix
            body = suffix.encode()
            self.store.seed('INBOX', key, body)
            item.update({kind + 'Key': key, kind + 'Bytes': len(body), kind + 'Sha256': hashlib.sha256(body).hexdigest()})
        sql = self.batch(uid=26, items=[item]) + f'''INSERT INTO normal_inbox_messages
            (id,account_id,batch_id,epoch_id,uid_validity,uid,raw_key,content_key,raw_sha256,content_sha256,
             raw_bytes,content_bytes,received_at,flags,observed_at) VALUES('msg','acc','b7','epoch','123',26,
             '{item["rawKey"]}','{item["contentKey"]}','{item["rawSha256"]}','{item["contentSha256"]}',3,4,1,'[]',{self.now});'''
        self.prove(sql)
        self.assertEqual(set(self.store.reads), {('INBOX', key) for key in self.store.rows['INBOX']})
        for change in ['DELETE FROM normal_inbox_messages;', 'UPDATE normal_inbox_messages SET raw_bytes=1;',
                       'UPDATE normal_inbox_messages SET purged_at=1;']:
            with self.assertRaisesRegex(DeploymentError, 'ROWS_NOT_PRESERVED'):
                self.prove(sql + change)
        self.store.seed('INBOX', item['rawKey'], b'bad')
        with self.assertRaisesRegex(DeploymentError, 'OBJECTS_NOT_PRESERVED'):
            self.prove(sql)
        self.store.seed('INBOX', item['rawKey'], b'eml')
        self.store.seed('INBOX', 'prior', b'new')
        with self.assertRaisesRegex(DeploymentError, 'OBJECTS_NOT_PRESERVED'):
            self.prove(sql)
