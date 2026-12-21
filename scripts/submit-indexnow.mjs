import { readFile } from 'node:fs/promises';
import { SITE, host as siteHost, origin as siteOrigin, keyFile } from './site-identity.mjs';

/*
 * SUBMITTING IS EASY TO GET WRONG QUIETLY.
 *
 * An IndexNow submission fails in ways that all look like a red check on a runner:
 * the key file is not public yet, the key on disk disagrees with the key in
 * identity, one sitemap entry belongs to another host, the endpoint refused the
 * batch. None of those are fixed by retrying, so each one gets a message that says
 * what was found, where, and that nothing was submitted.
 *
 * The host and the key are read from scripts/site-identity.mjs rather than written
 * here, because they are also the file name published at the site root and the path
 * the workflow watches. Three spellings that must agree is three chances to be
 * wrong, and scripts/check-site.mjs compares all three on every commit.
 *
 * Run it with --dry-run to see the payload and every local check without touching
 * the network, which is what the workflow does first.
 */

const fail = (what) => {
  process.stderr.write(`submit-indexnow: ${what}\n`);
  process.exit(1);
};

const host = siteHost();
const key = SITE.indexNowKey;
const endpoint = 'https://api.indexnow.org/indexnow';
const keyLocation = `${siteOrigin()}/${keyFile()}`;

async function read(name, why) {
  try {
    return await readFile(new URL(`../${name}`, import.meta.url), 'utf8');
  } catch {
    return fail(why ?? `${name} is not next to this script, so there is nothing to submit`);
  }
}

const sitemap = await read('sitemap.xml');
const llms = await read('llms.txt');

function urlOf(value, from) {
  try {
    return new URL(value);
  } catch {
    return fail(`${from} lists ${JSON.stringify(value)}, which is not a URL this script can check`);
  }
}

const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
for (const value of sitemapUrls) {
  const url = urlOf(value, 'sitemap.xml');
  if (url.protocol !== 'https:' || url.hostname !== host) {
    fail(`sitemap.xml lists ${value}, which is not a page on ${host}. IndexNow would credit the submission to the wrong site.`);
  }
}

/*
 * llms.txt also links the upstream repositories, and those are not this host's to
 * submit. A malformed entry is not a foreign host: it is a broken file.
 */
const markdownUrls = [...llms.matchAll(/\]\((https:\/\/[^)]+)\)/g)]
  .map((m) => m[1])
  .filter((value) => urlOf(value, 'llms.txt').hostname === host);

const urls = [...new Set([...sitemapUrls, `https://${host}/llms.txt`, ...markdownUrls])];
/*
 * Checked against the sitemap specifically, not the final list: llms.txt alone would
 * keep an empty sitemap looking like a submission that worked, which is the opposite
 * of what the workflow is for.
 */
if (sitemapUrls.length === 0) {
  fail('sitemap.xml contains no <loc> entries, so there is no page set to announce');
}
if (urls.length === 0) {
  fail(`neither sitemap.xml nor llms.txt produced a URL on ${host}`);
}

/*
 * Checked before any request goes out: the endpoint verifies the key by fetching
 * keyLocation, so a key file that is absent or holds a different value guarantees a
 * rejection, and saying so locally is faster and clearer than HTTP 400.
 */
const publishedFile = await read(
  keyFile(),
  `${keyFile()} is not in the tree, so the key this submission carries cannot be verified by the endpoint`
);
if (publishedFile.trim() !== key) {
  fail(`${keyFile()} holds ${JSON.stringify(publishedFile.trim())} but identity declares ${key}; IndexNow would answer InvalidKey`);
}

const payload = { host, key, keyLocation, urlList: urls };

if (process.argv.includes('--dry-run')) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exit(0);
}

let keyResponse;
try {
  keyResponse = await fetch(keyLocation);
} catch (error) {
  fail(`could not fetch ${keyLocation} to verify the key (${error.message}). Nothing was submitted.`);
}

if (!keyResponse.ok) {
  const why =
    keyResponse.status === 404
      ? 'Pages has not published it yet, or the deployment that adds it is still running'
      : `fetch what ${host} serves at that path`;
  fail(`the key file answered HTTP ${keyResponse.status} at ${keyLocation}; ${why}. Nothing was submitted.`);
}

const publishedKey = (await keyResponse.text()).trim();
if (publishedKey !== key) {
  fail(
    `${keyLocation} publishes ${JSON.stringify(publishedKey)} while this checkout declares ${key}. ` +
      'The key file in the tree and the file on the live host have to be the same value. Nothing was submitted.'
  );
}

let submission;
try {
  submission = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
} catch (error) {
  fail(`${endpoint} could not be reached (${error.message}). ${urls.length} URLs were not submitted.`);
}

if (submission.status !== 200 && submission.status !== 202) {
  /*
   * The body is the only part that says why: IndexNow answers with a problem object
   * naming InvalidKey, VerificationFailed or TooManyUrls, and a status code alone
   * sends the next person to read the specification instead of the failure.
   */
  const body = (await submission.text()).replace(/\s+/g, ' ').trim().slice(0, 400);
  fail(
    `IndexNow answered HTTP ${submission.status} for ${urls.length} URLs on ${host}: ` +
      `${body || '(no body in the response)'}. keyLocation ${keyLocation}.`
  );
}

process.stdout.write(`IndexNow accepted ${urls.length} URLs with HTTP ${submission.status}.\n`);
