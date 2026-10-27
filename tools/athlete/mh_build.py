"""Build src/data/athlete.js — the rugby player model used by the match, the pub mini-game and card portraits.

  python3 tools/athlete/mh_build.py [makehuman/data dir] [UAL gltf]
      (defaults resolve to <repo>/.claude/assets-src; needs numpy, scipy, pillow, scikit-image, pyfqmr)

* Body, face, eyes: MakeHuman hm08 base mesh + modelling targets (CC0) — github.com/makehumancommunity/makehuman
* Skeleton + motion capture: Quaternius Universal Animation Library, standard (CC0) — github.com/J-Ponzo/gltf-universal-animation-library
The mesh is posed from MakeHuman's A-pose into the library's T-pose, its skin weights are mapped onto the
library's 23 deforming bones, and kit regions / eyebrows / stubble are baked into a mask texture in the mesh UVs.

AAA rebuild (v3 attribute layout):
* GEOMETRY — the hm08 base mesh is the highest-resolution MakeHuman topology available (the data dir ships no
  high-poly proxies), so one round of Loop subdivision (boundary/seam-aware) is applied to the UV-split mesh,
  then a quadric-error decimation (tools/athlete/lod_build.py qem, UV-seam vertices pinned) brings the count
  back down. The extra density survives only where the surface actually curves (hands, fingers, face, joints),
  which is what fixes the blocky hands and the faceted silhouettes; flat regions collapse back to base density.
  Coincident seam vertices keep welded normals, so no crack or shading seam renders on hands/arms.
* NORMAL MAP — an analytic skin-relief height field (pores, knuckles, palm + joint creases, collar bones,
  sternum, abs, pecs, biceps, calf, spine groove, scapulae) is baked into the MakeHuman UV atlas as a
  tangent-space normal map ('norm' PNG), sampled through per-vertex tangents.
* ATTRIBUTE LAYOUT (16 attribute slots on WebGL1: 8 base + 8 morph targets) — new packed per-vertex fields:
    si   3 bytes : 4 skin bone indices, 5 bits each (20 bits, little-endian)
    sw   3 bytes : first 3 skin weights, the 4th is 255 - sum
    xpa  2 bytes : part (4 bits) | kind (3 bits) | tangent handedness (1 bit) | ambient occlusion (8 bits)
    tan  3 bytes : tangent xyz, int8 (the 'extra' vec3 GPU attribute keeps part/kind/ao as before)
  athlete_lod.js (lod_build.py) decimates the same layout, so it stays byte-compatible.
"""
import sys, os, json, base64, io, math
import numpy as np
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial import cKDTree
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from mh import MH, tris
from gltf_anim import GLTF
from lod_build import qem

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
MH_DIR = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '..', '..', 'assets-src', 'makehuman', 'makehuman', 'data')
UAL = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, '..', '..', 'assets-src', 'ual', 'glTF', 'AnimationLibrary_Godot_Standard.gltf')
OUT = os.path.join(ROOT, 'src', 'data', 'athlete.js')
HEIGHT = 1.86          # metres, top of the head (back-row build)
BODY_TRIS = 36000      # body triangle budget after subdivide+decimate (base mesh is 26756)
MORPH_EPS = 5          # morph deltas below this (0.5 mm) are dropped when packing
PORE_FREQ = 150.0      # skin pore noise frequency (per metre) — the dominant normal-map PNG cost
PORE_AMP = 0.00010     # pore amplitude (m)
UND_FREQ = 48.0        # soft tissue undulation frequency
UND_AMP = 0.00030
M = MH(MH_DIR)
G = GLTF(UAL)

# ---------------------------------------------------------------- shape
T = 'macrodetails/'
BASE = {T + 'universal-male-young-maxmuscle-averageweight.target': 1.0, T + 'caucasian-male-young.target': 1.0,
        T + 'proportions/male-young-maxmuscle-averageweight-idealproportions.target': 1.0,
        'torso/torso-muscle-dorsi-incr.target': 0.6, 'torso/torso-muscle-pectoral-incr.target': 0.25,
        'neck/neck-scale-horiz-incr.target': 0.7, 'neck/neck-scale-depth-incr.target': 0.5,
        'stomach/stomach-pregnant-decr.target': 0.4, 'armslegs/l-upperarm-muscle-incr.target': 0.3, 'armslegs/r-upperarm-muscle-incr.target': 0.3,
        'armslegs/l-upperleg-muscle-incr.target': 0.4, 'armslegs/r-upperleg-muscle-incr.target': 0.4,
        'armslegs/l-lowerleg-muscle-incr.target': 0.3, 'armslegs/r-lowerleg-muscle-incr.target': 0.3}
MORPHS = {  # name: {target: weight} added on top of BASE (deltas)
    'african': {T + 'african-male-young.target': 1.0, T + 'caucasian-male-young.target': -1.0},
    'asian': {T + 'asian-male-young.target': 1.0, T + 'caucasian-male-young.target': -1.0},
    'heavy': {T + 'universal-male-young-maxmuscle-maxweight.target': 0.75, T + 'universal-male-young-maxmuscle-averageweight.target': -0.75,
              'torso/torso-scale-horiz-incr.target': 0.35, 'neck/neck-scale-horiz-incr.target': 0.3, 'stomach/stomach-pregnant-incr.target': 0.25},
    'face': {'head/head-square.target': 0.7, 'chin/chin-width-incr.target': 0.6, 'nose/nose-scale-horiz-incr.target': 0.5,
             'nose/nose-hump-incr.target': 0.6, 'eyebrows/eyebrows-trans-down.target': 0.4, 'chin/chin-prominent-incr.target': 0.4,
             'ears/l-ear-flap-incr.target': 0.5, 'ears/r-ear-flap-incr.target': 0.5},
    'nose': {'nose/nose-scale-horiz-incr.target': 0.6, 'nose/nose-volume-incr.target': 0.5, 'nose/nose-hump-incr.target': 0.5, 'nose/nose-flaring-incr.target': 0.4, 'nose/nose-point-width-incr.target': 0.4,
             'chin/chin-bones-incr.target': 0.4, 'cheek/l-cheek-bones-incr.target': 0.4, 'cheek/r-cheek-bones-incr.target': 0.4, 'mouth/mouth-lowerlip-volume-incr.target': 0.4},
    'blink': {'expression/units/caucasian/eye-left-closure.target': 1.0, 'expression/units/caucasian/eye-right-closure.target': 1.0},
    'open': {'expression/units/caucasian/mouth-open.target': 1.0},
    'smile': {'expression/units/caucasian/mouth-corner-puller.target': 1.0},
}
def existing(d): return {k: w for k, w in d.items() if os.path.exists(os.path.join(MH_DIR, 'targets', k))}
BASE = existing(BASE); MORPHS = {k: existing(v) for k, v in MORPHS.items()}
V0 = M.shape(BASE)
MD = {k: M.shape({**BASE, **v}) - V0 for k, v in MORPHS.items()}

BODY_F = M.group_faces('body')
EYE_F = M.group_faces('helper-l-eye', 'helper-r-eye')
body_vi = sorted({i for f in BODY_F for i in M.faces[f]})

# ---------------------------------------------------------------- A-pose -> T-pose (linear blend skinning with MakeHuman's weights)
W = M.weights()
def jh(v, b): return M.bone_head(v, b)
def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    ax = np.cross(a, b); s = np.linalg.norm(ax); c = np.dot(a, b)
    if s < 1e-9: return np.eye(3)
    return Rot.from_rotvec(ax / s * math.atan2(s, c)).as_matrix()
def about(R, p):
    Mx = np.eye(4); Mx[:3, :3] = R; Mx[:3, 3] = p - R @ p; return Mx
def tp(Mx, p): return Mx[:3, :3] @ p + Mx[:3, 3]

