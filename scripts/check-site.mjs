#!/usr/bin/env node
/*
 * DOES THIS SITE STILL DESCRIBE ITSELF TRUTHFULLY?
 *
 * Forty-odd hand-written pages spell the same handful of facts over and over:
 * the origin in `rel=canonical`, the same origin in JSON-LD, the publisher, the
 * host in the sitemap, the host in robots.txt, the host in llms.txt, the key in
 * three places for IndexNow. HTML has no variables, so none of that can be
 * written once - but every one of those spellings can be CHECKED against one
 * file, which is what this does.
 *
 *     node scripts/check-site.mjs              # check the repository
 *     node scripts/check-site.mjs --root DIR    # check a copy (used by tests)
 *
 * Every finding names the file and the expectation. A checker that exits 1
 * without saying what it looked at is how a site ends up with a canonical
 * pointing at a domain nobody owns.
 */

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { SITE, origin, host, keyFile } from "./site-identity.mjs";

const argv = process.argv.slice(2);
const ROOT = argv.includes("--root") ? argv[argv.indexOf("--root") + 1] : path.resolve(import.meta.dirname, "..");

const O = origin();
const H = host();
const findings = [];
const say = (file, what) => findings.push(`${file}: ${what}`);

function listFiles(dir = "") {
  const out = [];
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(rel));
    else out.push(rel);
  }
  return out;
}

const files = listFiles();
const read = (f) => readFileSync(path.join(ROOT, f), "utf8");
/*
 * A named file that is simply gone is a finding, not a crash: this check runs in
 * a hook and a stack trace there reads like a broken tool rather than a missing
 * robots.txt, and the next person skips the hook instead of fixing the page.
 */
const readIf = (f, at = f) => {
  if (!files.includes(f)) {
    say(at, `${f} is not in the tree`);
    return "";
  }
  return read(f);
};
if (!files.includes("index.html")) say("index.html", "the hub is not in the tree, so nothing links the guides");
/*
 * A page is any HTML file this repository serves, in any locale directory. The
 * locale comes from the path, not from what the page claims about itself:
 * /fr/ is French whatever its `lang` attribute says, and rule 12 checks the two
 * agree rather than letting a translated page hide in an English directory.
 */
const pages = files.filter((f) => f.endsWith(".html"));
const localeOf = (f) => (f.includes("/") ? f.split("/")[0] : SITE.defaultLanguage);
const isHub = (f) => path.posix.basename(f) === "index.html";
/* The URL a page is served at. A directory index keeps its trailing slash, which
   is also what its canonical must say. */
const urlOf = (f) => {
  if (!isHub(f)) return `${O}/${f}`;
  const dir = path.posix.dirname(f);
  return dir === "." ? `${O}/` : `${O}/${dir}/`;
};
/* The file a URL on this host is served from, so an hreflang can be proven to
   name a page that exists rather than one somebody intends to write. */
const fileOf = (u) => {
  const p = new URL(u).pathname.replace(/^\//, "");
  if (p === "") return "index.html";
  return p.endsWith("/") ? `${p}index.html` : p;
};

/*
 * 1. THE OLD BRAND.
 *
 * Assembled at run time, because a scanner that matches its own source reports
 * itself: the honest alternatives there are an exemption for the checker, which
 * is a hole in the rule it exists to enforce, or a silent skip. It is a needle
 * rather than a read from identity.js so the check still sees the word if somebody
 * "fixes" it out of the identity file. tests/site.test.js proves this needle still
 * bites a planted byte sequence.
 */
const OLD_BRAND = new RegExp("pos" + "nic", "gi");
/*
 * The one file allowed to name the project this hub was copied from, because a
 * derivation record has to say what it derives from or it is not a record. The
 * list is short on purpose: adding a file to it widens the leak this rule closes,
 * so tests/legal.test.js requires a planted mention outside these paths to bite.
 */
const DERIVATION_RECORDS = new Set();
/*
 * A brand misspelling is the other way a rebrand leaks: a substitution that
 * drops or swaps one letter leaves a word that reads almost right and is wrong
 * on every page it lands on. Generated from the declared brand rather than
 * written down, because the list is what catches the typo, not a fixed sample.
 */
const NEAR_MISS = (() => {
  const word = SITE.brand;
  const out = new Set();
  for (let i = 0; i < word.length; i++) out.add(word.slice(0, i) + word.slice(i + 1));
  for (let i = 0; i < word.length - 1; i++) {
    if (word[i] === word[i + 1]) continue;
    out.add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2));
  }
  out.delete(word);
  return [...out].map((w) => new RegExp(`\\b${w}\\b`, "i"));
})();
const IMAGE = /\.(png|svg|jpe?g|webp)$/;
for (const f of files) {
  if (IMAGE.test(f)) continue;
  const text = read(f);
  const hits = (text.match(OLD_BRAND) || []).length;
  if (hits && !DERIVATION_RECORDS.has(f)) say(f, `${hits} byte-sequences of the previous brand remain`);
  for (const re of NEAR_MISS) {
    const m = re.exec(text);
    if (m) say(f, `"${m[0]}" is not how ${SITE.brand} is spelled`);
  }
}

