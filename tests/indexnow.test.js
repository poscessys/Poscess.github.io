/*
 * WHAT THE SUBMISSION SAYS WHEN IT CANNOT DO ITS JOB.
 *
 * A red check on a runner is not a diagnosis. These guards run scripts/submit-indexnow.mjs
 * against a copy of the tree with fetch() replaced (tests/fake-indexnow.mjs), break one
 * precondition at a time, and require the script to name what it found - and, for the
 * failures that happen before the endpoint is asked, to prove in its own transcript that
 * nothing was submitted. A message that only says "HTTP 400" leaves the next person
 * reading a specification instead of the failure.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { copyRepo, ROOT } from './support.mjs';
import { SITE, keyFile } from '../scripts/site-identity.mjs';

const FAKE = path.join(ROOT, 'tests/fake-indexnow.mjs');
const H = new URL(SITE.servedOrigin).host;

function submit(t, { mode, args = [] } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'poscess-submit-'));
  const logFile = path.join(dir, 'calls.txt');
  try {
    const run = spawnSync(
      process.execPath,
      ['--import', `file://${FAKE}`, path.join(t.dir, 'scripts/submit-indexnow.mjs'), ...args],
      {
        cwd: t.dir,
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C', LANG: 'C', POSCESS_FAKE_INDEXNOW: mode, POSCESS_FAKE_LOG: logFile },
      }
    );
    const asked = exists(logFile) ? readFileSync(logFile, 'utf8') : '';
    return { code: run.status, out: `${run.stdout}${run.stderr}`, asked };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const exists = (f) => {
  try {
    readFileSync(f);
    return true;
  } catch {
    return false;
  }
};

test('--dry-run validates the payload without touching the network', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'accepted', args: ['--dry-run'] });
    assert.equal(run.code, 0, run.out);
    assert.equal(run.asked, '', 'the dry run fetched something it promised not to');
    const payload = JSON.parse(run.out);
    assert.equal(payload.host, H);
    assert.equal(payload.key, SITE.indexNowKey);
    assert.equal(payload.keyLocation, `https://${H}/${keyFile()}`);
    assert.ok(payload.urlList.includes(`https://${H}/fr/`), 'the French hub is not being announced');
    assert.ok(payload.urlList.includes(`https://${H}/llms.txt`), 'llms.txt is not being announced');
    assert.ok(payload.urlList.every((u) => new URL(u).hostname === H), 'a URL from another host reached the payload');
  } finally {
    t.done();
  }
});

test('a sitemap entry on a host this submission cannot speak for is refused by name', () => {
  const t = copyRepo();
  try {
    t.write('sitemap.xml', t.read('sitemap.xml').replace(`https://${H}/fr/`, 'https://cdn-partner.example/fr/'));
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 1, 'a foreign sitemap URL was accepted');
    assert.match(run.out, new RegExp(`sitemap\\.xml lists https://cdn-partner\\.example/fr/, which is not a page on ${H}`));
    assert.match(run.out, /IndexNow would credit the submission to the wrong site/);
    assert.equal(run.asked, '', 'it asked the endpoint anyway after refusing');
  } finally {
    t.done();
  }
});

test('a malformed URL is named as one, not raised as a stack trace', () => {
  const t = copyRepo();
  try {
    t.write('sitemap.xml', t.read('sitemap.xml').replace('https://poscessys.github.io/fr/', 'not a url'));
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 1);
    assert.match(run.out, /submit-indexnow: sitemap\.xml lists "not a url", which is not a URL/);
    assert.ok(!run.out.includes('throw new') && !run.out.includes('node:internal'), `a raw stack leaked instead of a message:\n${run.out}`);
  } finally {
    t.done();
  }
});

test('an empty sitemap says which file is empty', () => {
  const t = copyRepo();
  try {
    t.write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n');
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 1);
    assert.match(run.out, /submit-indexnow: sitemap\.xml contains no <loc> entries/);
    assert.equal(run.asked, '');
  } finally {
    t.done();
  }
});

test('a key file that is not in the tree is refused before any request', () => {
  const t = copyRepo();
  try {
    t.rm(keyFile());
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 1, 'a submission went out with no key file to verify it');
    assert.match(run.out, new RegExp(`${keyFile()} is not in the tree`));
    assert.equal(run.asked, '', 'the endpoint was asked even though the key file is missing');
  } finally {
    t.done();
  }
});

test('a key file that disagrees with identity is named on both values', () => {
  const t = copyRepo();
  try {
    t.write(keyFile(), 'rotated-but-identity-not-updated');
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 1);
    assert.match(run.out, new RegExp(`${keyFile()} holds "rotated-but-identity-not-updated" but identity declares ${SITE.indexNowKey}`));
    assert.match(run.out, /IndexNow would answer InvalidKey/);
    assert.equal(run.asked, '');
  } finally {
    t.done();
  }
});

test('a key file that is not live yet explains what is missing', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'key-404' });
    assert.equal(run.code, 1);
    assert.match(run.out, new RegExp(`the key file answered HTTP 404 at https://${H}/${keyFile()}`));
    assert.match(run.out, /Pages has not published it yet/);
    assert.match(run.out, /Nothing was submitted\./);
    assert.ok(!run.asked.includes('POST'), `it posted after the key check failed:\n${run.asked}`);
  } finally {
    t.done();
  }
});

test('a key file that is not what this checkout declares is reported as a split', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'key-mismatch' });
    assert.equal(run.code, 1);
    assert.match(run.out, /publishes "a-key-nobody-declared" while this checkout declares/);
    assert.match(run.out, /Nothing was submitted\./);
    assert.ok(!run.asked.includes('POST'), 'the batch was submitted despite the mismatch');
  } finally {
    t.done();
  }
});

test('a key file the host cannot answer for is not read as a rejection', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'key-server-error' });
    assert.equal(run.code, 1);
    assert.match(run.out, /the key file answered HTTP 503/);
    assert.match(run.out, /fetch what poscessys\.github\.io serves at that path/);
  } finally {
    t.done();
  }
});

test('a host that answers nothing is reported at the step that failed first', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'unreachable' });
    assert.equal(run.code, 1);
    assert.match(run.out, new RegExp(`could not fetch https://${H}/${keyFile()} to verify the key \\(fetch failed\\)`));
    assert.match(run.out, /Nothing was submitted\./);
    assert.ok(!run.asked.includes('POST'), `it tried to submit although the key could not be verified:\n${run.asked}`);
  } finally {
    t.done();
  }
});

test('an unreachable endpoint is reported as itself, with the count at risk', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'endpoint-down' });
    assert.equal(run.code, 1);
    assert.match(run.out, /https:\/\/api\.indexnow\.org\/indexnow could not be reached \(fetch failed\)/);
    assert.match(run.out, /URLs were not submitted\./);
    assert.ok(run.asked.includes(`GET https://${H}/${keyFile()}`), 'the key was never verified, so this is not the branch under test');
  } finally {
    t.done();
  }
});

test('a rejection quotes what IndexNow said', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'rejected' });
    assert.equal(run.code, 1);
    assert.match(run.out, /IndexNow answered HTTP 400 for \d+ URLs on poscessys\.github\.io/);
    assert.match(run.out, /InvalidKey/);
    assert.match(run.out, /The key is not valid for the submitted host/);
    assert.match(run.out, new RegExp(`keyLocation https://${H}/${keyFile()}`));
  } finally {
    t.done();
  }
});

test('a rejection with no body says that, rather than printing silence', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'empty-rejection' });
    assert.equal(run.code, 1);
    assert.match(run.out, /HTTP 403[\s\S]*\(no body in the response\)/);
  } finally {
    t.done();
  }
});

test('an accepted submission reports how much it sent', () => {
  const t = copyRepo();
  try {
    const run = submit(t, { mode: 'accepted' });
    assert.equal(run.code, 0, run.out);
    assert.match(run.out, new RegExp(`IndexNow accepted (\\d+) URLs with HTTP 202`));
    const count = Number(run.out.match(/accepted (\d+) URLs/)[1]);
    assert.ok(count >= 20, `only ${count} URLs were submitted for a 20-page site`);
    assert.ok(run.asked.includes('POST https://api.indexnow.org/indexnow'), run.asked);
  } finally {
    t.done();
  }
});
