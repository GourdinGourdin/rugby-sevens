// Contact sheet: node tools/qa/sheet.js out.jpg cols cellWidth a.jpg b.jpg ...  (labels each cell with its file name)
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(path.join(__dirname, '..', '..', '..', '..', '..', 'node_modules', 'playwright'))); }
const fs = require('fs');
const [out, cols, cw, ...files] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +cols * +cw, height: 100 }, deviceScaleFactor: 1 });
  const cells = files.map((f) => `<figure><img src="data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}"><figcaption>${path.basename(f)}</figcaption></figure>`).join('');
  await p.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},${cw}px)}figure{margin:0;position:relative}img{width:100%;display:block}
    figcaption{position:absolute;left:4px;top:4px;font:12px sans-serif;color:#fff;background:#000a;padding:1px 4px}</style>${cells}`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: out, type: 'jpeg', quality: 85, fullPage: true });
  await b.close();
})();