def pose_transforms(v):
    X = {}
    for s, sx in (('L', 1), ('R', -1)):
        sh, el, wr = jh(v, f'upperarm01.{s}'), jh(v, f'lowerarm01.{s}'), jh(v, f'wrist.{s}')
        tip = M.bone_tail(v, f'finger3-3.{s}')
        Mu = about(rot_between(el - sh, np.array([sx, 0, 0.0])), sh)
        el2, wr2, tip2 = tp(Mu, el), tp(Mu, wr), tp(Mu, tip)
        Ml = about(rot_between(wr2 - el2, np.array([sx, 0, 0.0])), el2) @ Mu
        wr3, tip3 = tp(Ml, wr), tp(Ml, tip)
        Mh = about(rot_between(tip3 - wr3, np.array([sx, -0.02, 0.0])), wr3) @ Ml
        Rh = Rot.from_rotvec(Rot.from_matrix(Mu[:3, :3]).as_rotvec() * 0.5).as_matrix()
        X[f'shoulder01.{s}'] = about(Rh, sh)
        for b in (f'upperarm01.{s}', f'upperarm02.{s}'): X[b] = Mu
        for b in (f'lowerarm01.{s}', f'lowerarm02.{s}'): X[b] = Ml
        X[f'wrist.{s}'] = Mh
        for b in W:
            if b.endswith('.' + s) and (b.startswith('finger') or b.startswith('metacarpal')): X[b] = Mh
        hp, kn, an = jh(v, f'upperleg01.{s}'), jh(v, f'lowerleg01.{s}'), jh(v, f'foot.{s}')
        Mt = about(rot_between(kn - hp, np.array([sx * 0.0, -1, 0.0])), hp)
        kn2, an2 = tp(Mt, kn), tp(Mt, an)
        Ms = about(rot_between(an2 - kn2, np.array([0, -1, -0.02])), kn2) @ Mt
        for b in (f'upperleg01.{s}', f'upperleg02.{s}'): X[b] = Mt
        for b in (f'lowerleg01.{s}', f'lowerleg02.{s}', f'foot.{s}'): X[b] = Ms
        for b in W:
            if b.endswith('.' + s) and b.startswith('toe'): X[b] = Ms
        X[f'pelvis.{s}'] = about(Rot.from_rotvec(Rot.from_matrix(Mt[:3, :3]).as_rotvec() * 0.3).as_matrix(), hp)
    return X

def lbs(v, X):
    out = np.zeros_like(v); acc = np.zeros(len(v))
    for b, (idx, w) in W.items():
        Mx = X.get(b)
        p = v[idx] if Mx is None else (v[idx] @ Mx[:3, :3].T + Mx[:3, 3])
        np.add.at(out, idx, p * w[:, None]); np.add.at(acc, idx, w)
    rest = acc < 1e-6
    out[~rest] /= acc[~rest, None]; out[rest] = v[rest]
    return out

X = pose_transforms(V0)
P0 = lbs(V0, X)
PM = {k: lbs(V0 + d, pose_transforms(V0 + d)) - P0 for k, d in MD.items()}   # morph deltas in T-pose
# joints, transformed with the same bone transforms
def joint_T(b):
    p = jh(V0, b); Mx = X.get(b)
    return p if Mx is None else tp(Mx, p)

# ground + scale to HEIGHT
ymin = P0[body_vi, 1].min(); ytop = P0[body_vi, 1].max()
SC = HEIGHT / (ytop - ymin)
OFF = np.array([0, -ymin, 0])
def W2(p): return (p + OFF) * SC
P0 = W2(P0); PM = {k: d * SC for k, d in PM.items()}

# ---------------------------------------------------------------- skeleton (UAL bones fitted to the body)
BONES = ['root', 'DEF-hips', 'DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003', 'DEF-neck', 'DEF-head']
for s in 'LR': BONES += [f'DEF-shoulder.{s}', f'DEF-upper_arm.{s}', f'DEF-forearm.{s}', f'DEF-hand.{s}']
for s in 'LR': BONES += [f'DEF-thigh.{s}', f'DEF-shin.{s}', f'DEF-foot.{s}', f'DEF-toe.{s}']
NODE = [G.name2node[b] for b in BONES]
def short(b): return b.replace('DEF-', '').replace('.', '_')
SB = [short(b) for b in BONES]
PARENT = []
for b in BONES:
    p = G.parent.get(G.name2node[b])
    PARENT.append(BONES.index(G.nodes[p]['name']) if p is not None and G.nodes[p]['name'] in BONES else -1)
FIT = {'hips': ('root', 0), 'spine_001': ('spine04', 0), 'spine_002': ('spine02', 0), 'spine_003': ('spine01', 0),
       'neck': ('neck01', 0), 'head': ('head', 0)}
for s in 'LR':
    FIT.update({f'shoulder_{s}': (f'clavicle.{s}', 0), f'upper_arm_{s}': (f'upperarm01.{s}', 0), f'forearm_{s}': (f'lowerarm01.{s}', 0),
                f'hand_{s}': (f'wrist.{s}', 0), f'thigh_{s}': (f'upperleg01.{s}', 0), f'shin_{s}': (f'lowerleg01.{s}', 0),
                f'foot_{s}': (f'foot.{s}', 0), f'toe_{s}': (f'toe1-1.{s}', 0)})
JP = {sb: W2(joint_T(FIT[sb][0])) for sb in SB if sb in FIT}
JP['hips'] = (JP['thigh_L'] + JP['thigh_R']) / 2 + np.array([0, -0.01, -0.03])
JP['toe_L'][0] = JP['foot_L'][0]; JP['toe_R'][0] = JP['foot_R'][0]
JP['toe_L'][1] = JP['toe_R'][1] = 0.02
# world rest rotations of the UAL skeleton (kept, so the clips apply unchanged)
WR = {}
for i, b in enumerate(BONES):
    WR[i] = G.world_rest(G.name2node[b])[:3, :3]
REST = []
for i, b in enumerate(BONES):
    t, q, s = G.rest(G.name2node[b])
    if i == 0: REST.append([t.tolist(), q.tolist(), s.tolist()]); continue
    p = PARENT[i]
    pp = JP.get(SB[p], np.zeros(3)) if p > 0 else np.zeros(3)
    loc = np.linalg.inv(WR[p]) @ (JP[SB[i]] - pp)
    REST.append([loc.tolist(), q.tolist(), s.tolist()])
UAL_HIPS_H = G.world_rest(G.name2node['DEF-hips'])[1, 3]
HIPS_K = JP['hips'][1] / UAL_HIPS_H

# ---------------------------------------------------------------- skin weights MakeHuman -> UAL
def map_bone(b):
    s = b[-1] if b[-2:] in ('.L', '.R') else None
    n = b.split('.')[0]
    if n in ('root', 'spine05', 'pelvis'): return 'hips'
    if n == 'spine04': return 'spine_001'
    if n == 'spine03': return 'spine_002'
    if n in ('spine02', 'spine01', 'breast'): return 'spine_003'
    if n.startswith('neck'): return 'neck'
    if n == 'clavicle': return f'shoulder_{s}'
    if n in ('shoulder01', 'upperarm01', 'upperarm02'): return f'upper_arm_{s}'
    if n.startswith('lowerarm'): return f'forearm_{s}'
    if n in ('wrist',) or n.startswith('metacarpal') or n.startswith('finger'): return f'hand_{s}'
    if n.startswith('upperleg'): return f'thigh_{s}'
    if n.startswith('lowerleg'): return f'shin_{s}'
    if n == 'foot': return f'foot_{s}'
    if n.startswith('toe'): return f'toe_{s}'
    return 'head'
BI = {sb: i for i, sb in enumerate(SB)}
BW = np.zeros((len(V0), len(BONES)))
for b, (idx, w) in W.items(): np.add.at(BW, (idx, BI[map_bone(b)]), w)
def top4(bw):
    idx = np.argsort(-bw, 1)[:, :4]; w = np.take_along_axis(bw, idx, 1)
    w[w < 0.015] = 0; s = w.sum(1, keepdims=True); s[s == 0] = 1; w /= s
    w = np.round(w * 255).astype(int); w[:, 0] += 255 - w.sum(1)   # exact 255 total
    return idx.astype(np.uint8), w.astype(np.uint8)

