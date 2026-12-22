/*
 * THESE TESTS EXIST TO PROVE THE CHECKER BITES.
 *
 * scripts/check-site.mjs is the gate this repository publishes through, and a
 * gate nobody has seen close is a rumour. Every test here breaks one promise on
 * a throwaway copy of the tree and asserts the checker names that file and that
 * expectation. A check that passes on a broken copy tells you nothing about the
 * copy it passed on.
 *
 * Nothing here edits this checkout. The fixture is a temporary directory that is
 * deleted whatever happens, so a test that throws halfway through cannot leave
 * the next run starting red for a reason nobody shipped.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { checkSite, copyRepo, findings, ROOT } from './support.mjs';

import { SITE, origin, host, keyFile } from '../scripts/site-identity.mjs';

const O = origin();
const H = host();

test('the tree in this checkout passes the check it is published through', () => {
  const run = checkSite(ROOT);
  assert.equal(run.code, 0, run.out);
  assert.match(run.out, /The site is coherent/);
});

test('the check reads the copy it is pointed at, not this checkout', () => {
  const t = copyRepo();
  try {
    // The baseline claim this whole file rests on: a copy is green too.
    assert.equal(checkSite(t.dir).code, 0);
    t.write('brand-new.html', '<!doctype html><html lang="en"><head><title>Gap</title></head><body>only prose</body></html>');
    const run = checkSite(t.dir);
    assert.equal(run.code, 1, 'an unlisted page with no canonical passed the check');
    assert.ok(
      findings(run.out).some((f) => f.startsWith('brand-new.html:')),
      `the findings never named the new page:\n${run.out}`
    );
  } finally {
    t.done();
  }
});

test('a leftover of the previous brand is named, and the needle is not blind', () => {
  const t = copyRepo();
  try {
    // The self-reference trap: a scanner that matches its own source reports
    // itself. The needle is assembled at run time instead, so this file, which
    // contains no such sequence, is not a finding - and the planted file is.
    const planted = `${SITE.brand} — see the old ${'po' + 'sn' + 'ic'} name for history.`;
    t.write('retail-pos-hardware-checklist.md', `${planted}\n\n${t.read('retail-pos-hardware-checklist.md')}`);
    const run = checkSite(t.dir);
    assert.match(run.out, /retail-pos-hardware-checklist\.md: 1 byte-sequences of the previous brand remain/);
    assert.ok(
      !findings(run.out).some((f) => f.startsWith('tests/site.test.js:')),
      'the brand scan reported the test that plants it'
    );
  } finally {
    t.done();
  }
});

test('a brand misspelling is named as loudly as the old brand', () => {
  const t = copyRepo();
  try {
    // Real shape of the bug: an uppercase substitution that dropped a letter.
    // The wrong spelling is assembled at run time because this file is scanned
    // too - writing it literally makes this test the finding it reports, which is
    // exactly what happened on the first run of this suite.
    const miss = '>' + 'PO' + 'CESS' + '<';
    t.edit('mobile-stock-verification.html', '>POSCESS<', miss);
    const run = checkSite(t.dir);
    const line = findings(run.out).find((f) => f.startsWith('mobile-stock-verification.html:'));
    assert.ok(line, `the planted misspelling produced no finding:\n${run.out}`);
    assert.ok(line.includes(miss.slice(1, -1)), `the finding did not name the planted word: ${line}`);
    assert.match(line, new RegExp(`is not how ${SITE.brand} is spelled`));
  } finally {
    t.done();
  }
});

test('a domain nobody owns cannot be published as a canonical', () => {
  const t = copyRepo();
  try {
    t.edit('offline-vs-online-pos.html', `href="${O}/offline-vs-online-pos.html"`, `href="${SITE.canonicalOrigin}/offline-vs-online-pos.html"`);
    let run = checkSite(t.dir);
    assert.match(run.out, /declares https:\/\/www\.poscess\.com, which is not configured as a live domain/);
    assert.match(run.out, /canonical .* is not/);

    // The other half of the promise: flipping the one boolean moves the site.
    t.write('scripts/site-identity.mjs', t.read('scripts/site-identity.mjs').replace('customDomainLive: false', 'customDomainLive: true'));
    run = checkSite(t.dir);
    assert.ok(
      !findings(run.out).some((f) => f.includes('not configured as a live domain')),
      'the declared-domain rule still fired once the domain is marked live'
    );
    const esc = (u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(run.out, new RegExp(`canonical ${esc(O)}/ is not ${esc(SITE.canonicalOrigin)}/`));
  } finally {
    t.done();
  }
});

test('a page cannot declare two canonicals', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `<link rel="canonical" href="${O}/">`, `<link rel="canonical" href="https://elsewhere.example/">\n  <link rel="canonical" href="${O}/">`);
    const run = checkSite(t.dir);
    assert.match(run.out, /index\.html: 2 canonical links, expected exactly one/);
  } finally {
    t.done();
  }
});

test('a page on a host this project does not serve is named', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `<link rel="canonical" href="${O}/">`, `<link rel="canonical" href="https://wrong.github.io/">`);
    let run = checkSite(t.dir);
    assert.match(run.out, /index\.html: canonical https:\/\/wrong\.github\.io\/ is not https:\/\/poscessys\.github\.io\//);

    // No page spells an og:url today. Where one is added it must agree.
    t.edit('index.html', '</title>', '</title>\n  <meta property="og:url" content="https://other.example/">');
    run = checkSite(t.dir);
    assert.match(run.out, /og:url https:\/\/other\.example\/ is not/);

    t.rm('index.html');
    run = checkSite(t.dir);
    assert.match(run.out, /index\.html: the hub is not in the tree/);
  } finally {
    t.done();
  }
});

test('structured data names this project or says nothing useful', () => {
  const t = copyRepo();
  try {
    t.edit('retail-pos-go-live-checklist.html', '"name": "Poscess"', '"name": "Someone Else Ltd"');
    let run = checkSite(t.dir);
    assert.match(run.out, /structured data names "Someone Else Ltd" as the organisation, not Poscess/);

    t.write('retail-pos-go-live-checklist.html', t.read('retail-pos-go-live-checklist.html').replace('"Someone Else Ltd"', '"Poscess"'));
    t.edit('retail-pos-go-live-checklist.html', '"url": "https://poscessys.github.io/"', '"url": "https://cdn-partner.example/"');
    run = checkSite(t.dir);
    assert.match(run.out, /structured data points at https:\/\/cdn-partner\.example\/, not at /);

    t.rm('pos-evaluation-checklist.html');
    run = checkSite(t.dir);
    assert.match(run.out, /sitemap\.xml: lists pos-evaluation-checklist\.html/);
  } finally {
    t.done();
  }
});

test('a page fetches nothing it does not own', () => {
  const t = copyRepo();
  try {
    t.edit('mobile-stock-verification.html', 'src="assets/mobile-stock/01-inventory.png"', 'src="https://cdn.example.com/01-inventory.png"');
    let run = checkSite(t.dir);
    assert.match(run.out, /loads https:\/\/cdn\.example\.com\/01-inventory\.png from another host/);

    t.write('mobile-stock-verification.html', t.read('mobile-stock-verification.html').replace('https://cdn.example.com/', 'assets/mobile-stock/'));
    t.edit('mobile-stock-verification.html', 'src="assets/mobile-stock/02-on-hand.png"', 'src="assets/mobile-stock/02-missing.png"');
    run = checkSite(t.dir);
    assert.match(run.out, /references assets\/mobile-stock\/02-missing\.png, which is not in the tree/);

    t.edit('index.html', 'href="retail-pos-go-live-checklist.html"', 'href="a-page-nobody-wrote.html"');
    run = checkSite(t.dir);
    assert.match(run.out, /index\.html: links a-page-nobody-wrote\.html, which is not in the tree/);
  } finally {
    t.done();
  }
});

test('the sitemap is the tree, in both directions', () => {
  const t = copyRepo();
  try {
    const xml = t.read('sitemap.xml');
    const one = xml.match(/<url>[^<]*<loc>[^<]*\/([a-z-]+)\.html<\/loc>/);
    assert.ok(one, 'fixture: no plain page URL found in the sitemap');

    // A page Pages serves that the sitemap forgot.
    t.write('sitemap.xml', xml.replace(/<url>\s*<loc>[^<]*<\/loc>\s*<lastmod>[^<]*<\/lastmod>\s*<\/url>/, ''));
    let run = checkSite(t.dir);
    assert.match(run.out, /sitemap\.xml: omits .*, which Pages will serve/);

    // A name that is not a page on this host.
    t.write('sitemap.xml', xml.replace('</urlset>', '<url><loc>https://api.github.com/</loc></url></urlset>'));
    run = checkSite(t.dir);
    assert.match(run.out, /lists https:\/\/api\.github\.com\/, which this host does not serve/);

    // The same page twice.
    t.write('sitemap.xml', xml.replace('</urlset>', xml.match(/<url>[\s\S]*?<\/url>/)[0] + '</urlset>'));
    run = checkSite(t.dir);
    assert.match(run.out, /sitemap\.xml: lists a page twice/);

    // A lastmod that has not happened yet.
    t.write('sitemap.xml', xml.replace(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/, '<lastmod>2031-01-01</lastmod>'));
    run = checkSite(t.dir);
    assert.match(run.out, /lastmod 2031-01-01 is in the future/);

    t.write('sitemap.xml', xml.replace(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/, '<lastmod>yesterday</lastmod>'));
    run = checkSite(t.dir);
    assert.match(run.out, /lastmod "yesterday" is not a YYYY-MM-DD date/);
  } finally {
    t.done();
  }
});

test('robots, llms.txt and the hub footer all point at the same project', () => {
  const t = copyRepo();
  try {
    t.edit('robots.txt', `Sitemap: ${O}/sitemap.xml`, 'Sitemap: https://somewhere.else/sitemap.xml');
    let run = checkSite(t.dir);
    assert.match(run.out, /robots\.txt: does not announce/);

    t.write('robots.txt', t.read('robots.txt').replace('https://somewhere.else/sitemap.xml', `${O}/sitemap.xml`));
    t.edit('llms.txt', `${O}/retail-pos-hardware-checklist.md`, 'https://vendor-partner.example/hardware.md');
    run = checkSite(t.dir);
    assert.match(run.out, /llms\.txt: links a host or repository this project does not publish/);

    t.write('llms.txt', t.read('llms.txt').replace('https://vendor-partner.example/hardware.md', `${O}/retail-pos-hardware-checklist.md`));
    t.edit('llms.txt', `${O}/retail-pos-go-live-checklist.html`, `${O}/retail-pos-deleted-checklist.html`);
    run = checkSite(t.dir);
    assert.match(run.out, /llms\.txt: links .*retail-pos-deleted-checklist\.html, which is not in the tree/);

    t.write('README.md', `Links: [www.poscess.com](${O}/)\n\n${t.read('README.md')}`);
    run = checkSite(t.dir);
    assert.match(run.out, /README\.md: link text says www\.poscess\.com but the href goes to /);

    t.write('README.md', t.read('README.md').replace(`Links: [www.poscess.com](${O}/)\n\n`, ''));
    t.edit('index.html', SITE.publisher, 'A Company With No Name');
    run = checkSite(t.dir);
    assert.match(run.out, /index\.html: the footer does not name the publisher identity declares/);
  } finally {
    t.done();
  }
});

test('the IndexNow key is one value in three places that have to agree', () => {
  const t = copyRepo();
  try {
    assert.ok(existsSync(`${t.dir}/${keyFile()}`), 'fixture: the key file is not in the copy');
    t.rm(keyFile());
    let run = checkSite(t.dir);
    assert.match(run.out, /the IndexNow key file is not published/);

    t.write(keyFile(), SITE.indexNowKey);
    t.write('ffffffffffffffffffffffffffffffff.txt', 'ffffffffffffffffffffffffffffffff');
    run = checkSite(t.dir);
    assert.match(run.out, /a second IndexNow key file is published/);
    t.rm('ffffffffffffffffffffffffffffffff.txt');

    t.write(keyFile(), 'rotated-but-identity-not-updated');
    run = checkSite(t.dir);
    assert.match(run.out, /the file does not contain the key identity declares/);

    t.write(keyFile(), SITE.indexNowKey);
    const wf = '.github/workflows/indexnow.yml';
    t.edit(wf, keyFile(), '00000000000000000000000000000000.txt');
    run = checkSite(t.dir);
    assert.match(run.out, /indexnow\.yml: does not watch .*\.txt, so a key change would not resubmit/);

    t.write(wf, t.read(wf).replace('00000000000000000000000000000000.txt', keyFile()));
    t.write('.github/workflows/deploy.yml', 'name: a second job\non: push\njobs: {}\n');
    run = checkSite(t.dir);
    assert.match(run.out, /\.github\/workflows: 2 workflows, expected the one IndexNow job/);

    t.rm('.github/workflows/deploy.yml');
    t.edit('scripts/submit-indexnow.mjs', 'const host = siteHost();', `const host = '${H}';`);
    run = checkSite(t.dir);
    assert.match(run.out, /submit-indexnow\.mjs: spells a host instead of reading site-identity\.mjs/);
  } finally {
    t.done();
  }
});

test('a guide is a page, a markdown twin, and an entry in llms.txt', () => {
  const t = copyRepo();
  try {
    t.rm('retail-pos-hardware-checklist.md');
    let run = checkSite(t.dir);
    assert.match(run.out, /retail-pos-hardware-checklist\.html: has no .*\.md, which README says every guide has/);

    t.write('retail-pos-hardware-checklist.md', '# too short\n');
    run = checkSite(t.dir);
    assert.match(run.out, /retail-pos-hardware-checklist\.md: is a stub next to a full page/);

    t.write('retail-pos-hardware-checklist.md', `# Retail POS hardware checklist\n\n${'steps for verifying a till, a scale and a printer in front of the shop. '.repeat(8)}`);
    t.edit('llms.txt', 'https://poscessys.github.io/retail-pos-hardware-checklist.md', 'https://poscessys.github.io/retail-pos-something-else.md');
    run = checkSite(t.dir);
    assert.match(run.out, /llms\.txt: does not list retail-pos-hardware-checklist/);
  } finally {
    t.done();
  }
});

test('the identity file is the only place these facts are decided', () => {
  const t = copyRepo();
  try {
    // Pages cannot import this file, so they quote it. If a quoted value stops
    // matching, the check has to notice rather than serve two truths.
    t.edit('scripts/site-identity.mjs', `publisher: "${SITE.publisher}"`, 'publisher: "Somebody Else"');
    let run = checkSite(t.dir);
    assert.match(run.out, /index\.html: the footer does not name the publisher identity declares/);

    t.write('scripts/site-identity.mjs', t.read('scripts/site-identity.mjs').replace('publisher: "Somebody Else"', `publisher: "${SITE.publisher}"`));
    t.edit('scripts/site-identity.mjs', `mark: "${SITE.mark}"`, 'mark: "assets/brand/gone.svg"');
    run = checkSite(t.dir);
    assert.match(run.out, /index\.html: does not carry assets\/brand\/gone\.svg/);

    t.edit('scripts/site-identity.mjs', 'servedOrigin: "https://poscessys.github.io"', 'servedOrigin: "https://other.github.io"');
    run = checkSite(t.dir);
    const moved = findings(run.out).filter((f) => f.includes('canonical'));
    assert.ok(moved.length >= 15, `only ${moved.length} pages noticed the origin move:\n${run.out}`);
  } finally {
    t.done();
  }
});
