import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

test('built practice app completes a claim and preserves corrected evidence through mint', async () => {
  const dist = new URL('../dist/', import.meta.url);
  const html = readFileSync(new URL('index.html', dist), 'utf8');
  const [, entry] = html.match(/<script[^>]+src="\/(assets\/[^"]+)"/) ?? [];
  assert.ok(entry, 'Run npm run build before testing the practice app.');

  const { window } = new JSDOM(html, { url: 'http://localhost/?mode=demo' });
  const globals = { window, document: window.document, location: window.location, MutationObserver: window.MutationObserver };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  try {
    await import(new URL(entry, dist).href);
    const body = window.document.body;
    async function waitFor(predicate) {
      const until = Date.now() + 2000;
      while (!predicate() && Date.now() < until) await setTimeout(10);
      assert.ok(predicate(), 'The expected practice screen did not render.');
    }
    const button = (label) => [...body.querySelectorAll('button')].find((item) => item.textContent.startsWith(label));
    async function click(label) {
      await waitFor(() => button(label));
      button(label).click();
    }
    async function submit() {
      await click('Register device');
      await click('Confirm collection');
      await click('Submit recycling evidence');
      await click('Open independent review');
    }
    await waitFor(() => body.textContent.includes('Practice workspace'));
    await submit();
    await click('Accept after review window');
    await click('Mint passport to wallet');
    await waitFor(() => body.textContent.includes('In owner wallet'));

    await click('Reset demo');
    await submit();
    await click('Raise a concern instead');
    await click('Mark claim invalid');
    await click('Submit corrected evidence');
    await click('Open independent review');
    await click('Accept after review window');
    await click('Mint passport to wallet');
    await waitFor(() => body.textContent.includes('In owner wallet'));
    assert.equal(body.querySelector('.claim-facts div:nth-child(2) dd').textContent, 'v2');
    assert.equal(body.querySelector('.wallet-address').textContent, 'Practice owner A');
  } finally {
    window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  }
});
