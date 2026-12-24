import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { releaseInputs } from '../../service/cloudflare/scripts/release-artifacts.mjs';
import { preflight } from '../preflight.mjs';

test('production candidate can be assembled from the two fixed modules, without shipping SQL or instance config', { timeout: 180000 }, async () => {
  const root = await fs.mkdtemp(path.join(process.env.EASYEMAIL_TEST_ROOT, 'ee-preflight-'));
  const output = path.join(root, 'result');
  const sha = releaseInputs().head;
  await assert.rejects(preflight('0'.repeat(40), output), /source mismatch/);
  const artifacts = await preflight(sha, output);
  assert.deepEqual(artifacts.map(row => row.id), ['email', 'platform']);
  assert.deepEqual((await fs.readdir(path.join(output, 'modules'))).sort(), ['module-email', 'module-platform']);
  for (const { id } of artifacts) {
    const value = JSON.parse(await fs.readFile(path.join(output, 'modules/module-' + id)));
    assert.equal(value.sourceSha, sha);
    assert.ok(value.files.every(([name]) => !/\.(sql|json|map)$/.test(name)));
  }
});