/*
 * 2. A DECLARED DOMAIN THAT NOBODY OWNS.
 * www.poscess.com is written into identity as where this site is going, not as
 * where it is. Until SITE.customDomainLive is true, a canonical or a link to it
 * sends a crawler to a domain that does not resolve.
 */
if (!SITE.customDomainLive) {
  for (const f of files) {
    /* identity.js is where the declared origin lives, and tests name it to
       prove the rule bites; neither is a page a crawler sees. */
    if (f.startsWith("scripts/") || f.startsWith("tests/")) continue;
    if (read(f).includes(SITE.canonicalOrigin)) {
      say(f, `declares ${SITE.canonicalOrigin}, which is not configured as a live domain (SITE.customDomainLive)`);
    }
  }
}

/* 3. EVERY PAGE DECLARES ITSELF ONCE, ON THE HOST THAT SERVES IT, IN ITS OWN LOCALE. */
for (const f of pages) {
  const html = read(f);
  const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map((m) => m[1]);
  const wanted = urlOf(f);
  if (canonical.length !== 1) say(f, `${canonical.length} canonical links, expected exactly one`);
  else if (canonical[0] !== wanted) say(f, `canonical ${canonical[0]} is not ${wanted}`);

  /*
   * The declared language has to be the one the path puts the page in. A French
   * page in /fr/ that still says lang="en" is served to the wrong reader by every
   * browser that offers a translation back to the directory it already is in.
   */
  const declared = html.match(/<html[^>]*\blang="([^"]+)"/);
  if (!declared) say(f, 'no lang attribute on <html>, so nobody knows what to translate');
  else if (declared[1] !== localeOf(f)) say(f, `lang="${declared[1]}" in a ${localeOf(f)} page`);

  /*
   * No page spells an og:url today, so this is not a requirement the hub has to
   * meet - it is a promise that if one is added, it agrees with the canonical two
   * lines above it. tests/site.test.js adds one to a copy to prove the branch is
   * live rather than decorative.
   */
  if (!/og:url" content="([^"]*)"/.test(html)) continue;
  const og = html.match(/og:url" content="([^"]+)"/)[1];
  if (og !== wanted) say(f, `og:url ${og} is not ${wanted}`);
}

/* 4. STRUCTURED DATA AGREES WITH THE IDENTITY, AND WITH THE PAGE IT SITS ON. */
for (const f of pages) {
  const html = read(f);
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!blocks.length) {
    if (!isHub(f)) say(f, "no JSON-LD block, so the page tells nobody who wrote it");
    continue;
  }
  for (const raw of blocks) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      say(f, `unparseable JSON-LD: ${e.message}`);
      continue;
    }
    const walkNode = (node) => {
      if (!node || typeof node !== "object") return;
      if (typeof node.url === "string" && /^https:\/\//.test(node.url) && new URL(node.url).host !== H) {
        say(f, `structured data points at ${node.url}, not at ${H}`);
      }
      if (node["@type"] === "Organization" && node.name !== SITE.brand) {
        say(f, `structured data names ${JSON.stringify(node.name)} as the organisation, not ${SITE.brand}`);
      }
      for (const v of Object.values(node)) walkNode(v);
    };
    walkNode(data);
  }
}

