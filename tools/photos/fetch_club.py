"""Official jersey head shots for the cards, from club / league / union squad pages (2026-27 season).

The owner chose these official sources knowingly (copyrighted photo shoots, accepted risk). Wikimedia
(tools/photos/fetch_photos.py) stays the fallback, mainly for the retired icons.

    pip install requests pillow numpy opencv-python-headless
    node tools/photos/export_cards.js > tools/photos/cards.json
    python3 tools/photos/fetch_club.py            # scrape every source, (re)build the club photos
    python3 tools/photos/fetch_club.py --js       # only rebuild src/data/photos.js from what is on disk

Sources (scraped politely: real browser UA, ~1 s between requests, pages cached in tools/photos/cache/):
  - top14.lnr.fr club "effectif-staff" pages: LNR's official head shots (club jersey, transparent background)
    for every Top 14 player, so this also covers internationals who play in France.
  - national unions: see UNIONS below (each one is a small parser; a blocked site is logged and skipped).
Writes assets/players/<card id>.webp (400x533, alpha), tools/photos/club_credits.json ({id: {name, source, url}}),
tools/photos/missing.json (cards with no photo from any source) and src/data/photos.js (club photos take precedence
over Wikimedia ones in credits.json).
"""
import json, os, re, sys, time, io, html, unicodedata, difflib
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'players')
CACHE = os.path.join(HERE, 'cache')
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
S = requests.Session(); S.headers['User-Agent'] = UA; S.headers['Accept-Language'] = 'fr-FR,fr;q=0.9,en;q=0.8'

LNR_CLUBS = ['bayonne', 'bordeaux-begles', 'castres', 'clermont', 'la-rochelle', 'lyon', 'montpellier', 'paris', 'pau',
             'perpignan', 'racing-92', 'toulon', 'toulouse', 'vannes']

def norm(s):
    s = unicodedata.normalize('NFKD', html.unescape(s)).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z ]+', ' ', s.replace('-', ' ')).split()

def key(s): return ' '.join(norm(s))

def fetch(url, binary=False):
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, re.sub(r'[^A-Za-z0-9]+', '_', url)[-150:] + ('.bin' if binary else '.html'))
    if os.path.exists(f):
        return open(f, 'rb').read() if binary else open(f, encoding='utf-8').read()
    time.sleep(1.0)
    r = S.get(url, timeout=40)
    if r.status_code != 200: raise RuntimeError(f'{r.status_code} {url}')
    open(f, 'wb').write(r.content)
    return r.content if binary else r.content.decode('utf-8', 'replace')

# ---------- sources: each returns [(display name, image url, page url)] ----------
def src_lnr():
    out = []
    for c in LNR_CLUBS:
        url = f'https://top14.lnr.fr/club/{c}/effectif-staff'
        try: page = fetch(url)
        except Exception as e: print('!! lnr', c, e); continue
        for m in re.finditer(r'<img\s+alt="([^"]+)"\s+src="(https://cdn\.lnr\.fr/joueur/[^"]+/photo/photoFull[^"]*)"', page):
            out.append((html.unescape(m.group(1)), m.group(2), url))
    return out

def src_generic(url, pattern):
    """union squad pages: regex with named groups name + img (relative URLs resolved)"""
    try: page = fetch(url)
    except Exception as e: print('!!', url, e); return []
    out = []
    for m in re.finditer(pattern, page, re.S):
        img = html.unescape(m.group('img'))
        img = 'https:' + img if img.startswith('//') else img
        out.append((requests.utils.unquote(re.sub(r'<[^>]+>', ' ', m.group('name'))).strip(), requests.compat.urljoin(url, img), url))
    return out

UNIONS = json.load(open(os.path.join(HERE, 'unions.json'))) if os.path.exists(os.path.join(HERE, 'unions.json')) else []

def gather():
    srcs = [('lnr', src_lnr())]
    for u in UNIONS:
        srcs.append((u['source'], src_generic(u['url'], u['pattern'])))
    for n, lst in srcs: print(f'source {n}: {len(lst)} head shots')
    return srcs

def match(card, index):
    k = key(card['name'])
    if k in index: return index[k]
    toks = k.split()
    st = sorted(toks)  # "matera pablo" (slug, surname first) vs "pablo matera"
    for n, v in index.items():
        if sorted(n.split()) == st: return v
    # "Antoine DUPONT" vs "A. Dupont" / extra middle names: same surname + same first initial
    cands = [(n, v) for n, v in index.items() if n.split() and n.split()[-1] == toks[-1] and n[0] == k[0]]
    if len(cands) == 1: return cands[0][1]
    best = difflib.get_close_matches(k, list(index), n=1, cutoff=0.88)
    # fuzzy only when the surnames are near-identical too (avoids Mafileo -> Maile)
    if best and difflib.SequenceMatcher(None, best[0].split()[-1], toks[-1]).ratio() >= 0.85: return index[best[0]]
    return None

