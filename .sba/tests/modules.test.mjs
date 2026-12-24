import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { exportModules, materializeModules } from '../modules.mjs';
import { sha256 } from '../../service/cloudflare/scripts/release-artifacts.mjs';

test('promote only static modules; reject drift, stale source, duplicate entries and paths outside the ABI', async () => {
  const root = await fs.mkdtemp(path.join(process.env.EASYEMAIL_TEST_ROOT, 'ee-modules-'));
  const candidate = path.join(root, 'candidate'), directory = path.join(root, 'modules');
  const sha = 'a'.repeat(40);
  for (const name of ['email/bundle/worker.js','platform/server/worker.mjs','platform/web/index.html',
    'platform/web/assets/app.js','platform/web/assets/chunk-X.js','email/wrangler.json','platform/server/worker.mjs.map']) {
    const file = path.join(candidate, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, name);
  }
  const artifacts = await exportModules(candidate, directory, sha);
  const prepare = (target, source = sha) => materializeModules({ directory, artifacts }, path.join(root, target), source);
  await prepare('passed');
  assert.equal(await fs.readFile(path.join(root, 'passed/platform/web/assets/app.js'), 'utf8'), 'platform/web/assets/app.js');
  assert.deepEqual(await fs.readdir(path.join(root, 'passed/platform/server')), ['worker.mjs']);
  assert.deepEqual(await fs.readdir(path.join(root, 'passed/email')), ['bundle']);
  await assert.rejects(prepare('foreign', 'b'.repeat(40)));
  const file = path.join(directory, 'module-platform');
  const payload = JSON.parse(await fs.readFile(file));
  await fs.writeFile(file, Buffer.alloc(artifacts[1].size));
  await assert.rejects(prepare('corrupt'));
  for (const [i, extra] of [payload.files[0], ['../../outside', 'YWJj'], ['platform/web/assets/CON.js', 'YWJj']].entries()) {
    const raw = Buffer.from(JSON.stringify({ ...payload, files: [...payload.files, extra] }));
    await fs.writeFile(file, raw);
    Object.assign(artifacts[1], { size: raw.length, sha256: sha256(raw) });
    await assert.rejects(prepare('invalid-' + i));
  }
  await fs.link(file, path.join(root, 'alias'));
  await assert.rejects(prepare('link'));
});