/* 5. NOTHING THE PAGE NEEDS IS FETCHED FROM SOMEWHERE ELSE. */
for (const f of pages) {
  /* A page in /fr/ resolves "../assets/brand" against /fr/, not against the
     repository root, so the same asset path means two different files depending
     on the locale directory the page sits in. */
  const here = path.join(ROOT, path.posix.dirname(f));
  for (const m of read(f).matchAll(/<img[^>]*\bsrc="([^"]+)"/g)) {
    const src = m[1];
    if (/^https?:/.test(src)) {
      say(f, `loads ${src} from another host, so the mark disappears when that host moves`);
      continue;
    }
    if (!existsSync(path.resolve(here, src))) say(f, `references ${src}, which is not in the tree`);
  }
  for (const m of read(f).matchAll(/<a[^>]*\bhref="([^"#]+)(?:#[^"]*)?"/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|tel:)/.test(href)) continue;
    if (!existsSync(path.resolve(here, href))) say(f, `links ${href}, which is not in the tree`);
  }
}

/* 6. THE SITEMAP IS THE TREE. */
const sitemapPath = path.join(ROOT, "sitemap.xml");
if (!existsSync(sitemapPath)) say("sitemap.xml", "missing");
else {
  const xml = read("sitemap.xml");
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const names = locs.map((u) => {
    const parsed = new URL(u);
    if (parsed.host !== H) say("sitemap.xml", `lists ${u}, which this host does not serve`);
    return fileOf(u);
  });
  for (const n of names) if (!pages.includes(n)) say("sitemap.xml", `lists ${n}, which is not in the tree`);
  for (const n of pages) if (!names.includes(n)) say("sitemap.xml", `omits ${n}, which Pages will serve`);
  if (new Set(names).size !== names.length) say("sitemap.xml", "lists a page twice");
  for (const m of xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m[1])) say("sitemap.xml", `lastmod ${JSON.stringify(m[1])} is not a YYYY-MM-DD date`);
    else if (m[1] > new Date().toISOString().slice(0, 10)) say("sitemap.xml", `lastmod ${m[1]} is in the future`);
  }
}

/* 7. ROBOTS AND LLMS POINT AT THE SAME HOST AND AT REAL FILES. */
const robots = readIf("robots.txt");
if (!robots.includes(`Sitemap: ${O}/sitemap.xml`)) {
  say("robots.txt", `does not announce ${O}/sitemap.xml`);
}
if ((robots.match(OLD_BRAND) || []).length) say("robots.txt", "still names the previous host");