# ---------- crop: same framing as fetch_photos.py (face centre 38 % down, ~2.6 face widths wide) ----------
def crop(raw, out_path):
    import numpy as np, cv2
    from PIL import Image
    im = Image.open(io.BytesIO(raw)).convert('RGBA'); W, H = im.size
    a = np.array(im)[:, :, 3]
    flat = Image.new('RGBA', im.size, (128, 128, 128, 255)); flat.alpha_composite(im)
    g = cv2.cvtColor(np.array(flat.convert('RGB')), cv2.COLOR_RGB2GRAY)
    cc = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    faces = [f for f in cc.detectMultiScale(g, 1.1, 5, minSize=(max(30, W // 14),) * 2) if f[1] < H * 0.55]
    if len(faces):
        x, y, w, h = min(faces, key=lambda r: r[1]); cx, cy, fw = x + w / 2, y + h / 2, w  # top-most hit: jersey patterns fake faces lower down
    else:  # head top from the alpha matte (or the frame top), assume a centred subject
        rows = np.where((a > 128).any(1))[0]; top = rows[0] if len(rows) and a.min() < 128 else H * 0.08
        cx, fw = W / 2, W * 0.24; cy = top + fw * 0.75
    cw = min(fw * 2.6, W); ch = cw * 4 / 3
    if ch > H: ch = H; cw = ch * 3 / 4
    x0 = min(max(0, cx - cw / 2), W - cw); y0 = min(max(0, cy - 0.38 * ch), H - ch)
    out = im.crop((int(x0), int(y0), int(x0 + cw), int(y0 + ch))).resize((400, 533), Image.LANCZOS)
    out.save(out_path, 'WEBP', quality=86, method=6)
    return bool(len(faces))

def write_js():
    club = json.load(open(os.path.join(HERE, 'club_credits.json'))) if os.path.exists(os.path.join(HERE, 'club_credits.json')) else {}
    wiki = json.load(open(os.path.join(HERE, 'credits.json'))) if os.path.exists(os.path.join(HERE, 'credits.json')) else {}
    ids = sorted(k for k in set(club) | set(wiki) if os.path.exists(os.path.join(OUT_DIR, k + '.webp')))
    js = '// generated by tools/photos/fetch_club.py (official club/league/union head shots, Wikimedia Commons fallback; see CREDITS-PHOTOS.md)\n'
    js += '(function(r){r.Rugby=r.Rugby||{};r.Rugby.PHOTOS=Object.assign(r.Rugby.PHOTOS||{},' + json.dumps({k: f'assets/players/{k}.webp' for k in ids}, separators=(',', ':')) + ');})(globalThis);\n'
    open(os.path.join(ROOT, 'src', 'data', 'photos.js'), 'w').write(js)
    cards = json.load(open(os.path.join(HERE, 'cards.json')))
    miss = [c['id'] for c in cards if c['id'] not in ids]
    json.dump(miss, open(os.path.join(HERE, 'missing.json'), 'w'), separators=(',', ':'))
    nc = sum(1 for k in ids if k in club); print(f'photos: {len(ids)}/{len(cards)} ({nc} official, {len(ids) - nc} Wikimedia), {len(miss)} missing')

def main():
    if '--js' in sys.argv: return write_js()
    cards = json.load(open(os.path.join(HERE, 'cards.json')))
    cp = os.path.join(HERE, 'club_credits.json')
    old = json.load(open(cp)) if os.path.exists(cp) else {}
    credits = {}  # rebuilt every run (pages and images are cached), so a dropped match leaves no stale photo
    index = {}
    for src, lst in gather():
        for name, img, page in lst:
            index.setdefault(key(name), (name, img, page, src))
    os.makedirs(OUT_DIR, exist_ok=True)
    per = {}
    for c in cards:
        if c.get('era'): continue  # retired icons: Wikimedia
        hit = match(c, index); t = per.setdefault(c['team'], [0, 0]); t[1] += 1
        if not hit: continue
        name, img, page, src = hit
        try:
            raw = fetch(img, binary=True)
            face = crop(raw, os.path.join(OUT_DIR, c['id'] + '.webp'))
            if not face:  # LNR serves a grey silhouette placeholder when the club has no shot yet
                os.remove(os.path.join(OUT_DIR, c['id'] + '.webp')); print('-- no face (placeholder?)', c['id']); continue
            credits[c['id']] = dict(name=c['name'], matched=name, source=src, url=img, page=page, face=face)
            t[0] += 1
        except Exception as e:
            print('!!', c['id'], e)
    for k in set(old) - set(credits):
        f = os.path.join(OUT_DIR, k + '.webp')
        if os.path.exists(f): os.remove(f)
    json.dump(credits, open(cp, 'w'), ensure_ascii=False, separators=(',', ':'))
    for team, (a, b) in per.items(): print(f'  {team}: {a}/{b}')
    write_js()

if __name__ == '__main__':
    main()
