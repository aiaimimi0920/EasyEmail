// Transport only prebuilt entrypoints and Web assets. The fixed checkout owns SQL and target wiring.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { artifactFiles, sha256, workspace } from '../service/cloudflare/scripts/release-artifacts.mjs';

const required = {
  email: ['email/bundle/worker.js'],
  platform: ['platform/server/worker.mjs', 'platform/web/index.html', 'platform/web/assets/app.js'],
};
const maxBytes = 32 * 1024 * 1024;

function unpack(raw, role, sourceSha) {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  assert.deepEqual(Object.keys(value), ['schemaVersion', 'sourceSha', 'role', 'files']);
  assert.equal(value.schemaVersion, 1);
  assert.equal(value.sourceSha, sourceSha);
  assert.equal(value.role, role);
  assert.ok(Array.isArray(value.files) && value.files.length <= 65);
  assert.ok(Buffer.from(JSON.stringify(value)).equals(raw), 'Non-canonical module');
  const names = new Set();
  const files = value.files.map(row => {
    assert.ok(Array.isArray(row) && row.length === 2);
    const [name, content] = row;
    assert.ok(typeof name === 'string' && typeof content === 'string');
    assert.ok(required[role].includes(name) || (role === 'platform' &&
      /^platform\/web\/assets\/(?:app|chunk-[a-zA-Z0-9_-]{1,64})\.(?:js|css)$/.test(name)));
    assert.ok(!names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    const bytes = Buffer.from(content, 'base64');
    assert.ok(bytes.length && bytes.toString('base64') === content);
    if (name.startsWith('platform/web/')) assert.ok(bytes.length <= 8 * 1024 * 1024);
    return [name, bytes];
  });
  for (const name of required[role]) assert.ok(files.some(([file]) => file === name));
  return files;
}

export async function exportModules(candidate, directory, sourceSha) {
  assert.match(sourceSha, /^[0-9a-f]{40}$/);
  await fs.mkdir(directory);
  const artifacts = [];
  for (const role of Object.keys(required)) {
    const paths = [required[role][0]];
    if (role === 'platform') {
      paths.push(...artifactFiles(path.join(candidate, 'platform/web')).map(name => 'platform/web/' + name));
    }
    const files = [];
    for (const name of paths) files.push([name, await fs.readFile(path.join(candidate, name), 'base64')]);
    const raw = Buffer.from(JSON.stringify({ schemaVersion: 1, sourceSha, role, files }));
    assert.ok(raw.length <= maxBytes);
    unpack(raw, role, sourceSha);
    await fs.writeFile(path.join(directory, 'module-' + role), raw, { flag: 'wx' });
    artifacts.push({ id: role, size: raw.length, sha256: sha256(raw) });
  }
  return artifacts;
}

async function verifiedBytes(directory, { id, size, sha256: expected }) {
  assert.ok(Number.isSafeInteger(size) && size > 0 && size <= maxBytes);
  const file = path.join(directory, 'module-' + id);
  const info = await fs.lstat(file, { bigint: true });
  assert.ok(info.isFile() && info.nlink === 1n && info.size === BigInt(size));
  const handle = await fs.open(file, 'r');
  try {
    const opened = await handle.stat({ bigint: true });
    assert.ok(opened.isFile() && opened.nlink === 1n && opened.size === info.size &&
      opened.dev === info.dev && opened.ino === info.ino);
    const bytes = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const raw = bytes.subarray(0, offset);
    assert.ok(offset === size && sha256(raw) === expected, 'Unconfirmed module');
    return raw;
  } finally { await handle.close(); }
}

export async function materializeModules({ directory, artifacts }, candidate, sourceSha) {
  assert.ok(path.isAbsolute(directory) && !directory.startsWith('\\\\'));
  const root = await fs.realpath(directory);
  assert.equal(path.relative(directory, root), '');
  const relative = path.relative(await fs.realpath(workspace), root);
  assert.ok(relative.startsWith('..' + path.sep) || path.isAbsolute(relative));
  assert.deepEqual(artifacts.map(row => row.id), Object.keys(required));
  for (const row of artifacts) {
    const raw = await verifiedBytes(root, row);
    for (const [name, bytes] of unpack(raw, row.id, sourceSha)) {
      const file = path.join(candidate, name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes, { flag: 'wx' });
    }
  }
}
