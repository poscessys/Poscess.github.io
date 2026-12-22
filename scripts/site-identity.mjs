/*
 * WHO THIS SITE IS, IN ONE FILE.
 *
 * The brand words, the origin every page declares, the repository releases are
 * published from, the publisher's name, the licence this work is offered under
 * and the IndexNow key all start here. The pages spell them out because static
 * HTML has no other way to say it, and scripts/check-site.mjs compares every one
 * of those spellings against this file, so a second spelling cannot drift:
 * `npm test` fails and names the page.
 *
 * WHY THE ORIGIN IS A CHOICE AND NOT A CONSTANT.
 *
 * www.poscess.com is written down as the production origin and is not bought
 * yet. A `rel=canonical`, an `og:url` or a sitemap `<loc>` pointing at a domain
 * that does not resolve tells a search engine that the real copy of the page
 * lives somewhere that answers NXDOMAIN, and the page stops ranking anywhere.
 * So `origin()` is the host actually serving these files - poscessys.github.io
 * - until `customDomainLive` is set to true, which is the day the domain is
 * bought and Pages is configured with it. One boolean moves the canonicals, the
 * sitemap, robots.txt, llms.txt and the IndexNow submission together.
 */

export const SITE = {
  brand: "Poscess",
  product: "Poscess POS",
  mobile: "Poscess Mobile",
  tagline: "the offline-first point of sale",
  // The human who owns this project; there is no company behind it.
  publisher: "CHENDJOU NINDJOU franck.A",
  publisherCountry: "Cameroun",
  publisherLine: "Poscess — CHENDJOU NINDJOU franck.A, Cameroun.",
  // Where a reader goes for a human answer, since there is no support desk yet.
  // The handle in these addresses is an account, not the brand: the organisation is
  // `poscessys` and Poscess is what it sells. The brand word in that slot is a
  // plausible spelling and a 404, so tests/the-address-is-not-a-word.test.js
  // tells the two apart across the tree.
  contact: "https://github.com/poscessys",

  // Flipped when www.poscess.com is bought and served by Pages.
  customDomainLive: false,
  canonicalOrigin: "https://www.poscess.com",
  servedOrigin: "https://poscessys.github.io",
  servedHost: "poscessys.github.io",

  // The only repository this hub links to: the public release channel. Source
  // repositories are private and are never named by a page.
  releases: "https://github.com/poscessys/POS-releases/releases/latest",

  // Rights. The licence is the proprietary Poscess licence; the licence file has
  // to carry the title and the licensor recorded here.
  licenseName: "Proprietary",
  licenseTitle: "PROPRIETARY SOFTWARE LICENCE",
  licensor: "Poscess — CHENDJOU NINDJOU Franck A.",

  mark: "assets/brand/poscess.svg",

  // The locales this site serves and the one a reader lands on. A locale is a
  // directory: English pages sit at the root, French ones under /fr/. Adding a
  // language here does not create its pages — rule 12 of the check only demands
  // that whatever a page declares is a page that exists, so translating a guide
  // stays a decision made one file at a time, not a mass of empty stubs.
  languages: ["en", "fr"],
  defaultLanguage: "en",

  // Minted for this repository; the file at the root and the workflow's paths
  // filter both have to carry this exact value. Public by design - IndexNow
  // verifies it by fetching it - so it is an identity token, not a secret.
  indexNowKey: "d3f0b4c8a1527e94b6c2d80af41e79c3",
};

/* The origin this site may truthfully declare today. */
export const origin = () => (SITE.customDomainLive ? SITE.canonicalOrigin : SITE.servedOrigin);
export const host = () => new URL(origin()).host;
export const keyFile = () => `${SITE.indexNowKey}.txt`;
