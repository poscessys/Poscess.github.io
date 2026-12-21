/*
 * WHAT THIS RELEASE CLAIMS ABOUT ITSELF.
 *
 * A documentation hub has no binary to carry a version, so the number lives in two
 * places that a person and a tool each read: package.json and the README status line.
 * This fork ships on 1.0.0 — a release version, not a prerelease tag — and the guards
 * below plant one defect per promise and require the checker to name the file that has
 * to change, rather than exit with a parse error or stay silent.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkSite, copyRepo, findings, ROOT } from './support.mjs';

function named(run, file, re) {
  const lines = findings(run.out).filter((f) => f.startsWith(`${file}:`));
  assert.ok(lines.length, `nothing was reported about ${file}:\n${run.out}`);
  const line = lines.find((l) => re.test(l));
  assert.ok(line, `nothing said about ${file} matched ${re}: ${lines.join(' | ')}`);
  return line;
}

const readHere = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

test('the release this checkout declares is 1.0.0, in both files that say it', () => {
  assert.equal(JSON.parse(readHere('package.json')).version, '1.0.0', 'package.json does not carry the version this fork ships on');
  assert.match(readHere('README.md'), /Version 1\.0\.0/, 'the README does not state the version');
  assert.equal(checkSite(ROOT).code, 0, 'the tree it publishes from is not coherent');
});

test('a version bump nobody documented is named on the file that lies', () => {
  const t = copyRepo();
  try {
    t.edit('package.json', '"version": "1.0.0"', '"version": "1.1.0"');
    const run = checkSite(t.dir);
    const line = named(run, 'README.md', /does not state Version 1\.1\.0/);
    assert.ok(!line.startsWith('README.md: there is no'), `the wrong rule fired: ${line}`);
  } finally {
    t.done();
  }
});

test('a prerelease tag is not this project releasing', () => {
  const t = copyRepo();
  try {
    t.edit('package.json', '"version": "1.0.0"', '"version": "1.0.0-rc.1"');
    const run = checkSite(t.dir);
    named(run, 'package.json', /is not a release version like 1\.0\.0/);
  } finally {
    t.done();
  }
});

test('a version that is not a string cannot be compared to anything', () => {
  const t = copyRepo();
  try {
    t.edit('package.json', '"version": "1.0.0"', '"version": 1.0');
    const run = checkSite(t.dir);
    named(run, 'package.json', /is not a release version like 1\.0\.0/);
  } finally {
    t.done();
  }
});

test('a manifest that stopped being JSON is named, not raised', () => {
  const t = copyRepo();
  try {
    t.write('package.json', `${t.read('package.json').replace('"version": "1.0.0",', '')},]`);
    const run = checkSite(t.dir);
    named(run, 'package.json', /is not readable JSON/);
    assert.ok(!run.out.includes('node:internal'), `a raw stack leaked instead of a message:\n${run.out}`);
  } finally {
    t.done();
  }
});

test('deleting the manifest says there is no version on record', () => {
  const t = copyRepo();
  try {
    t.rm('package.json');
    const run = checkSite(t.dir);
    assert.equal(run.code, 1, 'a hub with no manifest passed the release check');
    named(run, 'package.json', /there is no manifest/);
  } finally {
    t.done();
  }
});
