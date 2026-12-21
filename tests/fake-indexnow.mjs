/*
 * fetch(), REPLACED FOR ONE TEST RUN.
 *
 * The submission script talks to a service this repository does not control, and the
 * failures worth proving are the ones that only happen there: a key file that answers
 * 404, a key that does not match, a batch the endpoint refuses. This module is loaded
 * with `node --import` so globalThis.fetch is swapped before the script starts, and it
 * records what the script actually asked for so "Nothing was submitted." can be
 * checked as a fact rather than believed as a sentence.
 *
 * Nothing here decides what the messages should say. tests/indexnow.test.js does, and
 * the script is what has to satisfy it.
 */
import { appendFileSync } from 'node:fs';
import { SITE } from '../scripts/site-identity.mjs';

const mode = process.env.POSCESS_FAKE_INDEXNOW;
const log = process.env.POSCESS_FAKE_LOG;

const res = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => body,
});

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const method = init.method ?? 'GET';
  if (log) appendFileSync(log, `${method} ${target}\n`);

  if (mode === 'unreachable') throw new TypeError('fetch failed');
  if (mode === 'endpoint-down' && method === 'POST') throw new TypeError('fetch failed');

  const isKeyFile = target.endsWith('.txt') && !target.endsWith('llms.txt');
  if (mode === 'endpoint-down') return isKeyFile ? res(200, SITE.indexNowKey) : res(202, 'Accepted');
  if (mode === 'key-404') return isKeyFile ? res(404, '404: Not Found') : res(202, 'Accepted');
  if (mode === 'key-mismatch') return isKeyFile ? res(200, 'a-key-nobody-declared') : res(202, 'Accepted');
  if (mode === 'key-server-error') return isKeyFile ? res(503, 'Service Unavailable') : res(202, 'Accepted');
  if (mode === 'rejected') {
    return isKeyFile
      ? res(200, SITE.indexNowKey)
      : res(400, '{"type":"https://www.indexnow.org/errors#InvalidKeyRange","title":"Invalid key","status":400,"detail":"The key is not valid for the submitted host."}');
  }
  if (mode === 'empty-rejection') return isKeyFile ? res(200, SITE.indexNowKey) : res(403, '');
  if (mode === 'accepted') return isKeyFile ? res(200, SITE.indexNowKey) : res(202, 'Accepted');
  throw new Error(`tests/fake-indexnow.mjs was asked to run with no mode set (${mode})`);
};
