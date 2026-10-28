"""Real player photos for the cards, from Wikimedia Commons (free licences only), cut out like GUT's portraits.

Run it on a machine that can reach wikidata.org, commons.wikimedia.org and upload.wikimedia.org:

    pip install requests pillow numpy opencv-python rembg onnxruntime
    node tools/photos/export_cards.js > tools/photos/cards.json
    WIKI_UA="RugbySevens/1.0 (your@email)" python3 tools/photos/fetch_photos.py            # all cards
    python3 tools/photos/fetch_photos.py antoine-dupont romain-ntamack                    # just these

It writes assets/players/<card id>.webp (400x533, background removed), src/data/photos.js (Rugby.PHOTOS)
and CREDITS-PHOTOS.md (author + licence of every photo; CC BY / CC BY-SA require that attribution).
Cards without a usable photo keep the rendered 3D portrait. tools/photos/overrides.json can pin a Commons
file for a card ({"card-id": "File name.jpg"}), pin one with a pre-crop in fractions of the image
({"card-id": {"file": "File name.jpg", "crop": [x0, y0, x1, y1]}}, e.g. to cut a bystander out) or skip one ({"card-id": null}).
Wikimedia asks for a descriptive User-Agent with a contact: set WIKI_UA.
"""
import json, os, re, sys, time, html, io
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'players')
CACHE = os.path.join(HERE, 'cache')
UA = os.environ.get('WIKI_UA', 'RugbySevens-photos/1.0 (set WIKI_UA to a contact address)')
S = requests.Session(); S.headers['User-Agent'] = UA
_CP = os.path.join(HERE, 'club_credits.json')
CLUB = json.load(open(_CP)) if os.path.exists(_CP) else {}
FREE = re.compile(r'^(CC0|Public domain|PD|CC[- ]BY(-SA)?[- ]\d)', re.I)

def get(url, params=None, as_json=True, tries=6):
    for i in range(tries):
        try:
            r = S.get(url, params=params, timeout=60)
            if r.status_code == 200:
                return r.json() if as_json else r.content
            time.sleep((20 if r.status_code in (429, 403) else 5) * (i + 1))
        except requests.RequestException:
            time.sleep(5 * (i + 1))
    raise RuntimeError('failed ' + url)

def strip(s): return html.unescape(re.sub(r'<[^>]+>', '', s or '')).strip()

def wikidata_candidates(name):
    """entities whose description says rugby, best first"""
    out = []
    for lang in ('en', 'fr'):
        r = get('https://www.wikidata.org/w/api.php', {'action': 'wbsearchentities', 'search': name, 'language': lang, 'uselang': lang, 'type': 'item', 'limit': 10, 'format': 'json'})
        for e in r.get('search', []):
            d = (e.get('description') or '').lower()
            if 'rugby' in d and 'league' not in d and e['id'] not in [x['id'] for x in out]:
                out.append({'id': e['id'], 'desc': e.get('description', '')})
        if out: break
        time.sleep(0.5)
    return out

def entity_images(qid):
    r = get('https://www.wikidata.org/w/api.php', {'action': 'wbgetentities', 'ids': qid, 'props': 'claims', 'format': 'json'})
    claims = r['entities'][qid].get('claims', {})
    return [c['mainsnak']['datavalue']['value'] for c in claims.get('P18', []) if 'datavalue' in c['mainsnak']]

def commons_info(fname):
    r = get('https://commons.wikimedia.org/w/api.php', {'action': 'query', 'titles': 'File:' + fname, 'prop': 'imageinfo',
                                                         'iiprop': 'url|extmetadata|size', 'iiurlwidth': 900, 'format': 'json'})
    for p in r['query']['pages'].values():
        if 'imageinfo' not in p: return None
        ii = p['imageinfo'][0]; md = ii.get('extmetadata', {})
        g = lambda k: md.get(k, {}).get('value', '')
        return dict(file=fname, thumb=ii.get('thumburl') or ii['url'], page=ii['descriptionurl'], w=ii['width'], h=ii['height'],
                    author=strip(g('Artist'))[:160] or 'Unknown', license=strip(g('LicenseShortName')), licenseUrl=g('LicenseUrl'))
    return None

