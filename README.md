# Poscess — the Pages hub

This repository is the public GitHub Pages site for [Poscess](https://poscessys.github.io/):
one link hub (`index.html`) and the operator guides that live beside it. It
publishes no application code; the applications are proprietary software and
their source repositories are private. Downloads are published on the
[latest release page](https://github.com/poscessys/POS-releases/releases/latest).

**Status: Version 1.0.1 of this fork, committed and checked, not yet served.**
`package.json` carries the version, and the check refuses to let the two files
disagree. Nothing at `poscessys.github.io` answers until Pages is enabled for this
repository, which is a click in its settings and not something a commit can do:
every canonical, the sitemap, `robots.txt` and the IndexNow key file already
point at that host, so a push publishes exactly what is committed here the
moment Pages is on. Until then `scripts/submit-indexnow.mjs` reports the key
file's 404 as the reason it submitted nothing, which is the truth rather than a
failure to retry.

## What is here

| path | what it is |
| --- | --- |
| `index.html` | the hub: what Poscess does, where the source is, which guide answers which question |
| `fr/index.html` | the same hub in French; a locale is a directory, and only pages that exist are announced |
| `*-checklist.html`, `*-troubleshooting.html` | the pages, each also mirrored as a `.md` twin for terminals and LLM readers |
| `llms.txt` | the index those mirrors are listed in |
| `sitemap.xml`, `robots.txt` | what search engines are told exists, on which host |
| `<key>.txt` | the IndexNow key file, published so the submission can be verified |
| `LICENSE` | the proprietary Poscess licence text |
| `scripts/` | the identity file, the coherence check, the IndexNow submission, the hook arming |
| `tests/` | the guards that prove `scripts/check-site.mjs` still bites |
| `.github/workflows/indexnow.yml` | the one workflow: it resubmits the sitemap when a page changes |

There is no build step. GitHub Pages serves these files as they are, which is
why a push is the publish step and why the local checks run before it.

## Who this site says it is

`scripts/site-identity.mjs` is the one place that states the brand words, the
publisher, the origin every page declares, the repositories the guides link back
to, and the IndexNow key. The pages spell those words out because static HTML
has no variables; `scripts/check-site.mjs` compares every spelling on every page
against that one file and fails, naming the page, when they disagree.

The canonical origin is therefore **the host that actually serves these pages**
while `customDomainLive` is `false` — today `poscessys.github.io`. The product
domain `www.poscess.com` is declared in the identity file and not yet bought.
A `rel=canonical`, a sitemap `<loc>` or an IndexNow submission aimed at a domain
that answers NXDOMAIN tells every crawler the copy worth indexing lives
somewhere unreachable, so the site does not do that until the domain is
verified in the Pages settings. Flipping that one boolean moves the canonicals,
the sitemap, `robots.txt`, `llms.txt` and the submission together.

## Telling search engines the site changed

The one workflow here runs `scripts/submit-indexnow.mjs` on a push that touches a
page, the sitemap, the key file, the submission script or the workflow itself.
It reads the host, the key
and the key-file name from the identity file rather than carrying its own copy,
and it refuses before it asks anything of the network when a precondition is
false: a sitemap entry on another host, an empty sitemap, a key file that is
absent or holds a different value than identity declares. Each refusal names the
file and both values, and says that nothing was submitted — a red check on a
runner is not a diagnosis, and none of those failures are fixed by a retry. A
rotated key changes the name the workflow watches, and the coherence check fails
until that entry and the identity file agree, so the trigger cannot go stale
quietly. Run
`node scripts/submit-indexnow.mjs --dry-run` to see the exact payload and every
local check with no request sent.

## Two languages, no empty pages

`SITE.languages` lists `en` and `fr`, and a locale is a directory: English pages
are at the root, French ones under `fr/`. Translating a guide is therefore one
file at a time, and the check enforces the two ways that goes wrong. An
`hreflang` to a page nobody has written is named as a ghost, because a crawler
sent to one missing alternate stops trusting the rest of the cluster. A page
whose translation exists but is never named is also named, because then the two
copies compete for the same query and the wrong reader wins. `x-default` is the
page a visitor who speaks neither language should land on, exactly one per
cluster.

Adding a language here does not create its pages: a locale with no directory
declares nothing, so the site never ships a stub that reads like a translation.

## Working on it

```sh
npm install            # arms the local git hooks, there is nothing to download
npm test               # the guard suite
npm run check          # the coherence check, then the suite
npm run check:attribution
```

A new page takes five things, and the check fails until all five are done: write
it with exactly one `rel=canonical` pointing at its own URL on this host and a
`lang` that matches the directory it sits in, add a JSON-LD block naming Poscess
as author and publisher, declare its `.md` twin with
`<link rel="alternate" href="…" type="text/markdown">`, list it in
`sitemap.xml`, and link it from `index.html` and `llms.txt`. `npm run check`
then regenerates nothing and complains about anything that drifted.

## Licence

Poscess is proprietary software. All rights reserved.

Use of the software is granted only under the End User Licence Agreement in
[EULA.md](EULA.md), accepted at installation or first launch. Third-party
components remain governed by their own licences listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

`LICENSE` carries the Poscess proprietary licence text. The prose and layout in
this repository are proprietary Poscess material: no part of this hub is offered
for copying, modification or redistribution without written permission. There is
no third-party notices file, and that is a claim rather than an oversight: every
page fetches nothing it does not own, which the coherence check enforces, and the
mark and the screenshots are the author's own. If a font, icon set or library is
ever bundled, its notice goes in `THIRD-PARTY-NOTICES.md`.

Screenshots under `assets/` show demonstration data made for this project, never
a real shop's records.

The project is maintained by CHENDJOU NINDJOU franck.A, Cameroun. Licence and
support questions go to franckylab@gmail.com.
