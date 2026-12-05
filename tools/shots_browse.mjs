// SPDX-License-Identifier: GPL-3.0-only
// Headless Chromium/Playwright screenshot of shots-out/index.html (contact sheet).
// Usage: bun tools/shots_browse.mjs --dir shots-out [--url http://127.0.0.1:PORT/]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i < 0 || i + 1 >= process.argv.length) return fallback;
  return process.argv[i + 1];
}

const dir = resolve(arg('--dir', 'shots-out'));
const url = arg('--url');
const outName = arg('--out', 'sheet.png');
const noCards = process.argv.includes('--no-cards');
if (!url) {
  console.error('shots_browse: pass --url http://127.0.0.1:PORT/ (a local server for the sheet)');
  process.exit(2);
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-gpu', '--no-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1680, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('img.frame', { timeout: 15000 });
  mkdirSync(dir, { recursive: true });
  const sheet = resolve(dir, outName);
  await page.screenshot({ path: sheet, fullPage: true, type: 'png' });
  console.log(`sheet ${sheet}`);
  if (!noCards) {
    const cards = page.locator('section.shot');
    const n = await cards.count();
    for (let i = 0; i < n; i++) {
      const id = await cards.nth(i).getAttribute('data-id');
      if (!id) continue;
      const path = resolve(dir, `sheet-${id}.png`);
      await cards.nth(i).screenshot({ path, type: 'png' });
      console.log(`sheet ${path}`);
    }
  }
} finally {
  await browser.close();
}
