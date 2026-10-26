// Renders the PWA / touch icons from the brand mark: node tools/site/icons.js
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, '..', '..', 'assets', 'icons');
const BALL = 'M3 50C18 20 82 20 97 50C82 80 18 80 3 50Z';
const svg = (pad, round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%"><defs><radialGradient id="g" cx=".3" cy=".2" r="1"><stop offset="0" stop-color="#1b2232"/><stop offset="1" stop-color="#05070c"/></radialGradient><clipPath id="c"><path transform="rotate(-36 50 50)" d="${BALL}"/></clipPath></defs>
<rect width="100" height="100" rx="${round}" fill="url(#g)"/><g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 100})"><path transform="rotate(-36 50 50)" d="${BALL}" fill="#C8FF2E"/><g clip-path="url(#c)" fill="#0A0D14"><path d="M14 25H84L77 38H32Z"/><path d="M67 38H81L50 96H35Z"/></g></g></svg>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [name, size, pad, round] of [['icon-192.png', 192, 10, 22], ['icon-512.png', 512, 10, 22], ['maskable-512.png', 512, 20, 0], ['apple-touch-icon.png', 180, 12, 0], ['favicon-64.png', 64, 6, 20]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg(pad, round)}</body></html>`);
    await p.screenshot({ path: path.join(OUT, name), omitBackground: true });
  }
  await b.close();
})();
