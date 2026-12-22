/*
 * THESE GUARDS EXIST BECAUSE A TRANSLATION PROMISE IS CHEAPER TO MAKE THAN TO KEEP.
 *
 * One hreflang line turns a page into a claim about another page: "the same
 * content, in French, is at this URL." Two failures follow from writing that line
 * without checking it - a URL nobody has written, and a French page that exists but
 * never says which English one it translates. Both are invisible in the browser and
 * visible to every crawler. Each test here plants exactly one of them on a throwaway
 * copy and requires the checker to name the file and the broken expectation.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkSite, copyRepo, findings, ROOT } from './support.mjs';
import { SITE, origin } from '../scripts/site-identity.mjs';

const O = origin();

function bites(run, file, re) {
  const lines = findings(run.out).filter((f) => f.startsWith(`${file}:`));
  assert.ok(lines.length, `nothing was reported about ${file}:\n${run.out}`);
  const line = lines.find((l) => re.test(l));
  assert.ok(line, `nothing said about ${file} matched ${re}: ${lines.join(' | ')}`);
  return line;
}

test('both locales ship the hub they point at', () => {
  const run = checkSite(ROOT);
  assert.equal(run.code, 0, run.out);
  const hub = readFileSync(`${ROOT}/index.html`, 'utf8');
  const fr = readFileSync(`${ROOT}/fr/index.html`, 'utf8');
  assert.ok(hub.includes(`hreflang="fr" href="${O}/fr/"`), 'the English hub never offers the French copy');
  assert.ok(fr.includes(`hreflang="en" href="${O}/"`), 'the French hub never offers the English copy');
  for (const [name, html] of [['index.html', hub], ['fr/index.html', fr]]) {
    assert.equal([...html.matchAll(/hreflang="x-default"/g)].length, 1, `${name} has no single x-default`);
  }
});

test('an hreflang to a page nobody wrote is named as a ghost', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `hreflang="fr" href="${O}/fr/"`, `hreflang="fr" href="${O}/fr/migration-checklist/"`);
    bites(checkSite(t.dir), 'index.html', /hreflang fr announces https:\/\/poscessys\.github\.io\/fr\/migration-checklist\/, which no page in the tree serves/);
  } finally {
    t.done();
  }
});

test('a translated page that stays silent about its origin makes them compete', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', '  <link rel="alternate" hreflang="fr" href="https://poscessys.github.io/fr/">\n', '');
    bites(
      checkSite(t.dir),
      'index.html',
      /has a fr copy at https:\/\/poscessys\.github\.io\/fr\/ it never declares, so the two compete for one query/
    );
  } finally {
    t.done();
  }
}
);

test('the silence is bidirectional: the French hub has to name the English one too', () => {
  const t = copyRepo();
  try {
    t.edit('fr/index.html', '  <link rel="alternate" hreflang="en" href="https://poscessys.github.io/">\n', '');
    bites(
      checkSite(t.dir),
      'fr/index.html',
      /has a en copy at https:\/\/poscessys\.github\.io\/ it never declares/
    );
  } finally {
    t.done();
  }
});

test('the declared language is the directory the page sits in', () => {
  const t = copyRepo();
  try {
    t.edit('fr/index.html', '<html lang="fr">', '<html lang="en">');
    let run = checkSite(t.dir);
    bites(run, 'fr/index.html', /lang="en" in a fr page/);

    t.write('fr/index.html', t.read('fr/index.html').replace('<html lang="en">', '<html>'));
    run = checkSite(t.dir);
    bites(run, 'fr/index.html', /no lang attribute on <html>/);
  } finally {
    t.done();
  }
});

test('a directory index is canonical with its trailing slash, in either locale', () => {
  const t = copyRepo();
  try {
    t.edit('fr/index.html', `href="${O}/fr/"`, `href="${O}/fr"`);
    bites(checkSite(t.dir), 'fr/index.html', /canonical https:\/\/poscessys\.github\.io\/fr is not https:\/\/poscessys\.github\.io\/fr\//);
  } finally {
    t.done();
  }
});

test('x-default is the default locale or it is nothing', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `hreflang="x-default" href="${O}/"`, `hreflang="x-default" href="${O}/fr/"`);
    bites(checkSite(t.dir), 'index.html', /x-default points at https:\/\/poscessys\.github\.io\/fr\/, which is not the en copy/);
  } finally {
    t.done();
  }
});

test('a locale this site does not serve cannot be announced', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `hreflang="fr" href="${O}/fr/"`, `hreflang="de" href="${O}/"`);
    bites(checkSite(t.dir), 'index.html', /hreflang de, which identity does not list as a language/);

    t.write('index.html', t.read('index.html').replace('hreflang="de"', 'hreflang="fr"'));
    t.edit('index.html', `hreflang="fr" href="${O}/"`, `hreflang="fr" href="https://elsewhere.example/fr/"`);
    bites(checkSite(t.dir), 'index.html', /hreflang fr points at https:\/\/elsewhere\.example\/fr\/, not at poscessys\.github\.io/);
  } finally {
    t.done();
  }
});

test('the cluster answers a locale once', () => {
  const t = copyRepo();
  try {
    const line = `  <link rel="alternate" hreflang="fr" href="${O}/fr/">`;
    t.edit('index.html', line, `${line}\n${line}`);
    bites(checkSite(t.dir), 'index.html', /declares hreflang fr twice, so the cluster has no single answer/);
  } finally {
    t.done();
  }
});

test('an alternate a crawler cannot read is named, not ignored', () => {
  const t = copyRepo();
  try {
    // The shape this guard exists for, found by accident: the mutation meant to
    // duplicate a line swallowed its closing bracket instead. A strict-only scan
    // sees no second declaration and reports a page that declares nothing.
    const line = `  <link rel="alternate" hreflang="fr" href="${O}/fr/">`;
    t.edit('index.html', line, `  <link rel="alternate" hreflang="fr" href="${O}/fr/"`);
    bites(checkSite(t.dir), 'index.html', /is an alternate nobody can read: a language needs hreflang/);
  } finally {
    t.done();
  }
});

test('a cluster has to land a reader who speaks neither language somewhere', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', '  <link rel="alternate" hreflang="x-default" href="https://poscessys.github.io/">\n', '');
    bites(checkSite(t.dir), 'index.html', /0 x-default among 2 language alternates, expected exactly one/);
  } finally {
    t.done();
  }
});

test('a relative alternate is a promise a crawler cannot resolve', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `hreflang="fr" href="${O}/fr/"`, 'hreflang="fr" href="/fr/"');
    bites(checkSite(t.dir), 'index.html', /hreflang fr is \/fr\/, which is not an absolute URL/);
  } finally {
    t.done();
  }
});

test('a page cannot claim a different URL is its own English copy', () => {
  const t = copyRepo();
  try {
    t.edit('index.html', `hreflang="en" href="${O}/"`, `hreflang="en" href="${O}/mobile-stock-verification.html"`);
    bites(checkSite(t.dir), 'index.html', /hreflang en is https:\/\/poscessys\.github\.io\/mobile-stock-verification\.html but this page is https:\/\/poscessys\.github\.io\//);
  } finally {
    t.done();
  }
});

test('the sitemap has to learn a locale exists', () => {
  const t = copyRepo();
  try {
    const xml = t.read('sitemap.xml');
    t.write('sitemap.xml', xml.replace(/  <url>\s*<loc>https:\/\/poscessys\.github\.io\/fr\/<\/loc>[\s\S]*?<\/url>\n/, ''));
    let run = checkSite(t.dir);
    bites(run, 'sitemap.xml', /omits fr\/index\.html, which Pages will serve/);

    t.write('sitemap.xml', xml.replace(/  <url>\s*<loc>https:\/\/poscessys\.github\.io\/<\/loc>[\s\S]*?<\/url>\n/, ''));
    run = checkSite(t.dir);
    bites(run, 'sitemap.xml', /omits index\.html, which Pages will serve/);
  } finally {
    t.done();
  }
});

test('a French page resolves its assets from /fr/, not from the root', () => {
  const t = copyRepo();
  try {
    // The root copy of the mark exists, so a checker blind to the page directory
    // reports nothing here - which is how a French hub ships with a broken logo.
    t.edit('fr/index.html', 'src="../assets/brand/poscess.svg"', 'src="assets/brand/poscess.svg"');
    let run = checkSite(t.dir);
    bites(run, 'fr/index.html', /references assets\/brand\/poscess\.svg, which is not in the tree/);

    t.write('fr/index.html', t.read('fr/index.html').replace('src="assets/brand/poscess.svg"', 'src="../assets/brand/poscess.svg"'));
    t.edit('fr/index.html', 'href="../retail-pos-go-live-checklist.html"', 'href="retail-pos-go-live-checklist.html"');
    run = checkSite(t.dir);
    bites(run, 'fr/index.html', /links retail-pos-go-live-checklist\.html, which is not in the tree/);
  } finally {
    t.done();
  }
});

test('every hub carries the mark and names the publisher, not only the English one', () => {
  const t = copyRepo();
  try {
    t.edit('scripts/site-identity.mjs', `mark: "${SITE.mark}"`, 'mark: "assets/brand/gone.svg"');
    let run = checkSite(t.dir);
    bites(run, 'index.html', /does not carry assets\/brand\/gone\.svg/);
    bites(run, 'fr/index.html', /does not carry \.\.\/assets\/brand\/gone\.svg/);

    t.write('scripts/site-identity.mjs', t.read('scripts/site-identity.mjs').replace('mark: "assets/brand/gone.svg"', `mark: "${SITE.mark}"`));
    t.edit('fr/index.html', SITE.publisher, 'Quelqu un d autre');
    run = checkSite(t.dir);
    bites(run, 'fr/index.html', /the footer does not name the publisher identity declares/);
  } finally {
    t.done();
  }
});

test('a guide with one language is not asked to pretend it has another', () => {
  const t = copyRepo();
  try {
    const run = checkSite(t.dir);
    assert.equal(run.code, 0, run.out);
    assert.ok(
      !findings(run.out).some((f) => f.startsWith('offline-vs-online-pos.html:')),
      `an untranslated guide was reported anyway:\n${run.out}`
    );
  } finally {
    t.done();
  }
});

test('the text mirror is declared by the page it mirrors', () => {
  const t = copyRepo();
  try {
    const line = '  <link rel="alternate" href="retail-pos-go-live-checklist.md" type="text/markdown">';
    assert.ok(t.read('retail-pos-go-live-checklist.html').includes(line), 'fixture: the mirror line is not where this test thinks it is');
    t.edit('retail-pos-go-live-checklist.html', line, '');
    bites(
      checkSite(t.dir),
      'retail-pos-go-live-checklist.html',
      /never declares retail-pos-go-live-checklist\.md, so the text mirror exists only for whoever guesses the URL/
    );

    t.write('retail-pos-go-live-checklist.html', t.read('retail-pos-go-live-checklist.html').replace('</title>', '</title>\n  ' + line.replace('retail-pos-go-live-checklist.md', 'retail-pos-hardware-checklist.md')));
    bites(checkSite(t.dir), 'retail-pos-go-live-checklist.html', /declares retail-pos-hardware-checklist\.md as its mirror, expected retail-pos-go-live-checklist\.md/);
  } finally {
    t.done();
  }
});
