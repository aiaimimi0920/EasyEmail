import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function docsOnly(env, diff = args => execFileSync('git', args, { encoding: 'utf8' })) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, BASE_SHA: base } = env;
  if (event !== 'pull_request' && !(event === 'push' && ref === 'refs/heads/main')) return false;
  if (!base || !/^[a-f0-9]{40}$/.test(base) || /^0+$/.test(base)) return false;

  // Compare the checked-out PR merge tree to its actual base. A rename must include the old path.
  let files;
  try {
    files = diff(['diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--']);
  } catch {
    console.warn('Cannot determine changed files; using full validation.');
    return false;
  }
  return files.endsWith('\0') && files.slice(0, -1).split('\0').every(file =>
    /^(?:README|CONTRIBUTING|docs\/.+)\.md$/.test(file));
}

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${docsOnly(process.env)}\n`);
}
