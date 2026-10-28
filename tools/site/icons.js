// Renders the PWA / touch icons from the brand mark: node tools/site/icons.js
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, '..', '..', 'assets', 'icons');
const { ball } = require('../../src/brand.js');
const svg = (pad, round, detail) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%"><defs><radialGradient id="g" cx=".3" cy=".2" r="1"><stop offset="0" stop-color="#1a2440"/><stop offset="1" stop-color="#080c18"/></radialGradient></defs>
<rect width="100" height="100" rx="${round}" fill="url(#g)"/><g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 100})">${ball('b', { detail })}</g></svg>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [name, size, pad, round] of [['icon-192.png', 192, 10, 22], ['icon-512.png', 512, 10, 22], ['maskable-512.png', 512, 20, 0], ['apple-touch-icon.png', 180, 12, 0], ['favicon-64.png', 64, 6, 20]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg(pad - 4, round, size > 64)}</body></html>`);
    await p.screenshot({ path: path.join(OUT, name), omitBackground: true });
  }
  await b.close();
})();