# ---------------------------------------------------------------- regions (kit, eyebrows, stubble, lips) from T-pose positions
EYE_L, EYE_R = W2(joint_T('eye.L')), W2(joint_T('eye.R'))
EYE_C = (EYE_L + EYE_R) / 2
REG = dict(skin=0, shirt=1, shorts=2, socks=3, boot=4, sole=5, trim=6, lip=7)
def region(p):
    """p: (n,3) T-pose positions -> region ids"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x); r = np.zeros(len(p), np.uint8)
    knee = JP['shin_L'][1]; hip = JP['thigh_L'][1]; neck_y = JP['neck'][1]; sh_x = JP['upper_arm_L'][0]
    leg = (y < hip + 0.02) & (ax < 0.3)
    arm = (ax > sh_x - 0.02) & (y > JP['upper_arm_L'][1] - 0.1)
    # boots, socks with a stripe, bare knees, shorts
    r[leg & (y < 0.12)] = REG['boot']; r[leg & (y < 0.022)] = REG['sole']
    r[leg & (y >= 0.12) & (y < knee - 0.1)] = REG['socks']
    r[leg & (y >= knee - 0.1) & (y < knee - 0.075)] = REG['trim']
    short_hem = knee + 0.17
    r[(y >= short_hem) & (y < hip + 0.13) & ~arm] = REG['shorts']
    # jersey: collar dips at the front, sleeves end above the elbow
    collar = neck_y + 0.02 - 0.075 * np.clip(z / 0.09, 0, 1) - 0.02 * np.clip((ax - 0.04) / 0.05, 0, 1) * (z < 0.02)
    shirt = (y >= hip + 0.13) & (y < collar) & ~arm
    r[shirt] = REG['shirt']
    r[(y >= collar) & (y < collar + 0.016) & ~arm & (y < neck_y + 0.07)] = REG['trim']
    sleeve_end = sh_x + 0.17
    r[arm & (ax < sleeve_end)] = REG['shirt']
    r[arm & (ax >= sleeve_end) & (ax < sleeve_end + 0.018)] = REG['trim']
    return r

def cloth_offset(p, r):
    o = np.zeros(len(p))
    o[(r == REG['shirt']) | (r == REG['shorts'])] = 0.0065
    o[r == REG['trim']] = 0.008
    knee = JP['shin_L'][1]; hem = knee + 0.17
    fl = (r == REG['shorts']) & (p[:, 1] < hem + 0.08)
    o[fl] += 0.014 * (1 - (p[fl, 1] - hem) / 0.08)
    sl = (r != REG['skin']) & (np.abs(p[:, 0]) > JP['upper_arm_L'][0])
    o[sl] += 0.01 * np.clip((np.abs(p[sl, 0]) - JP['upper_arm_L'][0] - 0.08) / 0.09, 0, 1)
    o[r == REG['socks']] = 0.0025
    o[(r == REG['boot']) | (r == REG['sole'])] = 0.0045
    return o

# face masks (relative to the eyes): eyebrows, stubble/beard zone, scalp (buzz-cut) zone
def face_masks(p, n):
    x, y, z = p[:, 0] - EYE_C[0], p[:, 1] - EYE_C[1], p[:, 2] - EYE_C[2]
    ax = np.abs(x)
    io = np.abs(EYE_L[0] - EYE_R[0]) / 2  # half the eye distance
    front = n[:, 2] > 0.15
    # eyebrows: arc above each eye
    bx = (ax - io * 0.25) / (io * 1.25)
    by = y - (0.019 + 0.008 * np.sin(np.clip(bx, 0, 1) * np.pi) - 0.006 * np.clip(bx - 0.6, 0, 1) / 0.4)
    brow = np.clip(1.25 - np.abs(by) / 0.0068, 0, 1) * ((bx > -0.05) & (bx < 1.02)) * front * (z > -0.02)
    brow *= np.clip((1.02 - bx) / 0.12, 0, 1) * np.clip((bx + 0.05) / 0.15, 0, 1)
    # beard / stubble: jaw, chin, upper lip, cheeks below the cheekbone
    cheek = y < -0.035 - 0.012 * np.clip(ax / io - 1.1, 0, 1)
    jaw = (y > -0.135) & (y < -0.04) & (z > -0.07) & cheek
    neck = (y <= -0.135) & (y > -0.17) & (z > -0.02) & (z < 0.06)
    beard = (jaw | neck).astype(float)
    beard *= np.clip((y + 0.17) / 0.03, 0, 1)
    mouth = (np.abs(y + 0.075) < 0.012) & (ax < 0.026) & (z > 0.0)
    beard[mouth] *= 0.15
    # scalp: above a hairline that sweeps from the forehead back over the ears to the nape
    hl = 0.055 - 0.07 * np.clip((-z + 0.0) / 0.1, 0, 1) - 0.015 * np.clip((ax - 0.045) / 0.03, 0, 1)
    ear = (ax > 0.06) & (y < 0.03) & (y > -0.06) & (np.abs(z + 0.075) < 0.04)
    scalp = (y > hl) & ~ear & (p[:, 1] > JP['neck'][1] + 0.03)
    scalp = scalp.astype(float) * np.clip((y - hl) / 0.008, 0, 1)
    lip = (np.abs(y + 0.073) < 0.0125) & (ax < 0.027 - 0.4 * np.abs(y + 0.073)) & (z > 0.03) & front
    return brow, beard, scalp, lip

# ---------------------------------------------------------------- geometry with UV seams split
def build_geometry(face_ids, positions=None):
    keys = {}; out_v = []; out_t = []; tri_idx = []
    for f in face_ids:
        corners = []
        for vi, ti in zip(M.faces[f], M.ftex[f]):
            k = (vi, ti)
            if k not in keys: keys[k] = len(out_v); out_v.append(vi); out_t.append(ti)
            corners.append(keys[k])
        tri_idx += tris([corners])
    return np.array(out_v), np.array(out_t), np.array(tri_idx)

def vnormals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for i in range(3): np.add.at(n, f[:, i], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

def smooth_normals_by_position(v, n):
    """average normals of coincident vertices (UV seams) so seams don't show"""
    _, inv = np.unique(np.round(v * 1e5).astype(np.int64), axis=0, return_inverse=True)
    inv = inv.ravel()
    acc = np.zeros((inv.max() + 1, 3)); np.add.at(acc, inv, n)
    acc /= np.maximum(np.linalg.norm(acc, axis=1, keepdims=True), 1e-9)
    return acc[inv]

