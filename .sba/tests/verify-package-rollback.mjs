// Explicit local-only old -> candidate -> identical old package rehearsal.
// Usage: node .sba/tests/verify-package-rollback.mjs <old-release> <new-release>
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { verifyStampedRelease, releasePath } from '../release-stamp.mjs';
import { sha256 } from '../../service/cloudflare/scripts/release-artifacts.mjs';
import { releaseRuntimeFixture, RELEASE_PASSWORD } from '../../service/cloudflare/tests/release-runtime-fixture.mjs';
import { newKey } from '../../service/cloudflare/tests/runtime-harness.mjs';
import { attachmentMail, downloadPath } from '../../service/cloudflare/tests/attachment-fixture.mjs';

assert.equal(process.argv.length, 4, 'Pass the two sealed release directories');
const packages = await Promise.all(process.argv.slice(2).map(async input => {
  const directory = await fs.realpath(input);
  assert.match(directory, /^C:[\\/]/i, 'Packages must be on local C: storage');
  const proofPath = path.join(directory, 'sba-release.json');
  const bytes = await fs.readFile(proofPath), proof = JSON.parse(bytes);
  const digest = sha256(bytes), publish = path.join(directory, 'publish');
  await verifyStampedRelease(publish, proofPath, digest, proof.metadata);
  const target = JSON.parse(await fs.readFile(path.join(publish, 'target.json'), 'utf8'));
  assert.equal(target.acceptance?.workersDev, true, 'Only synthetic isolated packages are allowed');
  assert.ok(target.email.domains.every(domain => domain.endsWith('.test')));
  return { directory, publish, proofPath, proof, digest, target };
}));
const [previous, candidate] = packages;
assert.notEqual(previous.proof.metadata.sourceSha, candidate.proof.metadata.sourceSha);
assert.deepEqual(previous.target, candidate.target, 'Both packages must use the same local resource identities');
assert.deepEqual(previous.proof.files.map(row => row.path), candidate.proof.files.map(row => row.path),
  'This rehearsal supports replacements with an identical packaged file set');
for (const component of ['email', 'platform']) {
  assert.deepEqual(
    JSON.parse(await fs.readFile(path.join(previous.publish, component, 'wrangler.json'), 'utf8')),
    JSON.parse(await fs.readFile(path.join(candidate.publish, component, 'wrangler.json'), 'utf8')),
    'No configuration changes are allowed in this code-only rehearsal');
}
const proofs = new Map(packages.map(item => [item.digest, item]));
let fixture;
const stages = [];
try {
  fixture = await releaseRuntimeFixture(previous.target, {
    async prepare() { return { directory: previous.publish, manifestSha256: previous.digest }; },
    async verify(directory, digest) {
      const selected = proofs.get(digest); assert.ok(selected, 'Unknown external package digest');
      return verifyStampedRelease(directory, selected.proofPath, digest, selected.proof.metadata);
    },
  });
  const user = await fixture.register('rollback-owner');
  const allocated = await fixture.allocate(user.cookie, 'rollbackcheck');
  assert.equal(allocated.status, 201, allocated.text);
  const mailbox = allocated.body.mailbox;
  const attachment = attachmentMail(mailbox.address, Buffer.from([0, 255, 128, 33, 10, 13, 65, 0]));
  await fixture.deliver(mailbox.address, `Message-ID: <${crypto.randomUUID()}@example.test>\r\n${attachment.raw.raw}`);
  const sync = await fixture.request(`/api/v1/mailboxes/${mailbox.id}/sync`,
    { method: 'POST', cookie: user.cookie, body: {} });
  assert.equal(sync.status, 200, sync.text);
  const messages = await fixture.request(`/api/v1/mailboxes/${mailbox.id}/messages`, { cookie: user.cookie });
  assert.equal(messages.status, 200, messages.text);
  assert.equal(messages.body.items.length, 1);
  const message = messages.body.items[0], attachmentPath = downloadPath(mailbox, message);
  const key = await newKey(fixture, user.cookie, { scopes: ['messages:read'] });
  for (const binding of ['INBOX', 'OUTBOX']) {
    await (await fixture.bucket(binding)).put('rollback-byte-probe', attachment.bytes);
  }
  const snapshot = async () => {
    const result = {};
    for (const role of ['platform', 'email']) {
      const db = role === 'platform' ? fixture.db : fixture.emailDb;
      const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name").all()).results;
      result[role] = {};
      for (const { name } of tables) {
        const rows = (await db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all()).results;
        result[role][name] = rows.map(row => JSON.stringify(row)).sort();
      }
    }
    return result;
  };
  let baseline = await snapshot();
  async function check(selected, stage) {
    await fixture.checkIntegrity();
    assert.deepEqual(await snapshot(), baseline, 'Upgrade/restart must not modify existing database rows');
    for (const role of ['email', 'platform']) {
      const response = role === 'email' ? await fixture.emailRequest(releasePath) : await fixture.dispatch(releasePath);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), selected.proof.markers[role]);
    }
    const me = await fixture.request('/api/v1/me', { cookie: user.cookie });
    assert.equal(me.status, 200, me.text); assert.equal(me.body.user.id, user.id);
    const detail = await fixture.request(`/api/v1/mailboxes/${mailbox.id}/messages/${message.id}`,
      { token: key.token, origin: null });
    assert.equal(detail.status, 200, detail.text);
    const downloaded = await fixture.dispatch(attachmentPath, { headers: { cookie: user.cookie } });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), attachment.bytes);
    for (const binding of ['INBOX', 'OUTBOX']) {
      const object = await (await fixture.bucket(binding)).get('rollback-byte-probe');
      assert.deepEqual(Buffer.from(await object.arrayBuffer()), attachment.bytes);
    }
    stages.push({ stage, sourceSha: selected.proof.metadata.sourceSha,
      applicationVersion: selected.proof.metadata.applicationVersion, packageDigest: selected.digest, passed: true });
  }
  await check(previous, 'previous');
  for (const [selected, stage] of [[candidate, 'candidate'], [previous, 'rollback']]) {
    // Read probes legitimately update rate limits; compare every row across each switch, not across probes.
    baseline = await snapshot();
    // Nothing is deleted: the two verified packages have the exact same file set.
    await fixture.close();
    await fs.cp(selected.publish, fixture.candidate, { recursive: true, force: true });
    fixture.prepared.manifestSha256 = selected.digest;
    await fixture.restart();
    assert.deepEqual(await fixture.reapplyMigrations(), [], 'Code-only update must not apply new migrations');
    await check(selected, stage);
  }
  const passwordLogin = await fixture.request('/api/v1/auth/login', { method: 'POST',
    body: { username: user.username, password: RELEASE_PASSWORD } });
  assert.equal(passwordLogin.status, 200, passwordLogin.text);
  assert.equal(passwordLogin.body.user.id, user.id);
  const evidence = { status: 'passed', stages, sameStorage: true, remoteWrites: false,
    realIdpTested: false, checks: ['all-existing-database-rows', 'both-release-markers', 'existing-session',
      'existing-api-key', 'mail-and-attachment', 'both-r2-byte-probes', 'old-password-after-rollback', 'migration-integrity'],
    stateDirectory: path.join(fixture.directory, 's') };
  const evidencePath = path.join(fixture.directory, 'rollback-receipt.json');
  await fs.writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ ...evidence, evidencePath }, null, 2));
} finally {
  await fixture?.close();
}
