"""Per-player 3D looks read off the card photos -> src/data/looks.js (Rugby.LOOKS[card id]).

    python3 tools/photos/looks.py            # needs pillow, numpy, opencv-python-headless (<4.11)
    python3 tools/photos/looks.py --dump     # also print the measurements

Heuristics on assets/players/<id>.webp (400x533, face centred ~38 % down, ~154 px wide):
  skin  = median Lab of two cheek patches, lightness mapped onto Rugby.Athlete SKINS (0 light .. 8 dark)
  hair  = band above the forehead: no hair-coloured pixels -> bald, thin -> buzz, hair beside the ears -> medium,
          tall dark mass on a dark skin -> afro; colour snapped to the HAIRS palette
  beard = chin/jaw patch darker than the cheeks -> full / stubble / clean
tools/photos/looks_overrides.json ({id: {field: value}}) wins over the measurement (fix the odd misread there).
"""
import json, os, sys
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SKINS = ['#e9bf9f', '#deb08e', '#cf9e7a', '#bd8763', '#a5704e', '#8a5a3c', '#6f472e', '#573620', '#432817']
HAIRS = ['#1b1410', '#2a1c14', '#3d2a1c', '#5a3c24', '#7a5634', '#a57a48', '#c9a06a', '#d8b886', '#8a3c1c', '#5b5550']
# photo cheek lightness (L* 0..100) -> SKINS index thresholds; studio light lifts every face, calibrated by eye on the squads
SKIN_L = [68, 63, 58, 53, 47, 41, 35, 29]
import re
JP = re.compile(r'^(?:(?:[kgsztdnhbpmyrwfj]|sh|ch|ts|ky|gy|ny|ry|hy|by|py|my)?[aeiou]|n)+$')  # romanised Japanese name
CC = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')

def lab(rgb):
    if np.size(rgb) == 0: return np.zeros((0, 3))
    return cv2.cvtColor(np.uint8(rgb).reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(float) * [100 / 255, 1, 1] - [0, 128, 128]

def hexrgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)

def measure(path):
    im = np.array(Image.open(path).convert('RGBA')); H, W = im.shape[:2]
    rgb, a = im[:, :, :3].astype(float), im[:, :, 3]
    g = cv2.cvtColor(np.uint8(rgb), cv2.COLOR_RGB2GRAY)
    f = CC.detectMultiScale(g, 1.1, 4, minSize=(80, 80))
    if len(f): x, y, w, h = min(f, key=lambda r: abs(r[1] + r[3] / 2 - 0.38 * H) + abs(r[0] + r[2] / 2 - W / 2))  # the framed face, not a jersey pattern
    else: w = h = 154; x, y = W / 2 - 77, 0.38 * H - 77
    x, y, w, h = int(x), int(y), int(w), int(h)
    def patch(x0, y0, x1, y1):
        p = rgb[max(0, y + int(y0 * h)):y + int(y1 * h), max(0, x + int(x0 * w)):x + int(x1 * w)].reshape(-1, 3)
        al = a[max(0, y + int(y0 * h)):y + int(y1 * h), max(0, x + int(x0 * w)):x + int(x1 * w)].reshape(-1)
        return p[al > 200]
    cheeks = np.vstack([patch(0.2, 0.5, 0.35, 0.65), patch(0.65, 0.5, 0.8, 0.65), patch(0.38, 0.12, 0.62, 0.25)])  # + forehead
    sk = np.median(lab(cheeks), 0)
    chin = np.median(lab(patch(0.3, 0.86, 0.7, 1.0)), 0)
    lip = np.median(lab(patch(0.25, 0.72, 0.4, 0.84)), 0)
    # hair: the band on top of the head; scalp pixels count as hair when clearly off the skin colour
    top = lab(patch(0.2, -0.22, 0.8, 0.0))
    d = np.linalg.norm(top - sk, axis=1) if len(top) else np.zeros(0)
    hairy = top[d > 18] if len(top) else top
    frac = len(hairy) / max(1, len(top))
    side = lab(np.vstack([patch(-0.12, 0.15, 0.02, 0.5), patch(0.98, 0.15, 1.12, 0.5)]))
    sidef = (np.linalg.norm(side - sk, axis=1) > 18).mean() if len(side) and len(hairy) and np.median(hairy[:, 0]) < 45 and (abs(side[:, 0] - np.median(hairy[:, 0])) < 12).mean() > 0.35 else 0
    tall = lab(patch(0.25, -0.45, 0.75, -0.25)); tallf = (tall[:, 0] < 30).mean() if len(tall) else 0
    hc = np.median(hairy, 0) if len(hairy) else None
    return dict(L=sk[0], a=sk[1], b=sk[2], chinL=chin[0], lipL=lip[0], hairFrac=frac, hairL=None if hc is None else hc[0],
                hairLab=None if hc is None else hc.tolist(), side=float(sidef), tall=float(tallf), face=bool(len(f)))

