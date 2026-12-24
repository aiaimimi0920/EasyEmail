// No credentials or live descriptor. Build both Workers, then exercise the exact promotion path.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, workspace } from '../service/cloudflare/scripts/release-artifacts.mjs';
import { deploymentFixture } from '../service/cloudflare/tests/deployment-config-fixture.mjs';
import { exportModules } from './modules.mjs';
import { prepare } from './prepare.mjs';

const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
  cwd: workspace, encoding: 'utf8', windowsHide: true,
}).trim();

export async function preflight(sourceSha, output) {
  assert.match(sourceSha, /^[a-f0-9]{40}$/);
  assert.equal(git('rev-parse', 'HEAD'), sourceSha, 'Preflight source mismatch');
  assert.ok(path.isAbsolute(output));
  const manifest = JSON.parse(await fs.readFile(new URL('./manifest.json', import.meta.url)));
  const descriptor = deploymentFixture();
  const metadata = { applicationId: manifest.id, applicationVersion: manifest.version, sourceSha,
    configurationDigest: sha256(Buffer.from(JSON.stringify(descriptor))) };
  const input = { descriptor, metadata, providers: [] };
  await fs.mkdir(output);
  const built = path.join(output, 'built'), directory = path.join(output, 'modules');
  const original = await prepare(input, built);
  const artifacts = await exportModules(path.join(built, 'base/candidate'), directory, sourceSha);
  const promoted = await prepare({ ...input, modules: { directory, artifacts } }, path.join(output, 'promoted'));
  assert.deepEqual(promoted.markers, original.markers);
  // The wrapper is bundled per checkout; maps and Wrangler's bundle README are not runtime inputs.
  const runtime = file => !file.path.endsWith('.map') && !file.path.endsWith('/sba-entry.mjs') && file.path !== 'email/bundle/README.md';
  assert.deepEqual(promoted.files.filter(runtime), original.files.filter(runtime));
  return artifacts;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4, 'Usage: node .sba/preflight.mjs <commit> <absolute-new-output>');
  const clean = () => assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '', 'Dirty preflight checkout');
  clean();
  const artifacts = await preflight(process.argv[2], process.argv[3]);
  clean();
  console.log(JSON.stringify(artifacts));
}
