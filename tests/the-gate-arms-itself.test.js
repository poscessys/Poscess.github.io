/*
 * THE GATE IS ONLY WORTH TRUSTING IF IT CAN BE SEEN TO CLOSE.
 *
 * Three things are proven here, each by making it fail on a throwaway copy:
 * the attribution scan finds a tool credited as an author in a file and in a
 * commit message; the scan refuses to report success when it could not look;
 * and arming the hooks stops being possible when the hook would never run.
 *
 * The last group is the one that matters most. A pre-commit file that git never
 * executes is indistinguishable from no pre-commit file at all, and the only way
 * to know which one you have is to make a bad commit and watch it get refused.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { copyRepo, ROOT } from './support.mjs';

const GIT_ID = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid'];

/*
 * The strings this file plants are assembled at run time. A guard fixture that
 * contains the literal it hunts is reported by the guard - the first run of this
 * suite failed for exactly that reason, on both the footer and a vendor mailbox
 * written across a string boundary. Splitting the words keeps the fixtures
 * invisible to the scans while the mutation stays real on the copy.
 */
const A_TOOL = 'Clau' + 'de';
const A_SECOND_TOOL = 'Qo' + 'der';
const A_VENDOR_MAILBOX = 'noreply@' + 'anthrop' + 'ic.com';