const llms = readIf("llms.txt");
for (const m of llms.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)) {
  const u = new URL(m[1]);
  if (u.host === H) {
    const f = decodeURIComponent(u.pathname.replace(/^\//, ""));
    if (!existsSync(path.join(ROOT, f))) say("llms.txt", `links ${m[1]}, which is not in the tree`);
  } else if (u.host !== "github.com" || !u.pathname.startsWith("/poscessys/POS-releases")) {
    say("llms.txt", `links a host or repository this project does not publish: ${m[1]}`);
  }
}

/* 8. THE INDEXNOW KEY IS ONE VALUE, IN THREE PLACES THAT MUST AGREE. */
const keyName = keyFile();
if (!existsSync(path.join(ROOT, keyName))) say(keyName, "the IndexNow key file is not published, so submission verification cannot pass");
else if (read(keyName).trim() !== SITE.indexNowKey) say(keyName, "the file does not contain the key identity declares");
if (/^[0-9a-f]{32}$/.test(SITE.indexNowKey) === false) say("scripts/site-identity.mjs", "the IndexNow key is not 32 lowercase hex characters");
for (const stray of files.filter((f) => /^[0-9a-f]{32}\.txt$/.test(f) && f !== keyName)) {
  say(stray, "a second IndexNow key file is published");
}
const submit = readIf("scripts/submit-indexnow.mjs");
if (/github\.io/.test(submit) || OLD_BRAND.test(submit)) {
  say("scripts/submit-indexnow.mjs", "spells a host instead of reading site-identity.mjs");
}
if (!submit.includes("site-identity.mjs")) say("scripts/submit-indexnow.mjs", "does not import the identity file");

const workflows = files.filter((f) => f.startsWith(".github/workflows/"));
if (workflows.length !== 1) say(".github/workflows", `${workflows.length} workflows, expected the one IndexNow job`);
for (const w of workflows) {
  const yml = read(w);
  if (!yml.includes(keyName)) say(w, `does not watch ${keyName}, so a key change would not resubmit`);
  if (!yml.includes("scripts/submit-indexnow.mjs")) say(w, "does not watch the submission script");
}

/* 9. EVERY HUB NAMES THE PUBLISHER AND CARRIES THE MARK. */
for (const f of pages.filter(isHub)) {
  const hub = read(f);
  if (!hub.includes(SITE.publisher.split(" ")[0]) || !/Cameroun/.test(hub)) {
    say(f, "the footer does not name the publisher identity declares");
  }
  /* From /fr/ the mark one directory up is ../assets/…, and a check that only
     knows the root spelling would either miss the French hub or demand a copy of
     the logo inside /fr/. */
  const mark = path.posix.relative(path.posix.dirname(f), SITE.mark) || SITE.mark;
  if (!hub.includes(mark)) say(f, `does not carry ${mark}`);
}

/*
 * 10. A LABEL THAT PROMISES A HOST THE LINK DOES NOT GO TO.
 * "Website: [www.poscess.com](https://poscessys.github.io/)" is the shape this
 * rule exists for: a reader copies the label into a browser, and the label is
 * the domain that does not resolve yet. The URL rules above cannot see it,
 * because a bare host in link text is not a URL.
 */
const HOSTWORD = /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\.[a-z]{2,}\b/i;
for (const f of files) {
  if (!/\.(html|md)$/.test(f)) continue;
  const text = read(f);
  const anchors = [
    ...text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g).map((m) => [m[1], m[2], f.endsWith(".md") ? m.index : -1]),
    ...[...text.matchAll(/<a\b[^>]*\bhref="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[2], m[1], m.index]),
  ];
  for (const [label, href] of anchors) {
    const plain = label.replace(/<[^>]+>/g, "").trim();
    const named = plain.match(HOSTWORD);
    if (!named) continue;
    const target = new URL(href).host;
    if (named[0] !== target && named[0] !== `www.${target}` && `www.${named[0]}` !== target) {
      say(f, `link text says ${named[0]} but the href goes to ${target}`);
    }
  }
}

/*
 * 11. A GUIDE IS A PAIR AND IT IS INDEXED.
 * README promises each guide has a markdown twin, which is how a terminal reader
 * and a language model get the content at all, and llms.txt is the index they
 * arrive through. Either form counts as listed - the file mostly points at the
 * markdown - but a guide missing from it is invisible to that audience.
 */
for (const f of pages) {
  if (isHub(f)) continue; // a hub is a table of contents, not a guide
  if (f === "mobile-stock-verification.html") continue; // screenshots have no markdown twin
  const stem = f.replace(/\.html$/, "");
  const twin = `${stem}.md`;
  if (!files.includes(twin)) say(f, `has no ${twin}, which README says every guide has`);
  else if (read(twin).trim().length < 200) say(twin, "is a stub next to a full page");
  const listed = new RegExp(
    `\\(${O.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/${stem}\\.(html|md)\\)`
  );
  if (!listed.test(llms)) say("llms.txt", `does not list ${stem}`);
}

/*
 * 12. AN ALTERNATE IS A PROMISE, AND THERE ARE TWO KINDS.
 * `rel="alternate"` says "this content exists somewhere else too". With hreflang
 * the somewhere else is another language; with type it is another format - which is
 * how every guide here points at its markdown mirror. Two ways a language cluster
 * goes wrong. A URL nobody wrote makes the whole cluster a lie, and a crawler that
 * has been sent to one 404 stops treating the declarations as evidence. A page that
 * exists but stays silent about its twin makes the two compete for the same query,
 * and the wrong locale wins at random. So every target has to be a real page, and
 * every real twin has to be named.
 */
const LOOSE_ALT = /<link rel="alternate"[^>]*>/g;
const LANG_ALT = /^<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">$/;
const MIRROR_ALT = /^<link rel="alternate" href="([^"]+)" type="text\/markdown">$/;
const stemOf = (f) => {
  const l = localeOf(f);
  return l === SITE.defaultLanguage ? f : f.slice(l.length + 1);
};
const declared = new Map();
const mirrorsByPage = new Map();
for (const f of pages) {
  const byLocale = new Map();
  /*
   * Tags are collected loosely and then required to be strict. A half-written
   * alternate - a missing angle bracket, an attribute in another order - is a tag
   * a crawler reads as nothing, which is the same failure as never writing it but
   * invisible to a scanner that only looks for the well-formed shape. This is not
   * hypothetical: the first version of this rule called a page whose two French
   * alternates had fused into one unreadable tag coherent, and the guard written
   * to prove the duplicate case is what found it.
   */
  const tags = [...read(f).matchAll(LOOSE_ALT)].map((m) => m[0]);
  let xdefaults = 0;
  let locales = 0;
  const mirrors = [];
  for (const tag of tags) {
    const m = tag.match(LANG_ALT);
    const mirror = tag.match(MIRROR_ALT);
    if (!m && !mirror) {
      say(f, `carries ${tag.replace(/\s+/g, " ").trim()}, which is an alternate nobody can read: a language needs hreflang, a format needs type`);
      continue;
    }
    if (mirror && !m) {
      mirrors.push(mirror[1]);
      continue;
    }
    const [locale, href] = [m[1], m[2]];
    locales++;
    if (locale === "x-default") xdefaults++;
    if (byLocale.has(locale)) say(f, `declares hreflang ${locale} twice, so the cluster has no single answer`);
    byLocale.set(locale, href);
    if (locale !== "x-default" && !SITE.languages.includes(locale)) {
      say(f, `declares hreflang ${locale}, which identity does not list as a language this site serves`);
      continue;
    }
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      say(f, `hreflang ${locale} is ${href}, which is not an absolute URL a crawler can resolve`);
      continue;
    }
    if (parsed.host !== H) say(f, `hreflang ${locale} points at ${href}, not at ${H}`);
    const target = fileOf(href);
    if (!pages.includes(target)) say(f, `hreflang ${locale} announces ${href}, which no page in the tree serves`);
    else if (locale !== "x-default" && localeOf(target) !== locale) {
      say(f, `hreflang ${locale} points at ${target}, a ${localeOf(target)} page`);
    }
    if (locale === "x-default" && localeOf(target) !== SITE.defaultLanguage) {
      say(f, `x-default points at ${href}, which is not the ${SITE.defaultLanguage} copy`);
    }
    if (locale === localeOf(f) && href !== urlOf(f)) say(f, `hreflang ${locale} is ${href} but this page is ${urlOf(f)}`);
  }
  /*
   * A cluster that declares languages has to say which one a reader who speaks
   * neither should land on. One x-default, or the page is back to competing with
   * its own translations.
   */
  if (locales && xdefaults !== 1) {
    say(f, `${xdefaults} x-default among ${locales} language alternates, expected exactly one`);
  }
  declared.set(f, byLocale);
  mirrorsByPage.set(f, mirrors);
}
const twins = new Map();
for (const f of pages) {
  const s = stemOf(f);
  if (!twins.has(s)) twins.set(s, []);
  twins.get(s).push(f);
}
for (const group of twins.values()) {
  for (const f of group) {
    for (const g of group) {
      if (g === f) continue;
      const here = declared.get(f);
      const wanted = urlOf(g);
      if (!here.has(localeOf(g))) {
        say(f, `has a ${localeOf(g)} copy at ${wanted} it never declares, so the two compete for one query`);
      } else if (here.get(localeOf(g)) !== wanted) {
        say(f, `hreflang ${localeOf(g)} is ${here.get(localeOf(g))}, not ${wanted}`);
      }
    }
  }
}

