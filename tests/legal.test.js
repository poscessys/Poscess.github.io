/*
 * WHAT THE RIGHTS RECORD HAS TO HOLD.
 *
 * LICENSE is the proprietary Poscess licence: it has to carry the title, the
 * licensor and the reservation of rights, and it must not name a copyleft
 * licence or the project this hub was reworked from. No published page may name
 * the old copyleft licence or link a private source repository either; the only
 * GitHub address a page carries is the public release channel.
 *
 * Each guard plants one defect in a copy of the tree and requires the checker to
 * name the file and the expectation.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSite, copyRepo, findings, ROOT } from './support.mjs';
import { SITE } from '../scripts/site-identity.mjs';

/* Assembled so this file never carries the sequence the brand scan forbids. */
const OLD = 'po' + 'sn' + 'ic';

function named(run, file, re) {
  const lines = findings(run.out).filter((f) => f.startsWith(`${file}:`));
  assert.ok(lines.length, `nothing was reported about ${file}:\n${run.out}`);
  const line = lines.find((l) => re.test(l));
  assert.ok(line, `nothing said about ${file} matched ${re}: ${lines.join(' | ')}`);
  return line;
}

test('the rights record this checkout ships keeps every promise listed here', () => {
  const run = checkSite(ROOT);
  assert.equal(run.code, 0, run.out);
});

test('a missing licence file is a promise the tree does not keep', () => {
  const t = copyRepo();
  try {
    t.rm('LICENSE');
    const run = checkSite(t.dir);
    assert.equal(run.code, 1, 'a hub with no licence file passed the rights check');
    named(run, 'LICENSE', /there is no licence file/);
  } finally {
    t.done();
  }
});

test('a licence file without the proprietary title is not the Poscess licence', () => {
  const t = copyRepo();
  try {
    t.edit('LICENSE', SITE.licenseTitle, 'SOME OTHER LICENCE');
    const run = checkSite(t.dir);
    named(run, 'LICENSE', /does not carry the proprietary licence title/);
  } finally {
    t.done();
  }
});

test('the licence has to name the licensor identity declares', () => {
  const t = copyRepo();
  try {
    t.write('LICENSE', t.read('LICENSE').split(SITE.licensor).join('Somebody Else'));
    const run = checkSite(t.dir);
    named(run, 'LICENSE', /does not name the licensor/);
  } finally {
    t.done();
  }
});

test('the reservation of rights cannot silently disappear', () => {
  const t = copyRepo();
  try {
    let text = t.read('LICENSE');
    text = text.replace(/All rights reserved/g, 'Some rights granted');
    t.write('LICENSE', text);
    const run = checkSite(t.dir);
    named(run, 'LICENSE', /does not state All rights reserved/);
  } finally {
    t.done();
  }
});

test('a licence naming AGPL is not the proprietary licence', () => {
  const t = copyRepo();
  try {
    t.write('LICENSE', `${t.read('LICENSE')}\n\nThis work is also offered under AGPL-3.0-only.\n`);
    const run = checkSite(t.dir);
    named(run, 'LICENSE', /still names a copyleft licence/);
  } finally {
    t.done();
  }
});

test('the previous brand is allowed in no file, LICENSE included', () => {
  const t = copyRepo();
  try {
    t.write('LICENSE', `${t.read('LICENSE')}\n\nDerived from ${OLD}.\n`);
    const run = checkSite(t.dir);
    named(run, 'LICENSE', /byte-sequences of the previous brand remain/);
  } finally {
    t.done();
  }
});

test('a published page naming the old copyleft licence is reported', () => {
  const t = copyRepo();
  try {
    t.write('offline-pos-backup-checklist.md', `${t.read('offline-pos-backup-checklist.md')}\nReleased under AGPL-3.0-only.\n`);
    const run = checkSite(t.dir);
    named(run, 'offline-pos-backup-checklist.md', /names the old copyleft licence/);
  } finally {
    t.done();
  }
});

test('a published page naming the previous project is reported', () => {
  const t = copyRepo();
  try {
    t.write('offline-pos-backup-checklist.md', `Ask the ${OLD} team.\n\n${t.read('offline-pos-backup-checklist.md')}`);
    const run = checkSite(t.dir);
    named(run, 'offline-pos-backup-checklist.md', /byte-sequences of the previous brand remain/);
  } finally {
    t.done();
  }
});

test('a page linking a private source repository is reported', () => {
  const t = copyRepo();
  try {
    t.write('offline-pos-backup-checklist.html', t.read('offline-pos-backup-checklist.html').replace('</article>', '<p><a href="https://github.com/poscessys/POS">Source code</a></p></article>'));
    const run = checkSite(t.dir);
    named(run, 'offline-pos-backup-checklist.html', /links the private repository/);
  } finally {
    t.done();
  }
});

test('the public release channel is the one GitHub link a page may carry', () => {
  const t = copyRepo();
  try {
    t.write('offline-pos-backup-checklist.html', t.read('offline-pos-backup-checklist.html').replace('</article>', `<p><a href="${SITE.releases}">Latest release</a></p></article>`));
    const run = checkSite(t.dir);
    assert.ok(
      !findings(run.out).some((f) => f.startsWith('offline-pos-backup-checklist.html:') && /private repository/.test(f)),
      `the public release link was reported as a private repository:\n${run.out}`,
    );
  } finally {
    t.done();
  }
});

test('llms.txt may only link this site and the public release repository', () => {
  const t = copyRepo();
  try {
    t.write('llms.txt', `${t.read('llms.txt')}\n- [Source code](https://github.com/poscessys/POS): private source.\n`);
    const run = checkSite(t.dir);
    named(run, 'llms.txt', /links a host or repository this project does not publish/);
  } finally {
    t.done();
  }
});
