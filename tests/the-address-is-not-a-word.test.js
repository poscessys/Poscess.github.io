/*
 * THE ADDRESS IS NOT A WORD.
 *
 * The rename pass moved every word a shopkeeper reads on this hub. It could not
 * move this one, because an address is never read aloud:
 * `https://github.com/<account>/POS` is what the install guide tells a person to
 * clone, what the receipt-QR walkthrough links for releases, and where the
 * licence offers its source.
 *
 * This fork first wrote those addresses with the brand name in the account slot
 * — the brand word sitting in the account slot — which is a plausible thing
 * to do and a 404 for the reader.
 * The repositories live under an organisation handle spelled differently on
 * purpose, because the handle is an account and Poscess is a product. Measured
 * 2026-12-14: `github.com/Poscess` answers 404 and `github.com/poscessys` is the
 * organisation that exists. A guard is the only way to keep the two apart across
 * a tree of static pages: prose review stops at the first sentence that reads
 * correctly, and every one of these sentences reads correctly.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SITE } from '../scripts/site-identity.mjs';

/* The repositories of the Poscess organisation. Private source repositories no
   longer appear in any page; the guard still watches for an address that would
   point a reader at one of them under a wrong account. Escaped so a repository
   spelled with a dot stays one alternative. */
const REPOS = ['POS', 'captain', 'Mobile-App', 'poscess-business', 'Poscess\\.github\\.io'].join('|');
const OWNER_AS_BRAND = new RegExp(`\\b${SITE.brand}/(?=[A-Za-z][A-Za-z0-9._-]{1,})`, 'g');
const FOREIGN = new RegExp(`(?:github\\.com|pkg:github)/([A-Za-z0-9._-]+)/(${REPOS})\\b`, 'g');

/* The account these repositories live in, read from the one address the hub
   declares for a human answer. Any other account is a claim this hub cannot
   honour. */
const ACCOUNT = new URL(SITE.contact).pathname.replace(/^\//, "");
const refuses = (a) => a !== ACCOUNT;

const tracked = () =>
  execFileSync('git', ['ls-files', '-z'], { encoding: 'buffer' })
    .toString()
    .split('\0')
    .filter(Boolean);

/*
 * The fixtures are assembled rather than written out: this file is tracked, and a
 * literal address of the forbidden kind would make the sweep report its own test
 * data as a defect.
 */
const WRONG = 'Pos' + 'cess';
const STRANGER = 'Some' + 'body';

test('the hub points a reader at an account that is an account, not the brand', () => {
  assert.equal(ACCOUNT, ACCOUNT.toLowerCase(), `the owner "${ACCOUNT}" is a product name where a handle belongs`);
  assert.match(ACCOUNT, /^[a-z0-9][a-z0-9-]{1,38}$/, `"${ACCOUNT}" is not a GitHub login`);
  assert.notEqual(ACCOUNT, SITE.brand.toLowerCase(), 'the account and the brand word are the same string, which is how one gets written into the other\'s place');

  for (const key of ['releases']) {
    assert.ok(
      String(SITE[key]).startsWith(`${SITE.contact}/`),
      `${key} points outside the account this hub declares: ${SITE[key]}`,
    );
  }
});

test('every GitHub address on this hub names the account site-identity declares', () => {
  const brandAsOwner = [];
  const foreign = [];
  for (const rel of tracked()) {
    let text;
    try {
      text = readFileSync(path.join(process.cwd(), rel), 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\0')) continue;
    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(OWNER_AS_BRAND)) brandAsOwner.push(`${rel}:${i + 1}`);
      for (const m of line.matchAll(FOREIGN)) {
        if (!refuses(m[1])) continue;
        foreign.push(`${rel}:${i + 1} ${m[1]}/${m[2]}`);
      }
    });
  }
  assert.deepEqual(brandAsOwner, [], `these addresses tell a shop to fetch from an account named after the product:\n  ${brandAsOwner.join('\n  ')}`);
  assert.deepEqual(foreign, [], `these addresses name our repositories under an account this hub does not control:\n  ${foreign.join('\n  ')}`);

  /* Each branch has to bite, including on the shapes that only look like owners. */
  assert.ok(new RegExp(OWNER_AS_BRAND.source).test(`https://github.com/${WRONG}/POS/releases`), 'the owner-as-brand pattern no longer sees a clone address');
  assert.ok(!new RegExp(OWNER_AS_BRAND.source).test(`Mozilla/5.0 ${WRONG}/1.4.0 Chrome/144.0.0.0`), 'a version token inside a User-Agent string is being counted as an owner');
  assert.ok(new RegExp(FOREIGN.source).test(`git clone https://github.com/${STRANGER}/POS.git`), 'the foreign-account pattern no longer sees a clone address');
  assert.ok(refuses('Po' + 'sn' + 'ic'), 'another account would be accepted as owning these repositories');
  assert.ok(!refuses(ACCOUNT), 'the declared account would be reported as a stranger');
  assert.ok(refuses(STRANGER), 'any account at all would be accepted as owning these repositories');
});
