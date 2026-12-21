import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');

/*
 * Every guard test works on a copy, never on this checkout.
 *
 * A mutation that lands in the real tree and is "restored" by writing the old
 * text back leaves a residue the moment the test throws halfway through, and the
 * next person's npm test starts red for a reason that never shipped. A copy is
 * thrown away instead of repaired.
 */
export function copyRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'poscess-site-'));
  cpSync(ROOT, dir, {
    recursive: true,
    filter: (src) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(src),
  });
  return {
    dir,
    read: (rel) => readFileSync(path.join(dir, rel), 'utf8'),
    write: (rel, text) => writeFileSync(path.join(dir, rel), text),
    edit: (rel, find, replace) => {
      const before = readFileSync(path.join(dir, rel), 'utf8');
      if (!before.includes(find)) throw new Error(`fixture: ${rel} does not contain ${JSON.stringify(find)}`);
      writeFileSync(path.join(dir, rel), before.replace(find, replace));
    },
    rm: (rel) => rmSync(path.join(dir, rel), { force: true }),
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/*
 * Run the copy's own checker against the copy. Not the checkout's script: a test
 * that mutates scripts/site-identity.mjs has to be read by the identity file it
 * just changed, or the mutation proves nothing.
 */
export function checkSite(rootDir) {
  const args = [path.join(rootDir, 'scripts/check-site.mjs'), '--root', rootDir];
  try {
    const out = execFileSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

/* The checker prints one "file: expectation" line per finding. */
export function findings(out) {
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.includes(': '));
}