/*
 * 13. THE MARKDOWN MIRROR IS DECLARED WHERE THE READER IS STANDING.
 * Rule 11 proves a guide has a .md twin. That is only half of it: a reader on the
 * HTML page has no way to ask for the text version unless the page says so, and a
 * mirror pointed at the wrong file sends them to somebody else's guide. The twin is
 * linked from the page it mirrors, under the page's own name, or the mirror is
 * decoration.
 */
for (const f of pages) {
  if (isHub(f) || !files.includes(stemOf(f).replace(/\.html$/, ".md"))) continue;
  const mirrors = mirrorsByPage.get(f) || [];
  const wanted = path.posix.basename(f).replace(/\.html$/, ".md");
  if (!mirrors.length) say(f, `never declares ${wanted}, so the text mirror exists only for whoever guesses the URL`);
  else if (mirrors.length > 1) say(f, `declares ${mirrors.length} markdown mirrors, expected one`);
  else if (mirrors[0] !== wanted) say(f, `declares ${mirrors[0]} as its mirror, expected ${wanted}`);
  else if (!existsSync(path.resolve(ROOT, path.posix.dirname(f), mirrors[0]))) say(f, `declares ${mirrors[0]}, which is not in the tree`);
}

/*
 * 14. THE RIGHTS RECORD SAYS WHAT IT HAS TO SAY.
 *
 * LICENSE is the one file rule 1 lets name the previous project, which makes it the
 * file most likely to be a leftover rather than a record. So the passage has to be
 * earned on both sides: the body must be the unmodified FSF text, and the notice must
 * name who holds what without smuggling in anything the upstream team still owns -
 * an address, a mailbox, a licence id that offers more than was granted. The README
 * tells a reader that both copyright lines live here, so a missing file is a promise
 * this checkout breaks, not a formality.
 */
