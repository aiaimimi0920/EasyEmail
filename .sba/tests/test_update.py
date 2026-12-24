import os
import json
import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_deploy
from boundary import DeploymentError
from fixtures import request
from test_deploy_secrets import secret_environment


class UpdateTests(unittest.TestCase):
    def update(self, fail=None, mutation=False, drift=False, mailbox=None, lost=None, planned=False):
        root = Path(tempfile.mkdtemp(prefix='sba-update-', dir=os.environ['EASYEMAIL_TEST_ROOT']))
        value = request('update'); value['applicationVersion'] = '1.0.1'; value['sourceSha'] = 'c' * 40
        if planned: value['executionPlan'] = {'skip': []}
        events = []
        def step(name, result=None):
            def run(*args, **kwargs):
                events.append(name)
                if fail == name: raise DeploymentError('EASYEMAIL_SYNTHETIC_FAILURE')
                return result
            return run
        class Process:
            markers = {'email': {}, 'platform': {}}
            def __init__(self, request, release, directory, state, material): self.state = state
            def verify_seal(self): events.append('seal')
            def migrate_platform(self):
                events.append('migrations'); self.state.before_write('platform-migrations-applied')
                if mutation: raise DeploymentError('EASYEMAIL_SYNTHETIC_FAILURE')
            def publish(self, role): events.append(role); self.state.before_write(role + '-published')
        def backup(*args, **kwargs):
            events.append('backup')
            if fail == 'backup': raise DeploymentError('EASYEMAIL_SYNTHETIC_FAILURE')
            args[1].state.before_write('snapshot-archive-persisted')
            if fail == 'backup-partial': raise DeploymentError('EASYEMAIL_SYNTHETIC_FAILURE')
            return {'manifest': {'synthetic': True}, 'directory': root, 'id': 'a' * 64, 'createdAt': 1,
                    'object': {'key': '_easyemail-sba/backups/synthetic', 'version': 'verified-version'}}
        state = {'resources': 'a' * 64, 'domains': {}, 'routing': None}
        def managed(*args):
            events.append('managed')
            if fail == 'managed': raise DeploymentError('EASYEMAIL_SYNTHETIC_FAILURE')
            return {**state, 'resources': 'b' * 64} if drift and events.count('managed') > 1 else state
        with ExitStack() as stack:
            stack.enter_context(patch.dict(os.environ, secret_environment()))
            if mailbox:
                def accept(path, deadline):
                    event = json.loads(path.with_suffix('.json').read_bytes())
                    events.append(event['id'] + ':' + event['status'])
                    if event['sequence'] == lost: raise DeploymentError('EASYEMAIL_CHECKPOINT_UNCONFIRMED')
                    path.touch(exist_ok=False)
                stack.enter_context(patch.dict(os.environ, {'SBA_CHECKPOINT_DIR': str(mailbox)}))
                stack.enter_context(patch('progress.wait_ack', side_effect=accept))
                stack.enter_context(patch('progress.observe', return_value='a' * 64))
            stack.enter_context(patch('update_deploy.verify_uploaded_worker', side_effect=step('download')))
            stack.enter_context(patch.object(update_deploy, 'prepare_release', return_value=root / 'release'))
            stack.enter_context(patch.object(update_deploy, 'DeploymentProcess', Process))
            stack.enter_context(patch.object(update_deploy, 'CloudApi'))
            stack.enter_context(patch.object(update_deploy, 'RuntimeClient'))
            stack.enter_context(patch.object(update_deploy, 'managed_state', side_effect=managed))
            stack.enter_context(patch.object(update_deploy, 'capture_backup', side_effect=backup))
            def store(config, secret, operation):
                class Store: state = operation
                return Store()
            stack.enter_context(patch.object(update_deploy, 'ObjectStore', side_effect=store))
            for name in ('verify_settings', 'email_version', 'migrate_email', 'verify_database_initialization', 'prove_update_preserved', 'verify_administrator'):
                stack.enter_context(patch.object(update_deploy, name, side_effect=step(name)))
            def public(request, *, expected_markers=None):
                if planned and request['sourceSha'] != 'b' * 40: self.assertIsNotNone(expected_markers)
                return step('old-public' if request['sourceSha'] == 'b' * 40 else 'new-public', [{'id': 'public-proof', 'passed': True}])()
            stack.enter_context(patch.object(update_deploy, 'verify_public', side_effect=public))
            result = update_deploy.update(value, root / 'operation')
        return result, events

    def test_checkpoints_fence_writes_and_retain_authenticated_stage_boundaries(self):
        def run(**kw):
            box = Path(tempfile.mkdtemp(dir=os.environ['EASYEMAIL_TEST_ROOT']))
            return self.update(mailbox=box, **kw)
        result, events = run(planned=True)
        self.assertEqual(result['status'], 'succeeded')
        self.assertEqual(events.count('download'), 2)
        self.assertTrue({'plan-applied', 'modules-verified'} <= {row['id'] for row in result['checks']})
        self.assertLess(events.index('backup:started'), events.index('backup'))
        self.assertLess(events.index('backup:succeeded'), events.index('migrations'))
        self.assertLess(events.index('email-publish:succeeded'), events.index('platform'))
        self.assertEqual(result['diagnostics']['stages'][-1]['id'], 'public-verify')
        for lost, status, absent in [(1, 'failed', 'backup'), (2, 'unknown', 'migrations'), (3, 'unknown', 'migrations')]:
            result, events = run(lost=lost)
            self.assertEqual(result['status'], status)
            self.assertNotIn(absent, events)
            self.assertFalse(result['diagnostics']['retryable'])
        result, events = run(mutation=True)
        self.assertEqual(events[-1], 'platform-migrate:unknown')
        self.assertEqual(result['diagnostics']['effects'], 'POSSIBLE')
        result, events = run(fail='download', planned=True)
        self.assertEqual(result['status'], 'unknown')
        self.assertNotIn('modules-verified', {row['id'] for row in result['checks']})
        result, _ = run(fail='new-public', planned=True)
        self.assertEqual(result['status'], 'unknown')
        self.assertEqual(result['diagnostics']['effects'], 'COMMITTED')
        result, _ = run(fail='new-public')
        self.assertEqual(result['status'], 'deployed-unverified')
        self.assertEqual(result['checks'][-1]['passed'], False)

    def test_backup_precedes_all_upgrade_writes_and_preservation_precedes_success(self):
        result, events = self.update()
        self.assertEqual(result['status'], 'succeeded')
        self.assertLess(events.index('old-public'), events.index('backup'))
        self.assertLess(events.index('backup'), events.index('migrations'))
        self.assertLess(events.index('email'), events.index('migrate_email'))
        self.assertLess(events.index('migrate_email'), events.index('platform'))
        self.assertLess(events.index('prove_update_preserved'), events.index('verify_administrator'))
        self.assertTrue({'backup-created', 'data-preserved'} <= {row['id'] for row in result['checks']})
        self.assertNotIn('lifecycle', result); self.assertNotIn('synthetic', str(result))

    def test_preflight_or_backup_failure_never_publishes_or_migrates(self):
        for stage in ('old-public', 'managed', 'email_version', 'backup'):
            result, events = self.update(fail=stage)
            self.assertEqual(result['status'], 'failed')
            self.assertNotIn('migrations', events); self.assertNotIn('email', events)
            self.assertNotIn('backup-created', {row['id'] for row in result['checks']})

    def test_migration_failure_and_any_post_backup_uncertainty_are_unknown_without_replay(self):
        result, events = self.update(mutation=True)
        self.assertEqual(result['status'], 'unknown'); self.assertEqual(events.count('migrations'), 1)
        for stage in ('migrate_email', 'prove_update_preserved', 'verify_administrator'):
            result, events = self.update(fail=stage)
            self.assertEqual(result['status'], 'unknown')
            if stage == 'prove_update_preserved': self.assertNotIn('data-preserved', {row['id'] for row in result['checks']})
        result, events = self.update(fail='backup-partial')
        self.assertEqual(result['status'], 'unknown'); self.assertNotIn('migrations', events)

    def test_resource_drift_after_backup_stops_upgrade(self):
        result, events = self.update(drift=True)
        self.assertEqual(result['status'], 'unknown'); self.assertNotIn('migrations', events)
        self.assertEqual(result['errorCode'], 'EASYEMAIL_INSTANCE_CHANGED')

    def test_only_final_public_failure_after_data_and_private_acceptance_is_deployed_unverified(self):
        result, events = self.update(fail='new-public')
        self.assertEqual(result['status'], 'deployed-unverified')
        self.assertTrue({'backup-created', 'data-preserved'} <= {row['id'] for row in result['checks']})
        self.assertIn('verify_administrator', events)


if __name__ == '__main__': unittest.main()
