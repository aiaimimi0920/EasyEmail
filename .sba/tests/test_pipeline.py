import copy
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError
from contract import validated_request
from fixtures import request
from pipeline import pipeline_for
from release import prepare_release
import test_contract


class PipelineTests(unittest.TestCase):
    def test_missing_build_directory_stops_before_checkout(self):
        root = Path(tempfile.mkdtemp(dir=os.environ['EASYEMAIL_TEST_ROOT']))
        with patch.dict(os.environ, {'SBA_BUILD_DIR': ''}), patch('release.BuildRunner') as runner:
            with self.assertRaises(DeploymentError):
                prepare_release({**request(), 'executionPlan': {'artifacts': []}}, root / 'build')
            runner.assert_not_called()

    def test_plan_required_only_for_enabled_release_actions(self):
        root = Path(tempfile.mkdtemp(dir=os.environ['EASYEMAIL_TEST_ROOT']))
        manifest = json.loads((Path(__file__).parents[1] / 'manifest.json').read_bytes())
        manifest['pipeline'] = pipeline_for(manifest)
        (root / '.sba').mkdir()
        (root / '.sba/manifest.json').write_text(json.dumps(manifest), encoding='utf8')
        value = request()
        value['executionPlan'] = {'buildKey': 'a'*64, 'runId': 12, 'skip': [], 'observationDigest': None,
                                  'artifacts': [{'id': role, 'sha256': 'b'*64, 'size': 3} for role in ('email', 'platform')]}
        with patch('contract.subprocess.check_output', side_effect=test_contract.ContractTests().git):
            self.assertEqual(validated_request(value, root), value)
            for mutate in (lambda r: r.pop('executionPlan'), lambda r: r.update(action='verify'),
                           lambda r: r['executionPlan'].update(runId=True), lambda r: r['executionPlan'].update(skip=['email']),
                           lambda r: r['executionPlan']['artifacts'].reverse(), lambda r: r['executionPlan'].update(extra=1),
                           lambda r: r['executionPlan']['artifacts'][0].update(size=33554433)):
                bad = copy.deepcopy(value)
                mutate(bad)
                with self.assertRaises(DeploymentError): validated_request(bad, root)
            del manifest['pipeline']
            (root / '.sba/manifest.json').write_text(json.dumps(manifest), encoding='utf8')
            with self.assertRaises(DeploymentError): validated_request(value, root)