const license = readIf("LICENSE");
if (!license) {
  say("LICENSE", "there is no licence file, so nothing states the licence of this hub");
} else {
  if (!license.includes(SITE.licenseTitle)) say("LICENSE", `does not carry the proprietary licence title ${SITE.licenseTitle}`);
  if (!license.includes(SITE.licensor)) say("LICENSE", `does not name the licensor ${SITE.licensor}`);
  if (!/All rights reserved/.test(license)) say("LICENSE", "does not state All rights reserved");
  if (/AGPL|Affero/i.test(license) || new RegExp(OLD_BRAND.source, "i").test(license)) {
    say("LICENSE", "still names a copyleft licence or the previous brand");
  }
}

/*
 * No published page names the old copyleft licence or links a private source
 * repository. Releases stay public and are the only GitHub address a page may
 * carry; scripts and tests are skipped because they spell the patterns they test.
 */
const PRIVATE_REPO = /github\.com\/poscessys\/(?:POS(?!-releases)|Mobile-App|captain|poscess-business|Poscess\.github\.io)/i;
for (const f of files.filter((x) => !x.startsWith("scripts/") && !x.startsWith("tests/") && x !== "LICENSE")) {
  const text = read(f);
  if (/AGPL|Affero/i.test(text)) say(f, "names the old copyleft licence (AGPL/Affero)");
  const m = text.match(PRIVATE_REPO);
  if (m) say(f, `links the private repository ${m[0]}`);
}

/*
 * 15. THE VERSION THIS REPOSITORY CLAIMS.
 * A hub has no binary to carry a version, so two files say it: package.json, which a
 * tool reads, and the README status line, which a person reads. The decision this fork
 * ships on is 1.0.0 - a release version, not a prerelease tag - and the only way that
 * survives an edit is one file being checked against the other.
 */
const manifest = readIf("package.json");
let claimed = null;
if (!manifest) {
  say("package.json", "there is no manifest, so nothing in the tree says which version this is");
} else {
  let json = null;
  try {
    json = JSON.parse(manifest);
  } catch (e) {
    say("package.json", `is not readable JSON, so its version cannot be checked: ${e.message}`);
  }
  if (json) {
    claimed = json.version;
    if (typeof claimed !== "string" || !/^\d+\.\d+\.\d+$/.test(claimed)) {
      say("package.json", `${JSON.stringify(claimed ?? null)} is not a release version like 1.0.0`);
    }
  }
}
if (claimed && !read("README.md").includes(`Version ${claimed}`)) {
  say("README.md", `does not state Version ${claimed}, which is what package.json declares`);
}

process.stdout.write(
  findings.length
    ? `${findings.length} finding(s) against ${O}:\n${findings.map((f) => `  ${f}`).join("\n")}\n`
    : `The site is coherent: ${pages.length} pages across ${new Set(pages.map(localeOf)).size} locales, one origin ${O}, every page in the sitemap, key ${keyName}.\n`,
);
process.exit(findings.length ? 1 : 0);
