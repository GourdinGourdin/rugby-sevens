"""Builds site/legal.html (legal notice, privacy, credits) from site/legal.json and CREDITS-PHOTOS.md.

    python3 tools/site/build_legal.py

Fill in the publisher and host details in site/legal.json before launch: French law (LCEN art. 6) requires the
publisher's identity and contact and the host's name, address and phone on any public site.
"""
import html, json, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
cfg = json.load(open(os.path.join(ROOT, 'site', 'legal.json')))
e = html.escape
TODO = '<span class="todo">to complete before launch</span>'
def v(x): return e(x) if x else TODO

rows = []
for line in open(os.path.join(ROOT, 'CREDITS-PHOTOS.md')):
    if not line.startswith('|') or line.startswith('|---') or line.startswith('| Card'): continue
    cells = [c.strip() for c in line.strip().strip('|').split('|')]
    if len(cells) < 5: continue
    _, player, author, lic, src = cells[:5]
    def md(s):
        m = re.match(r'\[(.*?)\]\((.*?)\)', s)
        return f'<a href="{e(m.group(2))}" rel="noopener" target="_blank">{e(m.group(1))}</a>' if m else e(s)
    rows.append(f'<tr><td>{e(player)}</td><td>{e(author)}</td><td>{md(lic)}</td><td>{md(src)}</td></tr>')

p, h = cfg['publisher'], cfg['host']
page = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SEVENS — Legal notice and privacy</title>
<meta name="description" content="Legal notice, privacy and credits for SEVENS, an independent rugby sevens game.">
<meta name="theme-color" content="#0A0E1A">
<meta name="robots" content="noindex">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Unbounded:wght@700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="site.css">
</head>
<body>
<header class="nav">
  <a class="lockup" href="index.html" aria-label="SEVENS home"><span class="word">SEVENS</span></a>
  <nav class="links" aria-label="Sections"><a href="#notice">Legal notice</a><a href="#privacy">Privacy</a><a href="#credits">Credits</a></nav>
  <a class="cta small" href="../index.html">Play free</a>
</header>
<main class="legal">
  <h1>Legal notice &amp; privacy</h1>
  <p class="lead">SEVENS is an independent fan-made game. It is not affiliated with, endorsed by or sponsored by the LNR, the Top 14,
  World Rugby, any national union, any club or any player. Club and national team names, player names and colours are used
  only to describe real teams; all ratings and statistics in the game are our own estimates.</p>

  <section id="notice">
    <h2>Mentions légales (legal notice)</h2>
    <dl>
      <dt>Publisher (éditeur)</dt><dd>{v(p.get('name'))}</dd>
      <dt>Address</dt><dd>{v(p.get('address'))}</dd>
      <dt>Contact</dt><dd>{v(p.get('email'))}</dd>
      <dt>Publication director</dt><dd>{v(p.get('director'))}</dd>
      <dt>Host (hébergeur)</dt><dd>{v(h.get('name'))}</dd>
      <dt>Host address</dt><dd>{v(h.get('address'))}</dd>
      <dt>Host phone</dt><dd>{v(h.get('phone'))}</dd>
    </dl>
  </section>

  <section id="privacy">
    <h2>Privacy</h2>
    <ul>
      <li>No account, no sign-up, no personal data collected.</li>
      <li>Your club, cards, credits and settings are saved only in your browser's local storage, on your device.
        Clearing the site's data in your browser resets them. Nothing is sent to us.</li>
      <li>No advertising, no tracking cookies{', and no analytics' if not cfg.get('analytics') else ''}.{(' Anonymous, cookie-free audience statistics are measured with ' + e(cfg['analytics']) + '.') if cfg.get('analytics') else ''}</li>
      <li>Fonts are served by Google Fonts, which receives your IP address when the page loads, like any web request.</li>
      <li>To ask a question or request removal of an image: {v(p.get('email'))}.</li>
    </ul>
  </section>

  <section id="credits">
    <h2>Credits</h2>
    <ul>
      <li>Athlete bodies and faces: <a href="https://github.com/makehumancommunity/makehuman" target="_blank" rel="noopener">MakeHuman</a> (CC0).</li>
      <li>Motion capture: <a href="https://quaternius.com" target="_blank" rel="noopener">Quaternius</a> Universal Animation Library (CC0).</li>
      <li>3D engine: three.js (MIT). Fonts: Unbounded, Inter, Bebas Neue (SIL Open Font License).</li>
    </ul>
    <h3>Player photos</h3>
    <p>From <a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a> under free licences.
    Each was cropped, resized and its background removed; modified versions keep the original licence.</p>
    <div class="table"><table>
      <thead><tr><th>Player</th><th>Author</th><th>Licence</th><th>Source</th></tr></thead>
      <tbody>{''.join(rows)}</tbody>
    </table></div>
  </section>
</main>
<footer class="foot"><p class="small">© 2026 SEVENS · <a href="index.html">Home</a></p></footer>
</body>
</html>
'''
open(os.path.join(ROOT, 'site', 'legal.html'), 'w').write(page)
print('site/legal.html:', len(rows), 'photo credits')