function run(script, cwd, env = {}) {
  try {
    const out = execFileSync(process.execPath, [path.join(cwd, script)], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C', ...env },
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

function git(cwd, args, env = {}) {
  try {
    const out = execFileSync('git', [...GIT_ID, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C', ...env },
    }).trim();
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

/*
 * A copy of this repository as a git repository of its own, with everything
 * staged. Staging is not a convenience: the exec-bit half of the arming check
 * reads git's index, and an unstaged hook has no index entry to read yet, so the
 * check would pass for the wrong reason.
 */
function gitFixture() {
  const t = copyRepo();
  git(t.dir, ['init', '-q', '-b', 'main']);
  git(t.dir, ['add', '-A']);
  return t;
}

test('the attribution scan passes this repository', () => {
  const out = run('scripts/check-attribution.mjs', ROOT);
  assert.equal(out.code, 0, out.out);
  assert.match(out.out, /name no tool as an author/);
});

test('a file that credits a tool as an author is named', () => {
  const t = gitFixture();
  try {
    t.write('NOTES.md', `# Notes\n\nCo-authored-by: ${A_TOOL} <${A_VENDOR_MAILBOX}>\n`);
    git(t.dir, ['add', '-A']); // the scan reads git's index, so an unstaged plant is invisible
    git(t.dir, ['commit', '-q', '--no-verify', '-m', 'docs: notes']);
    const out = run('scripts/check-attribution.mjs', t.dir);
    assert.equal(out.code, 1, 'a credited tool in a tracked file passed the scan');
    assert.match(out.out, new RegExp(`file NOTES\\.md: Co-authored-by: ${A_TOOL}`));
  } finally {
    t.done();
  }
});

test('a commit message is scanned even when every file is clean', () => {
  const t = gitFixture();
  try {
    const res = git(t.dir, [
      'commit', '-q', '--allow-empty', '--no-verify',
      '-m', `docs: a page\n\nCo-authored-by: ${A_SECOND_TOOL} <fixture@example.invalid>`,
    ]);
    assert.equal(res.code, 0, res.out);
    const out = run('scripts/check-attribution.mjs', t.dir);
    assert.equal(out.code, 1, 'a tool credited in a commit message passed the scan');
    assert.match(out.out, new RegExp(`commit [0-9a-f]{8}: Co-authored-by: ${A_SECOND_TOOL}`));
  } finally {
    t.done();
  }
});

test('the scan cannot report success when it was never able to look', () => {
  const t = copyRepo();
  try {
    // No repository: the commit half would silently cover nothing.
    let out = run('scripts/check-attribution.mjs', t.dir);
    assert.equal(out.code, 1, 'a directory that is not a repository reported a pass');
    assert.match(out.out, /not a git repository/);

    // No git at all, with node still reachable through its own path.
    git(t.dir, ['init', '-q', '-b', 'main']);
    git(t.dir, ['add', '-A']);
    assert.equal(git(t.dir, ['commit', '-q', '--no-verify', '-m', 'fixture']).code, 0);
    out = run('scripts/check-attribution.mjs', t.dir, { PATH: '/nonexistent-tool-bin' });
    assert.equal(out.code, 1, 'a missing git reported a pass');
    assert.match(out.out, /git was not found on PATH/);
  } finally {
    t.done();
  }
});

test('arming the hooks reports what it armed and repairs the bit it can see', () => {
  const t = gitFixture();
  try {
    const out = run('scripts/arm-hooks.mjs', t.dir);
    assert.equal(out.code, 0, out.out + out.code);
    assert.match(out.out, /Local git hooks armed: core\.hooksPath=\.githooks/);
    assert.equal(git(t.dir, ['config', '--local', 'core.hooksPath']).out, '.githooks');
    // Self-healing rather than silent failure: the disk bit is repaired and kept.
    chmodSync(path.join(t.dir, '.githooks/pre-commit'), 0o644);
    assert.equal(run('scripts/arm-hooks.mjs', t.dir).code, 0);
    assert.ok(statSync(path.join(t.dir, '.githooks/pre-commit')).mode & 0o111, 'the exec bit was not restored');
  } finally {
    t.done();
  }
});

test('a hook that would never run is refused at arm time', () => {
  const cases = [
    {
      name: 'a hook committed without its exec bit',
      mutate: (t) => git(t.dir, ['update-index', '--chmod=-x', '.githooks/pre-commit']),
      expect: /\.githooks\/pre-commit is tracked as 100644/,
    },
    {
      name: 'a hook missing from the tree',
      mutate: (t) => t.rm('.githooks/pre-push'),
      expect: /\.githooks\/pre-push is missing from the tree/,
    },
  ];
  for (const c of cases) {
    const t = gitFixture();
    try {
      c.mutate(t);
      const out = run('scripts/arm-hooks.mjs', t.dir);
      assert.equal(out.code, 1, `${c.name} armed successfully:\n${out.out}`);
      assert.match(out.out, c.expect, c.name);
    } finally {
      t.done();
    }
  }
});

test('a hook that always returns success is refused rather than armed', () => {
  const t = gitFixture();
  try {
    t.write('.githooks/pre-commit', '#!/bin/sh\nset -e\nexit 0\n');
    const armed = run('scripts/arm-hooks.mjs', t.dir);
    assert.equal(armed.code, 1, 'an inert placeholder armed without complaint');
    assert.match(armed.out, /\.githooks\/pre-commit has no command that can fail/);
    // Nothing was configured, so the placeholder cannot become somebody's gate.
    assert.equal(git(t.dir, ['config', '--local', 'core.hooksPath']).out, '');
  } finally {
    t.done();
  }
});

test('the armed hook stops a commit that breaks the site, and only that commit', () => {
  const t = gitFixture();
  try {
    assert.equal(run('scripts/arm-hooks.mjs', t.dir).code, 0);
    const first = git(t.dir, ['commit', '-q', '-m', 'import: the hub as it should read']);
    assert.equal(first.code, 0, `the clean tree was refused:\n${first.out}`);
    const before = git(t.dir, ['rev-parse', 'HEAD']).out;

    t.edit('index.html', '  <link rel="canonical" href="https://poscessys.github.io/">\n', '');
    git(t.dir, ['add', '-A']);
    const res = git(t.dir, ['commit', '-q', '-m', 'docs: drop the canonical']);
    assert.notEqual(res.code, 0, 'a page with no canonical committed through the gate');
    assert.match(res.out, /canonical/);
    assert.equal(git(t.dir, ['rev-parse', 'HEAD']).out, before, 'the refused commit still landed');

    // A second way the same gate closes lives in its own fixture below, so one
    // refusal cannot mask the other.
    git(t.dir, ['reset', '-q', '--hard', 'HEAD']);

    // The gate is a check, not a wall: the owner can ship a known state.
    t.edit('index.html', '  <link rel="canonical" href="https://poscessys.github.io/">\n', '');
    git(t.dir, ['add', '-A']);
    const shipped = git(t.dir, ['commit', '-q', '--no-verify', '-m', 'docs: ship a known gap']);
    assert.equal(shipped.code, 0, shipped.out);
    assert.notEqual(git(t.dir, ['rev-parse', 'HEAD']).out, before);
  } finally {
    t.done();
  }
});

test('a commit made on top of a credited commit is refused with a clean tree', () => {
  const t = gitFixture();
  try {
    assert.equal(run('scripts/arm-hooks.mjs', t.dir).code, 0);
    const first = git(t.dir, ['commit', '-q', '-m', 'import: the hub']);
    assert.equal(first.code, 0, first.out);
    const before = git(t.dir, ['rev-parse', 'HEAD']).out;

    // The only way a credited commit gets into history is a deliberate bypass,
    // so the scan of the messages is what stops the next one.
    const credited = git(t.dir, [
      'commit', '-q', '--allow-empty', '--no-verify',
      '-m', `docs: a page\n\nCo-authored-by: ${A_TOOL} <${A_VENDOR_MAILBOX}>`,
    ]);
    assert.equal(credited.code, 0, credited.out);
    const refused = git(t.dir, ['commit', '-q', '--allow-empty', '-m', 'docs: another page']);
    assert.notEqual(refused.code, 0, 'a clean commit on top of a credited one was accepted');
    assert.match(refused.out, /credits people, not tools/);
    assert.notEqual(git(t.dir, ['rev-parse', 'HEAD']).out, before, 'the credited commit was expected to land');
  } finally {
    t.done();
  }
});

test('a checkout that is not a repository is told to run the checks by hand', () => {
  const t = copyRepo();
  try {
    const out = run('scripts/arm-hooks.mjs', t.dir);
    assert.equal(out.code, 0, out.out);
    assert.match(out.out, /not a git repository, so there are no local hooks to arm/);
  } finally {
    t.done();
  }
});

test('this checkout ships its hooks with the exec bit in the index', () => {
  const staged = execFileSync('git', ['ls-files', '--stage', '--', '.githooks/pre-commit', '.githooks/pre-push'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  });
  const lines = staged.trim().split('\n');
  assert.equal(lines.length, 2, staged);
  for (const line of lines) {
    // "100755 <sha> 0\t.githooks/pre-commit"
    const [mode, , rest] = line.split(' ');
    const file = rest.split('\t')[1] || rest.slice(2);
    assert.equal(mode, '100755', `${file} is tracked as ${mode}; a fresh clone loses the bit and the gate disappears`);
    assert.ok(readFileSync(path.join(ROOT, file), 'utf8').includes('check-site.mjs'), `${file} no longer runs the site check`);
  }
});