def cutout(raw, out_path, pre=None):
    import numpy as np, cv2
    from PIL import Image
    from rembg import remove, new_session
    global _SESS
    if '_SESS' not in globals(): _SESS = new_session('u2net_human_seg')
    im = Image.open(io.BytesIO(raw)).convert('RGB'); W, H = im.size
    if pre:  # manual pre-crop from overrides.json
        im = im.crop((int(pre[0] * W), int(pre[1] * H), int(pre[2] * W), int(pre[3] * H))); W, H = im.size
    g = cv2.cvtColor(np.array(im), cv2.COLOR_RGB2GRAY)
    cc = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    faces = cc.detectMultiScale(g, 1.1, 5, minSize=(max(30, W // 14),) * 2)
    if len(faces):
        x, y, w, h = max(faces, key=lambda r: r[2] * r[3]); cx, cy, fw = x + w / 2, y + h / 2, w
    else:
        cx, cy, fw = W / 2, H * 0.3, W * 0.3
    # 3:4 crop, about 2.6 face widths wide, face centre 38 % from the top (same framing as GUT)
    cw = min(fw * 2.6, W); ch = cw * 4 / 3
    if ch > H: ch = H; cw = ch * 3 / 4
    x0 = min(max(0, cx - cw / 2), W - cw); y0 = min(max(0, cy - 0.38 * ch), H - ch)
    crop = im.crop((int(x0), int(y0), int(x0 + cw), int(y0 + ch))).resize((400, 533), Image.LANCZOS)
    cut = remove(crop, session=_SESS)
    arr = np.array(cut); m = (arr[:, :, 3] > 128).astype(np.uint8)  # strict mask, so faint halos don't join a bystander to the player
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    if n >= 2:  # keep the largest blob (the player)
        k = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA]); keep = cv2.GaussianBlur(cv2.dilate((lab == k).astype(np.uint8) * 255, np.ones((7, 7), np.uint8)), (5, 5), 0) / 255.0
        arr[:, :, 3] = (arr[:, :, 3] * keep).astype(np.uint8)
    frac = (arr[:, :, 3] > 128).mean()
    Image.fromarray(arr).save(out_path, 'WEBP', quality=86, method=6)
    return dict(face=bool(len(faces)), coverage=round(float(frac), 2))

def main():
    cards = json.load(open(os.path.join(HERE, 'cards.json')))
    only = set(sys.argv[1:])
    overrides = json.load(open(os.path.join(HERE, 'overrides.json'))) if os.path.exists(os.path.join(HERE, 'overrides.json')) else {}
    os.makedirs(OUT_DIR, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
    credits_path = os.path.join(HERE, 'credits.json')
    credits = json.load(open(credits_path)) if os.path.exists(credits_path) else {}
    for c in cards:
        cid = c['id']
        if only and cid not in only: continue
        if cid in credits and not only and os.path.exists(os.path.join(OUT_DIR, cid + '.webp')): continue
        if cid in overrides and overrides[cid] is None: continue
        if cid in CLUB: continue  # an official head shot (fetch_club.py) wins
        try:
            ov = overrides.get(cid); ov = {'file': ov} if isinstance(ov, str) else (ov or {})
            files = [ov['file']] if ov.get('file') else []
            if not files:
                for cand in wikidata_candidates(c['name'])[:3]:
                    files = entity_images(cand['id'])
                    if files: break
                    time.sleep(0.5)
            info = None
            for f in files:
                i = commons_info(f)
                if i and FREE.match(i['license'] or ''): info = i; break
            if not info:
                print(f'-- {cid}: no free photo'); continue
            raw_path = os.path.join(CACHE, cid + '.jpg')
            raw = open(raw_path, 'rb').read() if os.path.exists(raw_path) else get(info['thumb'], as_json=False)
            open(raw_path, 'wb').write(raw)
            rep = cutout(raw, os.path.join(OUT_DIR, cid + '.webp'), ov.get('crop'))
            if rep['coverage'] < 0.12:
                print(f'-- {cid}: cut-out too small, skipped'); os.remove(os.path.join(OUT_DIR, cid + '.webp')); continue
            credits[cid] = dict(name=c['name'], **info, **rep)
            json.dump(credits, open(credits_path, 'w'), ensure_ascii=False, separators=(',', ':'))
            print(f'ok {cid}: {info["license"]} · {info["author"][:40]}')
            time.sleep(1.0)
        except Exception as e:
            print(f'!! {cid}: {e}')
    # photos.js + credits page
    ids = sorted(k for k in credits if os.path.exists(os.path.join(OUT_DIR, k + '.webp')))
    js = '// generated by tools/photos/fetch_photos.py (Wikimedia Commons, free licences; see CREDITS-PHOTOS.md)\n'
    js += '(function(r){r.Rugby=r.Rugby||{};r.Rugby.PHOTOS=Object.assign(r.Rugby.PHOTOS||{},' + json.dumps({k: f'assets/players/{k}.webp' for k in ids}) + ');})(globalThis);\n'
    sys.path.insert(0, HERE); import fetch_club; fetch_club.write_js()  # photos.js = official + Wikimedia
    ids = [k for k in ids if k not in CLUB]
    md = ['# Photo credits', '', 'Player photos come from [Wikimedia Commons](https://commons.wikimedia.org/) under free licences. Each was cropped,',
          'resized to 400 px and its background removed; the modified versions keep the original licence (CC BY-SA stays CC BY-SA).', '',
          '| Card | Player | Author | Licence | Source |', '|---|---|---|---|---|']
    for k in ids:
        i = credits[k]
        lic = f'[{i["license"]}]({i["licenseUrl"]})' if i.get('licenseUrl') else i['license']
        md.append(f'| {k} | {i["name"]} | {i["author"].replace("|", "/")} | {lic} | [file]({i["page"]}) |')
    open(os.path.join(ROOT, 'CREDITS-PHOTOS.md'), 'w').write('\n'.join(md) + '\n')
    print(f'{len(ids)} photos, wrote src/data/photos.js and CREDITS-PHOTOS.md')

if __name__ == '__main__':
    main()
