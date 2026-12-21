#!/usr/bin/env node
/*
 * package.json's prepare script, and safe to run by hand.
 *
 * Hooks that silently do nothing are worse than no hooks: the next person
 * assumes the suite ran because a commit exists. So every exit here is a
 * decision, not a fall-through.
 *
 *   - git missing from PATH  -> failure. A hook manager that cannot see git
 *     cannot know whether it armed anything, and a silent 0 would be a lie.
 *   - this checkout is not a repository -> nothing to arm, said out loud, and
 *     success: an unpacked source tree is a legitimate way to read this project.
 *   - this project sits inside somebody else's repository -> the hooks of that
 *     outer repository belong to its owner, so this script leaves them alone and
 *     says which hooks it declined to set.
 *   - a shipped hook is missing or not executable -> failure, with the command
 *     that fixes it. An executable hook committed as 100644 is the same silent
 *     gate: git checks the file out without the bit and never runs it.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = ['pre-commit', 'pre-push'];

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      // Pinned to English on purpose: the messages below decide whether git is
      // absent, this is not a repository, or something else went wrong, and a
      // locale-translated "not a git repository" reads as "something else".
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    }).trim();
  } catch (e) {
    if (e.code === 'ENOENT') {
      process.stderr.write(
        'git was not found on PATH, so the local hooks could not be armed.\n' +
          'Install git, or run the checks yourself: npm test.\n'
      );
      process.exit(1);
    }
    const message = `${e.stderr || e.message}`;
    if (/not a git repository/i.test(message) || e.status === 128) return null;
    process.stderr.write(`git ${args.join(' ')} failed: ${message.trim().split('\n')[0]}\n`);
    process.exit(1);
  }
}

const toplevel = git(['rev-parse', '--show-toplevel']);
if (toplevel === null) {
  process.stdout.write(
    'This checkout is not a git repository, so there are no local hooks to arm. ' +
      'Run npm test to check this hub by hand.\n'
  );
  process.exit(0);
}
if (path.resolve(toplevel) !== root) {
  process.stderr.write(
    `This project lives inside another repository (${toplevel}). Its hooks belong to ` +
      'that repository, so core.hooksPath was not changed here. Run npm test by hand.\n'
  );
  process.exit(0);
}

const problems = [];
for (const hook of HOOKS) {
  const file = path.join(root, '.githooks', hook);
  if (!existsSync(file)) {
    problems.push(`.githooks/${hook} is missing from the tree.`);
    continue;
  }
  const body = readFileSync(file, 'utf8');
  const effective = body
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !line.startsWith('#') &&
        line !== 'set -e' &&
        line !== 'exit 0' &&
        !/^unset \$\(git rev-parse --local-env-vars\)$/.test(line) &&
        !/^(export|IFS=|cd )/.test(line)
    )
    .join('\n');
  if (!effective) {
    problems.push(
      `.githooks/${hook} has no command that can fail: it always returns success, which is ` +
        'a gate that reports a pass it did not test.'
    );
    continue;
  }
  const mode = statSync(file).mode;
  if (!(mode & 0o111)) {
    try {
      chmodSync(file, mode | 0o755);
    } catch {}
    if (!(statSync(file).mode & 0o111)) {
      problems.push(
        `.githooks/${hook} is not executable, so git would never run it. ` +
          `Fix with: chmod +x .githooks/${hook}`
      );
      continue;
    }
    process.stdout.write(`made .githooks/${hook} executable.\n`);
  }
  const staged = git(['ls-files', '--stage', '--', `.githooks/${hook}`]);
  if (staged) {
    const indexMode = staged.split('\t')[0].split(' ')[0];
    if (indexMode !== '100755') {
      problems.push(
        `.githooks/${hook} is tracked as ${indexMode}, so a fresh clone loses the exec bit ` +
          `and the gate never runs. Fix with: git update-index --chmod=+x .githooks/${hook}`
      );
    }
  } else {
    process.stdout.write(`.githooks/${hook} is not staged yet; stage it with its exec bit.\n`);
  }
}
if (problems.length) {
  for (const p of problems) process.stderr.write(p + '\n');
  process.exit(1);
}

git(['config', '--local', 'core.hooksPath', '.githooks']);
const configured = git(['config', '--local', 'core.hooksPath']);
if (configured !== '.githooks') {
  process.stderr.write(`core.hooksPath reads "${configured}" instead of ".githooks".\n`);
  process.exit(1);
}
process.stdout.write(
  `Local git hooks armed: core.hooksPath=.githooks (${HOOKS.join(', ')}).\n`
);
