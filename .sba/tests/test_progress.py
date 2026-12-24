import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError
from cloud_transport import OperationState
from fixtures import request
from progress import Progress, wait_ack, observe


class ProgressTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(dir=os.environ['EASYEMAIL_TEST_ROOT']))
        self.mailbox = self.root / 'checkpoints'
        self.mailbox.mkdir()
        self.state = OperationState(self.root, request()['taskId'])
        env = patch.dict(os.environ, {'SBA_CHECKPOINT_DIR': str(self.mailbox)})
        env.start()
        self.addCleanup(env.stop)

    def test_file_protocol_no_untrusted_text_and_no_reused_confirmation(self):
        progress = Progress(request(), self.state)
        events = []
        def acknowledge(path, deadline):
            self.assertFalse(path.exists())
            self.assertFalse(list(self.mailbox.glob('*.pending')))
            events.append(json.loads(path.with_suffix('.json').read_bytes()))
            path.touch()
            wait_ack(path, deadline)
        with patch('progress.wait_ack', side_effect=acknowledge), patch('progress.observe', side_effect=['a'*64, 'b'*64]):
            with progress.stage('email-publish', 'target-0'):
                self.assertEqual(len(events), 1)
                self.state.before_write('email-worker-published')
        self.assertEqual([(e['sequence'], e['status'], e['effects']) for e in events],
                         [(1, 'started', 'POSSIBLE'), (2, 'succeeded', 'COMMITTED')])
        self.assertEqual(events[1]['resources'], [{'key': 'target-0', 'versionDigest': 'b'*64}])
        with self.assertRaises(DeploymentError): Progress(request(), self.state)

    def test_missing_or_nonempty_ack_never_authorizes_write(self):
        path = self.mailbox / 'checkpoint-1.ack'
        with self.assertRaises(DeploymentError): wait_ack(path, 0)
        path.write_bytes(b'not an ack')
        with self.assertRaises(DeploymentError): wait_ack(path, float('inf'))

    def test_worker_version_requires_the_expected_presence_and_changes_with_the_revision(self):
        api = Mock(); config = request()['configuration']
        api.get.return_value = []
        absent = observe(api, config, 'target-0', exists=False)
        with self.assertRaises(DeploymentError): observe(api, config, 'target-0', exists=True)
        row = {'id': config['email']['name'], 'modified_on': '2026-01-01T00:00:00Z'}
        api.get.return_value = [row]
        with self.assertRaises(DeploymentError): observe(api, config, 'target-0', exists=False)
        before = observe(api, config, 'target-0', exists=True)
        row['etag'] = 'version-2'
        self.assertEqual(len({absent, before, observe(api, config, 'target-0', exists=True)}), 3)

    def test_database_observation_is_schema_only_and_backup_uses_the_verified_object_version(self):
        api = Mock(); config = request()['configuration']
        api.query.return_value = [{'type': 'table', 'name': 'users', 'sql': 'CREATE TABLE users(id)'}]
        before = observe(api, config, 'resource-platformDb')
        self.assertIn('FROM sqlite_master', api.query.call_args.args[1])
        api.query.return_value = []
        self.assertNotEqual(before, observe(api, config, 'resource-platformDb'))
        api.get.return_value = {'name': config['platform']['outboxBucket'], 'creation_date': '2026-01-01'}
        self.assertNotEqual(observe(api, config, 'resource-outbox'), observe(api, config, 'resource-outbox', backup_version='revision'))

    def test_planned_deployment_cannot_silently_lose_mailbox(self):
        del os.environ['SBA_CHECKPOINT_DIR']
        with self.assertRaises(DeploymentError): Progress({**request(), 'executionPlan': {}}, self.state)