# ---------------------------------------------------------------- Loop subdivision (UV-seam/boundary aware)
def subdivide(pos, tri, attrs):
    """One round of Loop subdivision on the UV-split mesh. `attrs` are per-vertex float arrays
    (uv, skin weights, morph deltas) carried through with the same Loop weights, so seams keep
    coincident positions and continuous attributes on both sides of every UV island."""
    from scipy.sparse import coo_matrix
    n, m = len(pos), len(tri)
    E = np.sort(np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1)
    opp = np.concatenate([tri[:, 2], tri[:, 0], tri[:, 1]])
    UE, ue_inv = np.unique(E, axis=0, return_inverse=True)
    cnt = np.bincount(ue_inv, minlength=len(UE))
    bnd = cnt == 1
    ne = len(UE)
    opp1 = np.full(ne, -1); opp2 = np.full(ne, -1)
    for k in range(len(E)):
        e = ue_inv[k]
        if opp1[e] < 0: opp1[e] = opp[k]
        elif opp2[e] < 0: opp2[e] = opp[k]
    newidx = n + np.arange(ne)
    ia, ib = UE[:, 0], UE[:, 1]
    P = np.vstack([pos, np.zeros((ne, 3))])
    A = {k: np.vstack([a, np.zeros((ne, a.shape[1]))]) for k, a in attrs.items()}
    P[newidx[bnd]] = 0.5 * (pos[ia[bnd]] + pos[ib[bnd]])
    ii = ~bnd
    o1 = np.where((opp1[ii] >= 0)[:, None], pos[np.maximum(opp1[ii], 0)], 0.0)
    o2 = np.where((opp2[ii] >= 0)[:, None], pos[np.maximum(opp2[ii], 0)], 0.0)
    P[newidx[ii]] = 0.375 * (pos[ia[ii]] + pos[ib[ii]]) + 0.125 * (o1 + o2)
    for k, a in attrs.items():
        A[k][newidx[bnd]] = 0.5 * (a[ia[bnd]] + a[ib[bnd]])
        o1 = np.where((opp1[ii] >= 0)[:, None], a[np.maximum(opp1[ii], 0)], 0.0)
        o2 = np.where((opp2[ii] >= 0)[:, None], a[np.maximum(opp2[ii], 0)], 0.0)
        A[k][newidx[ii]] = 0.375 * (a[ia[ii]] + a[ib[ii]]) + 0.125 * (o1 + o2)
    W = coo_matrix((np.ones(2 * ne), (np.concatenate([ia, ib]), np.concatenate([ib, ia]))), shape=(n, n)).tocsr()
    deg = np.maximum(np.asarray(W.sum(1)).ravel(), 1)
    beta = np.clip((0.625 - (0.375 + 0.25 * np.cos(2 * np.pi / deg)) ** 2) / deg, 0, 0.25)
    be = UE[bnd]
    onb = k2 = Wb = None
    if len(be):
        Wb = coo_matrix((np.ones(2 * len(be)), (np.concatenate([be[:, 0], be[:, 1]]), np.concatenate([be[:, 1], be[:, 0]]))), shape=(n, n)).tocsr()
        bdeg = np.maximum(np.asarray(Wb.sum(1)).ravel(), 1)
        onb = bdeg > 0
        k2 = 0.25 / bdeg[onb, None]
    def even(a):
        Ev = (1 - beta)[:, None] * a + beta[:, None] * np.asarray(W @ a)
        if onb is not None: Ev[onb] = 0.75 * a[onb] + k2 * np.asarray(Wb @ a)[onb]
        return Ev
    P[:n] = even(pos)
    for k, a in attrs.items(): A[k][:n] = even(a)
    ei = np.stack([ue_inv[:m], ue_inv[m:2 * m], ue_inv[2 * m:3 * m]], 1)   # e01, e12, e20 per face
    eab = newidx[ei[:, 0]]; ebc = newidx[ei[:, 1]]; eca = newidx[ei[:, 2]]
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    tri2 = np.vstack([np.stack([a, eab, eca], 1), np.stack([eab, b, ebc], 1),
                      np.stack([eca, ebc, c], 1), np.stack([eab, ebc, eca], 1)])
    return P, tri2.astype(np.int64), A

# ---------------------------------------------------------------- per-vertex tangents (for the normal map)
def tangents(pos, nrm, uv, tri):
    """Standard UV-derived tangents: accumulated per face, orthogonalised against the vertex
    normal, handedness in w. UV-seam copies get their own shell's tangent, matching the bake."""
    x1 = pos[tri[:, 1]] - pos[tri[:, 0]]; x2 = pos[tri[:, 2]] - pos[tri[:, 0]]
    s1 = uv[tri[:, 1]] - uv[tri[:, 0]]; s2 = uv[tri[:, 2]] - uv[tri[:, 0]]
    d = s1[:, 0] * s2[:, 1] - s2[:, 0] * s1[:, 1]
    r = np.where(np.abs(d) > 1e-12, 1.0 / np.maximum(np.abs(d), 1e-12), 0.0) * np.sign(d + 1e-30)
    T = (x1 * s2[:, 1, None] - x2 * s1[:, 1, None]) * r[:, None]
    Bt = (x2 * s1[:, 0, None] - x1 * s2[:, 0, None]) * r[:, None]
    fn = np.cross(x1, x2)
    h = np.sign(np.einsum('ij,ij->i', np.cross(fn, T), Bt))
    tan = np.zeros_like(pos); sgn = np.zeros(len(pos))
    for i in range(3):
        np.add.at(tan, tri[:, i], T); np.add.at(sgn, tri[:, i], h)
    tan -= nrm * (tan * nrm).sum(1, keepdims=True)
    tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-9)
    return tan, np.where(sgn >= 0, 1.0, -1.0)

# ---------------------------------------------------------------- analytic skin relief (normal-map source)
def vnoise3(p, freq, seed):
    """smooth value noise in 3D position space (stable across UV seams), in [0,1]"""
    q = p * freq + seed
    i = np.floor(q).astype(np.int64); f = q - i
    f = f * f * (3 - 2 * f)
    si = int(seed * 7919) & 0xffffff
    def h(gx, gy, gz):
        n = (gx * 73856093) ^ (gy * 19349663) ^ (gz * 83492791) ^ si
        n = (n ^ (n >> 13)) * 1274126177
        return ((n ^ (n >> 16)) & 0xffff) / 65535.0
    c = [h(i[:, 0] + a, i[:, 1] + b, i[:, 2] + c2) for a in (0, 1) for b in (0, 1) for c2 in (0, 1)]
    out = (c[0] * (1 - f[:, 0]) * (1 - f[:, 1]) * (1 - f[:, 2]) + c[1] * (1 - f[:, 0]) * (1 - f[:, 1]) * f[:, 2]
           + c[2] * (1 - f[:, 0]) * f[:, 1] * (1 - f[:, 2]) + c[3] * (1 - f[:, 0]) * f[:, 1] * f[:, 2]
           + c[4] * f[:, 0] * (1 - f[:, 1]) * (1 - f[:, 2]) + c[5] * f[:, 0] * (1 - f[:, 1]) * f[:, 2]
           + c[6] * f[:, 0] * f[:, 1] * (1 - f[:, 2]) + c[7] * f[:, 0] * f[:, 1] * f[:, 2])
    return out

