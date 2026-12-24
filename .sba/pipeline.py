"""Opt-in promotion contract for two release-stamped Worker modules, never live data."""
import argparse
import hashlib
import json
from pathlib import Path

from boundary import digest, exact, matches, require


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / '.sba/manifest.json'
INVALID = 'EASYEMAIL_BUILD_PLAN_INVALID'
ROLES = ('email', 'platform')


def inputs(paths):
    # All selected inputs are text. Use Git LF semantics across Windows checkouts.
    return {path: hashlib.sha256((ROOT / path).read_bytes().replace(b'\r\n', b'\n')).hexdigest() for path in paths}


def pipeline_for(manifest):
    locks = inputs(['service/cloudflare/package-lock.json', 'service/cloudflare/.npmrc',
                    'upstreams/cloudflare_temp_email/worker/pnpm-lock.yaml',
                    'upstreams/cloudflare_temp_email/worker/patches/telegraf@4.16.3.patch', '.sba/dependencies.json'])
    tools = {'runtime': manifest['runtime'], 'node': '22.22.2',
             **inputs(['service/cloudflare/package.json', 'upstreams/cloudflare_temp_email/worker/package.json',
                       '.sba/dependencies.json'])}
    arguments = inputs(['service/cloudflare/scripts/build.mjs', 'service/cloudflare/scripts/prepare-release.mjs',
                        'upstreams/cloudflare_temp_email/worker/scripts/build-local.mjs', '.sba/prepare.mjs',
                        '.sba/modules.mjs', '.sba/preflight.mjs', '.sba/release-stamp.mjs'])
    compatibility = inputs(['.sba/deployment.json', 'service/cloudflare/scripts/deployment-config.mjs',
                            '.sba/object-control.mjs', 'upstreams/cloudflare_temp_email/db/schema.sql',
                            *sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / 'service/cloudflare/migrations').glob('*.sql'))])
    contract = {'lockDigest': digest(locks), 'toolchainDigest': digest(tools), 'argumentsDigest': digest(arguments),
                'architecture': 'win32-x64'}
    return {**contract, 'modules': [
        {'id': role, 'kind': 'runtime', 'version': manifest['version'], 'dependsOn': [] if role == 'email' else ['email'],
         'compatibility': digest([role, contract, compatibility])} for role in ROLES]}


def validate_plan(plan, manifest):
    require(manifest['pipeline'] == pipeline_for(manifest), 'EASYEMAIL_BUILD_CONTRACT_CHANGED')
    exact(plan, ['buildKey', 'runId', 'artifacts', 'skip', 'observationDigest'])
    require(matches('[0-9a-f]{64}', plan['buildKey']) and type(plan['runId']) is int and 0 < plan['runId'] < 2**53, INVALID)
    # Both entrypoints include the new SHA and configuration digest. Neither can be skipped.
    require(plan['skip'] == [] and plan['observationDigest'] is None, 'EASYEMAIL_MODULE_SKIP_UNSUPPORTED')
    require(isinstance(plan['artifacts'], list) and len(plan['artifacts']) == len(ROLES), INVALID)
    for role, row in zip(ROLES, plan['artifacts']):
        exact(row, ['id', 'size', 'sha256'])
        require(row['id'] == role and type(row['size']) is int and 0 < row['size'] <= 32 * 1024**2
                and matches('[0-9a-f]{64}', row['sha256']), INVALID)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--enable', action='store_true', help='Write the reviewed pipeline into the candidate manifest')
    options = parser.parse_args()
    manifest = json.loads(MANIFEST.read_bytes())
    expected = pipeline_for(manifest)
    if options.enable:
        manifest['pipeline'] = expected
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf8', newline='\n')
    elif 'pipeline' in manifest:
        require(manifest['pipeline'] == expected, 'EASYEMAIL_BUILD_CONTRACT_CHANGED')
    print(json.dumps(expected, separators=(',', ':')))
