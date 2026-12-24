import assert from 'node:assert/strict';
import test from 'node:test';
import { docsOnly } from '../validation-scope.mjs';

const sha = 'a'.repeat(40);
const event = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', BASE_SHA: sha };

test('only designated documentation paths qualify for the fast gate', () => {
  for (const type of ['push', 'pull_request']) {
    assert.equal(docsOnly({ ...event, GITHUB_EVENT_NAME: type }, (args) => {
      assert.deepEqual(args, ['diff', '--no-renames', '--name-only', '-z', sha, 'HEAD', '--']);
      return 'README.md\0CONTRIBUTING.md\0docs/adr/中文 文档.md\0';
    }), true);
  }
});

test('contracts, code renamed to docs, arbitrary markdown and ambiguous changes need full validation', () => {
  for (const files of ['', 'docs/api.json\0', 'docs/x.md\0src/x.ts\0', 'service/x.md\0', 'docs/x.md\ncode.ts\0']) {
    assert.equal(docsOnly(event, () => files), false);
  }
  assert.equal(docsOnly(event, () => { throw new Error('missing history'); }), false);
});

test('tags, manual runs and missing or malformed bases cannot skip release preflight', () => {
  for (const change of [{ GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_REF: 'refs/tags/v2.0.0' },
    { BASE_SHA: '' }, { BASE_SHA: '0'.repeat(40) }, { BASE_SHA: '--output=file' }]) {
    assert.equal(docsOnly({ ...event, ...change }, () => 'README.md\0'), false);
  }
});