# heritage class (tools/photos/heritage.json) -> (lightest, darkest skin index, african, asian); the photo picks within the range
CLASS = {'w': (0, 2, 0, 0), 'm': (3, 5, 0.5, 0), 'b': (6, 8, 0.9, 0), 'f': (5, 7, 0.6, 0), 'p': (3, 5, 0.35, 0.15),
         'pm': (2, 4, 0.2, 0.05), 'n': (2, 4, 0, 0), 'a': (0, 2, 0, 0.85)}
HER = {}
for k, ids in json.load(open(os.path.join(HERE, 'heritage.json'))).items():
    if not k.startswith('_'): HER.update({i: k for i in ids})

def base(card, photo_idx=None):
    lo, hi, af, asi = CLASS[HER.get(card['id'], 'w')]
    # photo lightness rank, squeezed into the class range (studio light lifts every face, so it only orders players)
    skin = lo + round((hi - lo) * min(1, photo_idx / 5)) if photo_idx is not None else (lo + hi) // 2
    return {'skin': SKINS[skin], 'african': af, 'asian': asi}, skin

def look(m, card):
    out, skin = base(card, next((i for i, t in enumerate(SKIN_L) if m['L'] > t), 8))
    if m['hairFrac'] < 0.18: style = 'bald'
    elif m['hairFrac'] < 0.45: style = 'buzz'
    elif m['tall'] > 0.55 and skin >= 5: style = 'afro'
    elif m['side'] > 0.35: style = 'medium'
    else: style = 'short'
    out['style'] = style
    if m['hairLab'] is not None and style != 'bald':
        hl = np.array(m['hairLab']); best = min(range(len(HAIRS)), key=lambda i: np.linalg.norm(lab(hexrgb(HAIRS[i]))[0] - hl * [1.15, 1, 1]))
        out['hair'] = HAIRS[best]
        if HER.get(card['id'], 'w') != 'w' and best > 2: out['hair'] = HAIRS[1]  # light reads on dark-haired players are highlights / background
    dk = m['L'] - m['chinL']
    out['beard'] = 'full' if dk > 20 else 'stubble' if dk > 9 else 'clean'
    return out

def main():
    cards = {c['id']: c for c in json.load(open(os.path.join(HERE, 'cards.json')))}
    ov = json.load(open(os.path.join(HERE, 'looks_overrides.json'))) if os.path.exists(os.path.join(HERE, 'looks_overrides.json')) else {}
    res = {}
    for f in sorted(os.listdir(os.path.join(ROOT, 'assets', 'players'))):
        cid = f[:-5]
        if not f.endswith('.webp') or cid not in cards: continue
        m = measure(os.path.join(ROOT, 'assets', 'players', f))
        res[cid] = look(m, cards[cid])
        if '--dump' in sys.argv: print(cid, {k: (round(v, 1) if isinstance(v, float) else v) for k, v in m.items() if k != 'hairLab'}, res[cid])
    for cid, c in cards.items():  # no photo: skin class only, the rest stays seeded
        if cid not in res: res[cid] = base(c)[0]
    for cid, o in ov.items():
        if cid in cards: res[cid] = {**res.get(cid, {}), **o}
    js = '// generated by tools/photos/looks.py from the card photos (+ tools/photos/looks_overrides.json): Rugby.LOOKS[card id] -> Athlete.lookFor overrides\n'
    js += '(function(r){r.Rugby=r.Rugby||{};r.Rugby.LOOKS=' + json.dumps(res, separators=(',', ':')) + ';})(globalThis);\n'
    open(os.path.join(ROOT, 'src', 'data', 'looks.js'), 'w').write(js)
    print(f'{len(res)} looks -> src/data/looks.js')

if __name__ == '__main__':
    main()