def height(p, n, reg):
    """Skin micro-relief in metres along the normal: pores, knuckles, palm creases, elbow/knee creases,
    collar bones, sternum, pecs, abs, biceps, forearm flexors, calf, achilles, spine groove, scapulae."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x)
    skin = reg == REG['skin']
    out = np.zeros(len(p))
    if not skin.any(): return out
    g = lambda d, s: np.exp(-0.5 * (d / s) ** 2)
    front = n[:, 2] > 0.15; back = n[:, 2] < -0.15
    up = n[:, 1] > 0.15; down = n[:, 1] < -0.15   # in the T-pose the palms face down: knuckles up, flexors down
    # pores (everywhere on skin, the face included) + soft tissue undulation
    out += (2 * (vnoise3(p, PORE_FREQ, 11.0) - 0.5) * PORE_AMP + 2 * (vnoise3(p, UND_FREQ, 29.0) - 0.5) * UND_AMP) * skin
    # --- hands: knuckle rows and tendon ridges on the back (up), creases on the palm (down)
    hx, hy = JP['hand_L'][0], JP['hand_L'][1]
    hand = skin & (ax > hx + 0.004) & (ax < hx + 0.22) & (y > hy - 0.05)
    kx = ax - hx
    out += 0.00055 * (0.5 + 0.5 * np.cos(kx * np.pi / 0.026)) ** 2 * g(kx - 0.078, 0.10) * hand * up
    out += 0.00030 * (2 * (vnoise3(p, 95.0, 5.0) - 0.5)) * hand          # coarser hand grain
    out -= 0.00055 * (g(kx - 0.012, 0.0045) + 0.7 * g(kx - 0.048, 0.0055)) * hand * down
    # --- arm: biceps, forearm flexors, elbow crease (the flexor side faces down in the T-pose)
    shx = JP['upper_arm_L'][0]; ex = (shx + hx) / 2
    arm = skin & (ax > shx - 0.01) & (y > JP['upper_arm_L'][1] - 0.15)
    out += 0.0011 * g(ax - shx - (ex - shx) * 0.42, 0.052) * arm * front          # biceps belly
    out += 0.0006 * g(ax - ex - 0.048, 0.052) * arm * front                      # flexor ridge
    out -= 0.0008 * g(ax - ex, 0.0055) * arm * down                              # elbow crease
    # --- leg: kneecap, knee crease, calf, achilles
    knee = JP['shin_L'][1]; hip = JP['thigh_L'][1]
    leg = skin & (ax < 0.24) & (y < hip + 0.02)
    out -= 0.0010 * g(y - knee + 0.004, 0.006) * leg * front
    out += 0.0012 * g(y - knee - 0.042, 0.026) * leg * front
    out += 0.0015 * g(y - knee + 0.165, 0.075) * leg * back
    out -= 0.0007 * g(y - 0.115, 0.013) * leg * back * (ax < 0.10)                # achilles
    # --- torso: collarbones, sternum, pecs + fold, abs + linea alba
    neck_y = JP['neck'][1]
    torso = skin & (y > hip + 0.1) & (y < neck_y + 0.02) & (ax < 0.3)
    t = np.clip(ax / 0.16, 0, 1)
    cb = neck_y - 0.055 + 0.040 * t
    out -= 0.0010 * g(y - cb, 0.0075) * torso * front * np.clip(t / 0.06, 0, 1) * (1 - np.clip((t - 0.82) / 0.18, 0, 1))
    out -= 0.0008 * g(ax, 0.0075) * torso * front * g(y - (neck_y - 0.095), 0.055)  # sternum
    ny = neck_y - 0.155
    out += 0.0015 * g(ax - 0.058, 0.030) * g(y - ny, 0.036) * torso * front        # pec bellies
    out -= 0.0011 * g(y - ny + 0.052, 0.0058) * torso * front * (ax < 0.105)       # pec fold
    rows = (0.5 + 0.5 * np.cos((y - (hip + 0.20)) / 0.058 * np.pi)) ** 2
    abszone = (y > hip + 0.17) & (y < ny - 0.035)
    out -= 0.0006 * rows * (ax < 0.10) * torso * front * abszone                   # abs rows
    out -= 0.0005 * g(ax, 0.0065) * torso * front * abszone                        # linea alba
    out -= 0.0010 * g(ax, 0.0095) * torso * back                                   # spine groove
    out += 0.0006 * g(ax - 0.028, 0.0125) * torso * back * ((y > hip + 0.15) & (y < neck_y - 0.06))  # erectors
    out += 0.0007 * g(ax - 0.052, 0.022) * g(y - (neck_y - 0.155), 0.038) * torso * back           # scapulae
    return out * skin

# ---------------------------------------------------------------- texture bake (mask + normal map, in MakeHuman UV space)
TEX = 1024
NRM_EPS = 0.0012
def bake(uv, tri, pos, nrm, tan, tw):
    """Rasterise the UV atlas: region/brow/beard/scalp mask (RGBA) and the tangent-space normal
    map (RGB) from the analytic height field. Both use the MakeHuman UVs, so the mask and the
    normal map share shells; the height field is a function of 3D position, so its normals are
    continuous across UV seams."""
    img = np.zeros((TEX, TEX, 4), np.uint8)
    nimg = np.full((TEX, TEX, 3), (128, 128, 255), np.uint8)   # flat tangent-space normal elsewhere
    P = []; Q = []
    for a, b, c in tri:
        ua, ub, uc = uv[a] * TEX, uv[b] * TEX, uv[c] * TEX
        x0, x1 = int(max(0, math.floor(min(ua[0], ub[0], uc[0]) - 1))), int(min(TEX - 1, math.ceil(max(ua[0], ub[0], uc[0]) + 1)))
        y0, y1 = int(max(0, math.floor(min(ua[1], ub[1], uc[1]) - 1))), int(min(TEX - 1, math.ceil(max(ua[1], ub[1], uc[1]) + 1)))
        if x1 < x0 or y1 < y0: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        xs = xs.ravel(); ys = ys.ravel()
        d = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1])
        if abs(d) < 1e-12: continue
        l1 = ((ub[1] - uc[1]) * (xs - uc[0]) + (uc[0] - ub[0]) * (ys - uc[1])) / d
        l2 = ((uc[1] - ua[1]) * (xs - uc[0]) + (ua[0] - uc[0]) * (ys - uc[1])) / d
        l3 = 1 - l1 - l2
        e = max(-1.5 / max(1.0, math.sqrt(abs(d))), -0.15)  # small dilation to close seam gaps; a big one extrapolates junk texels (tiny UV triangles after subdivision)
        ins = (l1 >= e) & (l2 >= e) & (l3 >= e)
        if not ins.any(): continue
        L = np.stack([l1[ins], l2[ins], l3[ins]], 1)
        # the seam-dilation band (e < 0) lies outside the triangle: clamp its barycentrics onto the
        # triangle before interpolating, or the extrapolated 3D positions hand region()/face_masks()
        # garbage that renders as scattered wrong-region speckles over the body
        L = np.clip(L, 0.0, 1.0)
        L /= L.sum(1, keepdims=True)
        p = L @ np.stack([pos[a], pos[b], pos[c]])
        nn = L @ np.stack([nrm[a], nrm[b], nrm[c]])
        tt = L @ np.stack([tan[a], tan[b], tan[c]])
        ww = L @ np.array([tw[a], tw[b], tw[c]])
        P.append(np.stack([xs[ins], ys[ins]], 1).astype(int)); Q.append((p, nn, tt, ww))
    xy = np.vstack(P)
    pp = np.vstack([q[0] for q in Q]); nn = np.vstack([q[1] for q in Q])
    tt = np.vstack([q[2] for q in Q]); ww = np.concatenate([q[3] for q in Q])
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    # tangent frame per texel: orthogonalise the interpolated tangent against the normal
    tt -= nn * (tt * nn).sum(1, keepdims=True)
    tl = np.linalg.norm(tt, axis=1, keepdims=True)
    bad = tl.ravel() < 1e-6
    if bad.any():  # degenerate tangents (zero-area UV): flat normal there
        tt[bad] = 0.0
    tt = np.divide(tt, np.maximum(tl, 1e-9))
    bn = np.cross(nn, tt) * np.where(ww >= 0, 1.0, -1.0)[:, None]
    r = region(pp); br, bd, sc, lp = face_masks(pp, nn)
    r = np.where((r == REG['skin']) & (lp > 0), REG['lip'], r)
    row = TEX - 1 - xy[:, 1]   # image rows go down, v goes up
    img[row, xy[:, 0], 0] = r * 32 + 16
    img[row, xy[:, 0], 1] = np.clip(br * 255, 0, 255)
    img[row, xy[:, 0], 2] = np.clip(bd * 255, 0, 255)
    img[row, xy[:, 0], 3] = np.clip(sc * 255, 0, 255)
    # normal map: finite differences of the height field in the tangent frame
    h0 = height(pp, nn, r)
    hT = height(pp + NRM_EPS * tt, nn, r)
    hB = height(pp + NRM_EPS * bn, nn, r)
    no = nn - ((hT - h0) / NRM_EPS)[:, None] * tt - ((hB - h0) / NRM_EPS)[:, None] * bn
    no /= np.maximum(np.linalg.norm(no, axis=1, keepdims=True), 1e-9)
    ts = np.stack([(no * tt).sum(1), (no * bn).sum(1), (no * nn).sum(1)], 1)
    ts[bad] = np.array([0.0, 0.0, 1.0])
    nimg[row, xy[:, 0], :] = np.round(np.clip(ts, -1, 1) * 127.5 + 127.5).astype(np.uint8)
    # pad the mask: grow filled texels into empty ones (prevents dark seams with mipmaps)
    filled = img[:, :, 0] > 0
    for _ in range(4):
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1); shf = np.roll(np.roll(filled, dy, 0), dx, 1)
            take = ~filled & shf
            img[take] = sh[take]; filled |= take
    # safety despeckle: a texel that disagrees with all four neighbours is bake noise, whatever
    # produced it — a stray speck in the region channel paints a wrong-colour pixel on the body
    def despeckle(arr, thr, region_like):
        a = arr.copy()
        for _ in range(3):
            nbs = []
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                s = a.copy()
                s[max(0, -dy):a.shape[0] - max(0, dy), max(0, -dx):a.shape[1] - max(0, dx)] = \
                    a[max(0, dy):a.shape[0] + min(0, dy), max(0, dx):a.shape[1] + min(0, dx)]
                nbs.append(s.astype(np.int16))
            st = np.stack(nbs); av = a.astype(np.int16)
            if region_like:
                take = (st != av).all(0)
                rep = np.zeros(a.shape, np.int16)
                for k in range(4):
                    rep = np.where((st[k] == st[(k + 1) % 4]) | (st[k] == st[(k + 2) % 4]), st[k], rep)
            else:
                take = (np.abs(st - av) > thr).all(0)
                rep = np.median(st, 0).astype(np.int16)
            if not take.any(): break
            a[take] = rep[take].astype(arr.dtype)
        arr[:] = a
    for chn in range(4):
        despeckle(img[:, :, chn], 64, chn == 0)
    for chn in range(3):
        despeckle(nimg[:, :, chn], 40, False)
    return img, nimg


# ---------------------------------------------------------------- ambient occlusion per vertex (rays against the body)
def vertex_ao(pos, nrm, tri, r=0.07):
    """cheap ambient occlusion: how much surface sits in front of each vertex (within r), by solid angle"""
    tree = cKDTree(pos)
    ao = np.zeros(len(pos))
    for i, nb in enumerate(tree.query_ball_point(pos, r)):
        d = pos[nb] - pos[i]
        h = d @ nrm[i]
        m = h > 0.004
        if not m.any(): continue
        dist = np.linalg.norm(d[m], axis=1)
        ao[i] = np.sum((h[m] / dist) * (1 - dist / r) ** 2)
    ao = np.clip(ao / np.percentile(ao, 98), 0, 1)
    return 1 - 0.75 * ao


# ---------------------------------------------------------------- boots (modelled: MakeHuman's bare feet are replaced)
def boot_meshes(pos, reg):
    from skimage.measure import marching_cubes
    import pyfqmr
    out = []
    for side, sx in (('L', 1), ('R', -1)):
        sel = ((reg == REG['boot']) | (reg == REG['sole'])) & (np.sign(pos[:, 0]) == sx)
        fp = pos[sel]
        fx = np.median(fp[:, 0]); zh, zt = fp[:, 2].min(), fp[:, 2].max()
        L = zt - zh
        def rcone(P, a, b, ra, rb):
            a = np.array(a); b = np.array(b); ba = b - a; t = np.clip(((P - a) @ ba) / (ba @ ba), 0, 1)
            return np.linalg.norm(P - (a + t[:, None] * ba), axis=1) - (ra + (rb - ra) * t)
        def ell(P, c, r):
            q = (P - np.array(c)) / np.array(r); k0 = np.linalg.norm(q, axis=1); k1 = np.linalg.norm(q / np.array(r), axis=1)
            return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
        def smin(a, b, k):
            h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
        def sdf(P):
            d = rcone(P, [fx, 0.098, zh + 0.058], [fx, 0.05, zh + 0.05], 0.044, 0.046)
            d = smin(d, rcone(P * [1, 1.25, 1], [fx, 0.05 * 1.25, zh + 0.05], [fx - sx * 0.004, 0.036 * 1.25, zt - 0.045], 0.046, 0.04), 0.02)
            d = smin(d, ell(P, [fx - sx * 0.004, 0.028, zt - 0.05], [0.04, 0.026, 0.058]), 0.015)
            sole = np.maximum(np.abs(P[:, 1] - 0.007) - 0.007, ell(P * [1, 0, 1], [fx - sx * 0.003, 0, (zh + zt) / 2 + 0.003], [0.045, 1, L / 2 + 0.006]))
            d = smin(d, sole, 0.006)
            return np.maximum(d, -P[:, 1])
        st = 0.003
        lo = np.array([fx - 0.09, -0.01, zh - 0.05]); hi = np.array([fx + 0.09, 0.2, zt + 0.05])
        xs, ys, zs = [np.arange(lo[i], hi[i], st) for i in range(3)]
        X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
        Pg = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
        V = sdf(Pg).reshape(X.shape)
        v, f, _, _ = marching_cubes(V, 0.0, spacing=(st, st, st)); v += lo
        sm = pyfqmr.Simplify(); sm.setMesh(v, f); sm.simplify_mesh(target_count=1600, aggressiveness=5, verbose=0)
        v, f, _ = sm.getMesh()
        e = 0.001; g = np.zeros_like(v)
        for a in range(3):
            dd = np.zeros(3); dd[a] = e; g[:, a] = sdf(v + dd) - sdf(v - dd)
        n = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
        bw = np.zeros((len(v), len(BONES)))
        tz = JP['toe_' + side][2]
        wt = np.clip((v[:, 2] - (tz - 0.03)) / 0.04, 0, 1); ws = np.clip((v[:, 1] - 0.09) / 0.04, 0, 1)
        bw[:, BI['toe_' + side]] = wt * (1 - ws); bw[:, BI['shin_' + side]] = ws; bw[:, BI['foot_' + side]] = np.clip(1 - wt * (1 - ws) - ws, 0, 1)
        out.append((v, f, n, bw))
    return out

# ---------------------------------------------------------------- hair, beard and scrum-cap shells built from the scalp
def shells(pos, nrm, tri, mask_scalp, mask_beard):
    out = {}
    tri = np.asarray(tri)
    def shell(sel_v, thick, name, taper_len=0.018):
        selt = tri[np.all(sel_v[tri], 1)]
        if not len(selt): return None
        used = np.unique(selt); remap = -np.ones(len(pos), int); remap[used] = np.arange(len(used))
        f = remap[selt]
        # distance (along the surface) from the rim, so the shell tapers into the skin; UV-seam duplicates are welded first
        wid_all = WELD[used]; wu, wloc = np.unique(wid_all, return_inverse=True); wloc = wloc.ravel()
        fw = wloc[f]
        e0 = np.sort(np.vstack([fw[:, [0, 1]], fw[:, [1, 2]], fw[:, [2, 0]]]), 1)
        ue0, cnt0 = np.unique(e0, axis=0, return_counts=True)
        rim = np.unique(ue0[cnt0 == 1])
        from scipy.sparse import coo_matrix
        from scipy.sparse.csgraph import dijkstra
        pw = np.zeros((len(wu), 3)); pw[wloc] = pos[used]
        el = np.linalg.norm(pw[ue0[:, 0]] - pw[ue0[:, 1]], axis=1)
        gr = coo_matrix((el, (ue0[:, 0], ue0[:, 1])), shape=(len(wu), len(wu)))
        dist = (dijkstra(gr, directed=False, indices=rim, min_only=True) if len(rim) else np.full(len(wu), 1.0))[wloc]
        taper = np.clip(dist / (taper_len or 1e-9), 0, 1) if taper_len else np.ones(len(used))
        taper = taper * taper * (3 - 2 * taper)
        v = pos[used] + nrm[used] * (thick(pos[used]) * (0.12 + 0.88 * taper))[:, None]
        # close the rim: boundary edges (of the welded mesh) get a strip back down to the skin
        realb = {tuple(x) for x in ue0[cnt0 == 1]}
        e = np.sort(np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
        ue, cnt = np.unique(e, axis=0, return_counts=True)
        border = np.array([x for x in ue[cnt == 1] if tuple(sorted((wloc[x[0]], wloc[x[1]]))) in realb]).reshape(-1, 2)
        base_i = len(v)
        inner = pos[used] + nrm[used] * 0.0006
        v = np.vstack([v, inner])
        strip = []
        # orient strip faces using the original triangle winding
        dir_e = {}
        for a, b, c in f:
            for x0, x1 in ((a, b), (b, c), (c, a)): dir_e[(x0, x1)] = True
        for a, b in border:
            if (a, b) not in dir_e: a, b = b, a
            strip += [[b, a, base_i + a], [b, base_i + a, base_i + b]]
        f = np.vstack([f, np.array(strip, int)]) if strip else f
        return v, f, used
    scalp = mask_scalp > 0.9
    y = pos[:, 1] - EYE_C[1]; z = pos[:, 2] - EYE_C[2]
    out['short'] = shell(scalp, lambda p: 0.004 + 0.006 * np.clip((p[:, 1] - EYE_C[1] - 0.03) / 0.08, 0, 1), 'short')
    out['afro'] = shell(scalp, lambda p: 0.012 + 0.045 * np.clip((p[:, 1] - EYE_C[1] + 0.03) / 0.12, 0, 1), 'afro')
    out['medium'] = shell(scalp, lambda p: 0.008 + 0.01 * np.clip((p[:, 1] - EYE_C[1] + 0.0) / 0.1, 0, 1), 'medium', 0.03)
    cap = (mask_scalp > 0.2) | ((np.abs(pos[:, 0] - EYE_C[0]) > 0.055) & (y > -0.06) & (y < 0.06) & (z < -0.02) & (pos[:, 1] > JP['neck'][1] + 0.05))
    out['cap'] = shell(cap, lambda p: np.full(len(p), 0.014), 'cap', 0.006)
    out['beard'] = shell(mask_beard > 0.5, lambda p: np.full(len(p), 0.005), 'beard', 0.012)
    return out

# ---------------------------------------------------------------- clips
CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Push_Loop',
         'Hit_Chest', 'Hit_Head', 'Death01', 'Dance_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Punch_Jab', 'Punch_Cross', 'Roll',
         'Idle_Talking_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'PickUp_Table', 'Interact', 'Spell_Simple_Shoot', 'Walk_Formal_Loop',
         'Driving_Loop', 'Pistol_Idle_Loop', 'Sword_Idle', 'Idle_Torch_Loop', 'Swim_Fwd_Loop', 'Swim_Idle_Loop', 'Fixing_Kneeling', 'Spell_Simple_Idle_Loop', 'Pistol_Aim_Neutral', 'Sword_Attack']
def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def sparse_morph(d, eps=MORPH_EPS):
    q = np.round(d * 10000).astype(np.int16)
    idx = np.where(np.abs(q).max(1) > eps)[0]
    if len(idx) == len(d):   # dense morph (african/asian touch every vertex): 0.5 mm int8, no index array
        return {'d': b64(np.round(d * 2000).astype(np.int8)), 'n': int(len(d)), 'q8': True}
    return {'i': b64(idx.astype(np.uint32 if len(d) >= 65536 else np.uint16)), 'd': b64(q[idx]), 'n': int(len(idx))}
def pack_clip(name, fps=30):
    tracks, dur, Fn = G.clip(name, fps)
    out = {'d': round(dur, 4), 'f': Fn, 'r': {}, 't': None}
    for i, n in enumerate(NODE):
        tr = tracks.get(n, {})
        if 'r' in tr:
            q = tr['r'].copy()
            for k in range(1, len(q)):
                if np.dot(q[k], q[k - 1]) < 0: q[k] = -q[k]
            if np.allclose(q, q[0], atol=2e-4): q = q[:1]
            out['r'][i] = b64(np.round(q * 32767).astype(np.int16))
        if BONES[i] == 'DEF-hips' and 't' in tr:
            out['t'] = b64(np.round(tr['t'] * HIPS_K * 10000).astype(np.int16))
    return out

# ---------------------------------------------------------------- assemble
def main():
    # ---- body: split at UV seams, subdivide once, decimate back toward the base density
    vidx, tidx, tri0 = build_geometry(BODY_F)
    pos0 = P0[vidx]; uv0 = M.vt[tidx]
    attrs = {'uv': uv0, 'bw': BW[vidx]}
    for k, d in PM.items(): attrs['mo_' + k] = d[vidx]
    posS, triS, A = subdivide(pos0, tri0, attrs)
    print('subdivided', len(posS), 'verts', len(triS), 'tris', flush=True)
    # decimation weights: the face and the hands keep their new density (portraits, hair shells,
    # close-up kit/framing); the flat torso and limbs collapse back toward the base resolution
    wgt = np.ones(len(posS))
    y = posS[:, 1]; ax = np.abs(posS[:, 0])
    wgt[y > EYE_C[1] - 0.15] = 25.0
    hx, hy = JP['hand_L'][0], JP['hand_L'][1]
    wgt[(ax > hx - 0.015) & (ax < hx + 0.24) & (y > hy - 0.06)] = 25.0
    S, tri = qem(posS, triS, BODY_TRIS, wgt)
    pos = posS[S]; uv = A['uv'][S]; bw = A['bw'][S]
    mo = {k[3:]: v[S] for k, v in A.items() if k.startswith('mo_')}
    nrm = smooth_normals_by_position(pos, vnormals(pos, tri))
    tan, tw = tangents(pos, nrm, uv, tri)
    print('body verts', len(pos), 'tris', len(tri), flush=True)
    img, nimg = bake(uv, tri, pos, nrm, tan, tw)
    reg = region(pos)
    off = cloth_offset(pos, reg)
    brow, beard, scalp, lip = face_masks(pos, nrm)
    ao = vertex_ao(pos, nrm, tri)
    print('ao done', ao.mean(), flush=True)
    # jersey UVs: torso wraps (front u=.25, back u=.75), v .25 (hem) .. 1 (collar); sleeves v 0..0.25
    hip = JP['thigh_L'][1]; neck_y = JP['neck'][1]; shx = JP['upper_arm_L'][0]
    x, y, z = pos[:, 0], pos[:, 1], pos[:, 2]
    uv2 = np.zeros((len(pos), 2))
    uv2[:, 0] = (0.25 - np.arctan2(x, z) / (2 * np.pi)) % 1.0
    uv2[:, 1] = 0.25 + 0.75 * np.clip((y - (hip + 0.13)) / (neck_y + 0.03 - hip - 0.13), 0, 1)
    arm = (np.abs(x) > shx - 0.02) & (y > JP['upper_arm_L'][1] - 0.1)
    uv2[arm, 0] = (np.arctan2(z[arm] - JP['upper_arm_L'][2], y[arm] - JP['upper_arm_L'][1]) / (2 * np.pi)) % 1.0
    uv2[arm, 1] = 0.25 * np.clip((np.abs(x[arm]) - shx + 0.02) / 0.2, 0, 1)
    posd = pos + nrm * off[:, None]
    boot = (reg == REG['boot']) | (reg == REG['sole'])
    nb = [[] for _ in range(len(pos))]
    for a, b, c in tri:
        nb[a] += [b, c]; nb[b] += [a, c]; nb[c] += [a, b]
    # coincident (seam) vertices move together
    _, grp = np.unique(np.round(pos * 1e5).astype(np.int64), axis=0, return_inverse=True); grp = grp.ravel()
    bi = np.where(boot & (pos[:, 1] < 0.09))[0]
    for _ in range(25):
        newp = posd.copy()
        for i in bi:
            if nb[i]: newp[i] = 0.4 * posd[i] + 0.6 * posd[nb[i]].mean(0)
        acc = np.zeros((grp.max() + 1, 3)); cnt = np.zeros(grp.max() + 1)
        np.add.at(acc, grp[bi], newp[bi]); np.add.at(cnt, grp[bi], 1)
        newp[bi] = acc[grp[bi]] / cnt[grp[bi], None]
        newp[bi, 1] = np.maximum(newp[bi, 1], 0.0)
        posd = newp
    nrm = smooth_normals_by_position(posd, vnormals(posd, tri)) * boot[:, None] + nrm * (~boot)[:, None]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    morph = mo
    parts = np.zeros(len(pos), np.uint8)
    bw_body = bw
    foot = ((reg == REG['boot']) | (reg == REG['sole'])) & (pos[:, 1] < 0.105)
    tri_main = tri[~np.all(foot[tri], 1)]
    V = [posd]; N = [nrm]; UV = [uv]; UV2 = [uv2]; BWl = [bw_body]; PT = [parts]; AO = [ao]; TANl = [tan]; TWl = [tw]
    MO = {k: [d] for k, d in morph.items()}; F = [tri_main]; SLOTS = [np.zeros(len(pos), np.uint8)]
    base = len(pos)
    # eyes (MakeHuman eye helpers), weighted to the head
    evidx, etidx, etri = build_geometry(EYE_F)
    epos = P0[evidx]
    enrm = vnormals(epos, etri)
    # eyes: normals point out of each eyeball centre
    for side_c in (EYE_L, EYE_R):
        sel = np.linalg.norm(epos - side_c, axis=1) < 0.03
        d = epos[sel] - epos[sel].mean(0); enrm[sel] = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    ebw = np.zeros((len(epos), len(BONES))); ebw[:, BI['head']] = 1
    # iris coordinates: planar projection around each eye's forward axis
    euv = np.zeros((len(epos), 2))
    for side_c in (EYE_L, EYE_R):
        sel = np.linalg.norm(epos - side_c, axis=1) < 0.03
        c = epos[sel].mean(0); rr = np.abs(epos[sel] - c).max()
        euv[sel] = 0.5 + (epos[sel][:, :2] - c[:2]) / (2 * rr) * 0.98
    V.append(epos); N.append(enrm); UV.append(euv); UV2.append(np.stack([(enrm[:, 2] + 1) / 2, np.zeros(len(epos))], 1)); BWl.append(ebw); PT.append(np.zeros(len(epos), np.uint8)); AO.append(np.ones(len(epos)))
    TANl.append(np.tile(np.array([1.0, 0, 0]), (len(epos), 1))); TWl.append(np.ones(len(epos)))
    for k in MO: MO[k].append(PM[k][evidx])
    F.append(etri + base); SLOTS.append(np.full(len(epos), 1, np.uint8)); base += len(epos)
    # boots
    tree = cKDTree(pos)
    for bv, bf, bn, bbw in boot_meshes(pos, reg):
        near = tree.query(bv)[1]
        V.append(bv); N.append(bn); UV.append(np.stack([bv[:, 1] / 0.2, (bv[:, 2] + 0.2) / 0.6], 1)); UV2.append(np.zeros((len(bv), 2)))
        BWl.append(bbw); PT.append(np.zeros(len(bv), np.uint8)); AO.append(np.ones(len(bv)))
        TANl.append(np.tile(np.array([1.0, 0, 0]), (len(bv), 1))); TWl.append(np.ones(len(bv)))
        for k in MO: MO[k].append(morph[k][near])
        F.append(bf + base); SLOTS.append(np.full(len(bv), 4, np.uint8)); base += len(bv)
    # hair and friends
    global WELD
    _, WELD = np.unique(np.round(pos * 1e5).astype(np.int64), axis=0, return_inverse=True); WELD = WELD.ravel()
    sh = shells(pos, nrm, tri, scalp, beard)
    PARTS = ['body', 'short', 'afro', 'medium', 'cap', 'beard']
    for name in PARTS[1:]:
        s = sh.get(name)
        if s is None: continue
        v, f, used = s
        n2 = len(used)
        # vertices: [outer..., inner...] both from `used`
        src = np.concatenate([used, used])
        V.append(v); N.append(np.vstack([nrm[used], nrm[used]])); UV.append(uv[src]); UV2.append(np.zeros((len(v), 2)))
        BWl.append(bw_body[src]); PT.append(np.full(len(v), PARTS.index(name), np.uint8)); AO.append(np.ones(len(v)))
        TANl.append(np.vstack([tan[used], tan[used]])); TWl.append(np.concatenate([tw[used], tw[used]]))
        for k in MO: MO[k].append(morph[k][src])
        F.append(f + base); SLOTS.append(np.full(len(v), 3 if name == 'cap' else 2, np.uint8)); base += len(v)
        print(name, len(v), len(f), flush=True)
    V = np.vstack(V); N = np.vstack(N); UV = np.vstack(UV); UV2 = np.vstack(UV2); BWa = np.vstack(BWl); PT = np.concatenate(PT); AOa = np.concatenate(AO)
    F = np.vstack(F); SL = np.concatenate(SLOTS); TANa = np.vstack(TANl); TWa = np.concatenate(TWl)
    MO = {k: np.vstack(v) for k, v in MO.items()}
    si, sw = top4(BWa)
    # ---- v3 packed per-vertex layout (see the header): si 5-bit idx, sw 3 weights, xpa part|kind|tansign|ao, tan int8 xyz
    n = len(V)
    v5 = si[:, 0].astype(np.int64) | si[:, 1] << 5 | si[:, 2] << 10 | si[:, 3] << 15
    sip = np.zeros((n, 3), np.uint8); sip[:, 0] = v5 & 255; sip[:, 1] = (v5 >> 8) & 255; sip[:, 2] = (v5 >> 16) & 255
    swp = np.ascontiguousarray(sw[:, :3])
    xpa = np.zeros((n, 2), np.uint8)
    xv = PT.astype(np.int64) | SL.astype(np.int64) << 4 | (TWa > 0).astype(np.int64) << 7 | np.round(np.clip(AOa, 0, 1) * 255).astype(np.int64) << 8
    xpa[:, 0] = xv & 255; xpa[:, 1] = (xv >> 8) & 255
    tanq = np.clip(np.round(TANa * 127), -127, 127).astype(np.int8)
    png = io.BytesIO(); Image.fromarray(img, 'RGBA').save(png, 'PNG', optimize=True)
    npng = io.BytesIO(); Image.fromarray(nimg, 'RGB').save(npng, 'PNG', optimize=True)
    print('mask png', len(png.getvalue()) // 1024, 'KB; normal png', len(npng.getvalue()) // 1024, 'KB')
    Image.fromarray(img, 'RGBA').save(os.path.join(HERE, 'mask_preview.png'))
    Image.fromarray(nimg, 'RGB').save(os.path.join(HERE, 'normal_preview.png'))
    mesh = {
        'count': int(n), 'tris': int(len(F)),
        'pos': b64(np.round(V * 10000).astype(np.int16)), 'nrm': b64(np.round(N * 127).astype(np.int8)),
        'uv': b64(np.round(np.clip(UV, 0, 1) * 65535).astype(np.uint16)), 'uv2': b64(np.round(np.clip(UV2, 0, 1) * 65535).astype(np.uint16)),
        'si': b64(sip), 'sw': b64(swp), 'xpa': b64(xpa), 'tan': b64(tanq),
        'idx': b64(F.astype(np.uint16 if n < 65536 else np.uint32)), 'idx32': bool(n >= 65536),
        'morphs': {k: sparse_morph(d) for k, d in MO.items()},
    }
    data = {
        'credits': 'Body: MakeHuman hm08 + targets (CC0). Animations: Quaternius Universal Animation Library (CC0).',
        'bones': SB, 'parent': PARENT, 'rest': REST, 'parts': PARTS, 'kinds': ['body', 'eye', 'hair', 'cap', 'boot'],
        'regions': REG, 'mask': 'data:image/png;base64,' + base64.b64encode(png.getvalue()).decode(),
        'norm': 'data:image/png;base64,' + base64.b64encode(npng.getvalue()).decode(),
        'eyes': [list(map(float, EYE_L)), list(map(float, EYE_R))], 'height': HEIGHT,
        'mesh': mesh, 'clips': {c: pack_clip(c) for c in CLIPS},
    }
    js = '// generated by tools/athlete/mh_build.py — do not edit\n(function (r) { r.Rugby = r.Rugby || {}; r.Rugby.ATHLETE = ' + json.dumps(data, separators=(',', ':')) + '; })(globalThis);\n'
    open(OUT, 'w').write(js)
    print('wrote', OUT, len(js) // 1024, 'KB', 'verts', n, 'tris', len(F))

if __name__ == '__main__':
    main()
