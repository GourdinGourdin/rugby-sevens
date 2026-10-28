"""Build src/data/athlete.js — the rugby player model used by the match, the pub mini-game and card portraits.

  python3 tools/athlete/mh_build.py [makehuman/data dir] [UAL gltf]

* Body, face, eyes: MakeHuman hm08 base mesh + modelling targets (CC0) — github.com/makehumancommunity/makehuman
* Skeleton + motion capture: Quaternius Universal Animation Library, standard (CC0) — github.com/J-Ponzo/gltf-universal-animation-library
The mesh is posed from MakeHuman's A-pose into the library's T-pose, its skin weights are mapped onto the
library's 23 deforming bones, and kit regions / eyebrows / stubble are baked into a mask texture in the mesh UVs.
Needs numpy, scipy, pillow.
"""
import sys, os, json, base64, io, math
import numpy as np
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial import cKDTree
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from mh import MH, tris
from gltf_anim import GLTF

MH_DIR = sys.argv[1] if len(sys.argv) > 1 else '/home/user/assets-src/mh/makehuman/data'
UAL = sys.argv[2] if len(sys.argv) > 2 else '/home/user/assets-src/gltf-universal-animation-library/glTF/AnimationLibrary_Godot_Standard.gltf'
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'data', 'athlete.js')
HEIGHT = 1.86          # metres, top of the head (back-row build)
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
    # prop build: weight goes on as mass (barrel chest, belly, thick neck and thighs), the bodybuilder definition comes off.
    # The old recipe (maxmuscle-maxweight + torso-scale-horiz) blew the pecs and deltoids up into a cartoon; the runtime
    # also drives this morph NEGATIVE for lean backs (src/athlete3d.js setLook), so keep it roughly linear and symmetric.
    'heavy': {T + 'universal-male-young-averagemuscle-maxweight.target': 0.55, T + 'universal-male-young-maxmuscle-maxweight.target': 0.15,
              T + 'universal-male-young-maxmuscle-averageweight.target': -0.7,
              'torso/torso-muscle-pectoral-decr.target': 0.35, 'torso/torso-scale-depth-incr.target': 0.35, 'torso/torso-vshape-decr.target': 0.25,
              'neck/neck-scale-horiz-incr.target': 0.35, 'neck/neck-scale-depth-incr.target': 0.25, 'stomach/stomach-pregnant-incr.target': 0.3,
              'armslegs/l-upperleg-fat-incr.target': 0.3, 'armslegs/r-upperleg-fat-incr.target': 0.3},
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

# ethnicity morphs act on the head and face only: MakeHuman's ethnic macros also rescale the whole body (the asian
# macro shrank the player ~6 % with a full-size head, so wings read as children). Builds come from the 'heavy' morph.
_wv = np.clip((P0[:, 1] - (JP['neck'][1] - 0.03)) / (JP['head'][1] - JP['neck'][1] + 0.03), 0, 1)
_wv = _wv * _wv * (3 - 2 * _wv)
_head = (P0[:, 1] > JP['head'][1]) & (np.abs(P0[:, 0]) < 0.12)
for _k in ('african', 'asian'):
    # keep the face shape, drop the whole-head shift (the head sank into the neck once the body stopped shrinking)
    PM[_k] = (PM[_k] - PM[_k][_head].mean(0)) * _wv[:, None]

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
_ev = np.array(sorted({i for f in EYE_F for i in M.faces[f]}))
EYE_RAD = float(np.median(np.minimum(np.linalg.norm(P0[_ev] - EYE_L, axis=1), np.linalg.norm(P0[_ev] - EYE_R, axis=1))))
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
    # soft-edged zones (hard boolean zones printed a visible line across the cheeks and forehead)
    sm = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
    cheek_y = -0.035 - 0.012 * np.clip(ax / io - 1.1, 0, 1)
    cheek = sm((cheek_y - y) / 0.014)
    jaw = cheek * sm((y + 0.135) / 0.012) * sm((z + 0.07) / 0.015)
    neck = sm((-0.13 - y) / 0.01) * sm((y + 0.17) / 0.02) * sm((z + 0.02) / 0.015) * sm((0.06 - z) / 0.015)
    beard = np.maximum(jaw, neck)
    mouth = (np.abs(y + 0.075) < 0.012) & (ax < 0.026) & (z > 0.0)
    beard[mouth] *= 0.15
    # scalp: above a hairline that sweeps from the forehead back over the ears to the nape
    hl = 0.055 - 0.07 * np.clip((-z + 0.0) / 0.1, 0, 1) - 0.015 * np.clip((ax - 0.045) / 0.03, 0, 1)
    ear = (ax > 0.06) & (y < 0.03) & (y > -0.06) & (np.abs(z + 0.075) < 0.04)
    scalp = (y > hl) & ~ear & (p[:, 1] > JP['neck'][1] + 0.03)
    scalp = scalp.astype(float) * np.clip((y - hl) / 0.014, 0, 1)
    lip = (np.abs(y + 0.073) < 0.0125) & (ax < 0.027 - 0.4 * np.abs(y + 0.073)) & (z > 0.03) & front
    return brow, beard, scalp, lip

# ---------------------------------------------------------------- geometry with UV seams split
def build_geometry(face_ids, positions, normals_from=None):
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

# ---------------------------------------------------------------- mask texture bake (in MakeHuman UV space)
TEX = 1024
def bake(vidx, tidx, tri, pos, nrm):
    uv = M.vt[tidx]
    img = np.zeros((TEX, TEX, 4), np.uint8)
    region_v = region(pos)
    brow, beard, scalp, lip = face_masks(pos, nrm)
    # rasterise each triangle in UV space, interpolating the 3D position, then classify per texel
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
        e = -1.5 / max(1.0, math.sqrt(abs(d)))  # a little dilation to avoid seam gaps
        ins = (l1 >= e) & (l2 >= e) & (l3 >= e)
        if not ins.any(): continue
        L = np.stack([l1[ins], l2[ins], l3[ins]], 1)
        p = L @ np.stack([pos[a], pos[b], pos[c]])
        nn = L @ np.stack([nrm[a], nrm[b], nrm[c]])
        P.append(np.stack([xs[ins], ys[ins]], 1).astype(int)); Q.append((p, nn))
    xy = np.vstack(P); pp = np.vstack([q[0] for q in Q]); nn = np.vstack([q[1] for q in Q])
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    r = region(pp); br, bd, sc, lp = face_masks(pp, nn)
    r = np.where((r == REG['skin']) & (lp > 0), REG['lip'], r)
    row = TEX - 1 - xy[:, 1]   # image rows go down, v goes up
    img[row, xy[:, 0], 0] = r * 32 + 16
    img[row, xy[:, 0], 1] = np.clip(br * 255, 0, 255)
    img[row, xy[:, 0], 2] = np.clip(bd * 255, 0, 255)
    img[row, xy[:, 0], 3] = np.clip(sc * 255, 0, 255)
    # soften the face masks a little in texture space (no stair-stepped hairline / beard edge)
    from scipy.ndimage import gaussian_filter
    filled = img[:, :, 0] > 0
    fw = gaussian_filter(filled.astype(float), 1.6)
    for ch in (1, 2, 3):
        blurred = gaussian_filter(img[:, :, ch].astype(float) * filled, 1.6) / np.maximum(fw, 1e-3)
        img[:, :, ch] = np.where(filled, np.clip(np.round(blurred), 0, 255), img[:, :, ch]).astype(np.uint8)
    # pad: grow filled texels into empty ones (prevents dark seams with mipmaps)
    for _ in range(4):
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1); shf = np.roll(np.roll(filled, dy, 0), dx, 1)
            take = ~filled & shf
            img[take] = sh[take]; filled |= take
    return img, (row, xy[:, 0], pp, nn, r)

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
        sm = pyfqmr.Simplify(); sm.setMesh(v, f); sm.simplify_mesh(target_count=1400, aggressiveness=5, verbose=0)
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
        cover = np.concatenate([taper, np.zeros(len(used))])   # 0 at the rim -> 1 inside: the shader feathers the edge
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
        return v, f, used, cover
    y = pos[:, 1] - EYE_C[1]; z = pos[:, 2] - EYE_C[2]
    # neighbour lists on the welded mesh (UV-seam duplicates share values), for smoothing the coverage fields
    nW = WELD.max() + 1
    e = np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    ew = np.unique(np.sort(WELD[e], 1), axis=0)
    def smooth(fv, it):
        fw = np.zeros(nW); cnt = np.zeros(nW); np.add.at(fw, WELD, fv); np.add.at(cnt, WELD, 1); fw /= np.maximum(cnt, 1)
        for _ in range(it):
            acc = fw.copy(); c = np.ones(nW)
            np.add.at(acc, ew[:, 0], fw[ew[:, 1]]); np.add.at(acc, ew[:, 1], fw[ew[:, 0]])
            np.add.at(c, ew[:, 0], 1); np.add.at(c, ew[:, 1], 1)
            fw = acc / c
        return fw[WELD]
    def conform(fv, thick, under=0.0025):
        """A shell over every head triangle the coverage field touches, pushed OUT by thick*f and tucked UNDER the skin
        where f -> 0: the visible rim is the shell/skin intersection, interpolated inside triangles, instead of a
        stair-stepped strip along triangle edges (the jagged 'helmet' hairline)."""
        head = pos[:, 1] > JP['neck'][1] + 0.01
        fv = np.where(head, np.clip(fv, 0, 1), 0)
        selt = tri[np.any(fv[tri] > 1e-3, 1) & np.all(head[tri], 1)]
        used = np.unique(selt); remap = -np.ones(len(pos), int); remap[used] = np.arange(len(used))
        fu = fv[used]
        v = pos[used] + nrm[used] * (thick(pos[used]) * fu - under * (1 - fu))[:, None]
        return v, remap[selt], used, fu
    scalp = smooth(mask_scalp, 2)
    # short afro / high-top: rounded, a little fuller on the crown, matte coils in the shader
    out['afro'] = conform(scalp, lambda p: 0.006 + 0.022 * np.clip((p[:, 1] - EYE_C[1] + 0.01) / 0.11, 0, 1) ** 0.7)
    ear = ((np.abs(pos[:, 0] - EYE_C[0]) > 0.055) & (y > -0.06) & (y < 0.06) & (z < -0.02) & (pos[:, 1] > JP['neck'][1] + 0.05)).astype(float)
    capf = smooth(np.clip(np.maximum(mask_scalp * 1.5, ear), 0, 1), 3)
    capf = np.clip((capf - 0.08) / 0.4, 0, 1)
    out['cap'] = conform(capf, lambda p: np.full(len(p), 0.013))
    out['beard'] = shell(mask_beard > 0.5, lambda p: np.full(len(p), 0.0035), 'beard', 0.014)
    return out

# ---------------------------------------------------------------- MakeHuman system-asset proxies (CC0): hair, eyebrows, eyelashes
# Fetched from the MakeHuman 1.1 asset server (download.tuxfamily.org/makehuman/assets/1.1/base/...) into ASSETS.
# Each .mhclo vertex is a barycentric blend of three base-mesh vertices plus an offset scaled by head measurements, so the
# proxies follow our posed, scaled body (and its morphs and skin weights) exactly.
ASSETS = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '.claude', 'assets-src', 'mh-assets')
# name: (obj, mhclo, texture, part, type, atlas slot x, y, w, h in px of the 1024 atlas, top-left origin)
PROXIES = {
    'short02': ('hair/short02/short02.obj', 'hair/short02/short02.mhclo', 'hair/short02/short02_diffuse.png', 'short', 0.0, (0, 0, 512, 512)),
    'short04': ('hair/short04/short04.obj', 'hair/short04/short04.mhclo', 'hair/short04/short04_diffuse.png', 'medium', 0.0, (512, 0, 512, 512)),
    # afro01 was tried and dropped: a glossy cap plus curl cards that read as a striped helmet; the afro is a conform shell
    'eyebrow001': ('eyebrows/eyebrow001/eyebrow001.obj', 'eyebrows/eyebrow001/eyebrow001.mhclo', 'eyebrows/eyebrow001/eyebrow001.png', 'body', 0.5, (512, 512, 256, 256)),
    'eyelashes01': ('eyelashes/eyelashes01/eyelashes01.obj', 'eyelashes/eyelashes01/eyelashes01.mhclo', 'eyelashes/eyelashes01/eyelashes01.png', 'body', 1.0, (768, 512, 256, 256)),
}
ATLAS = 1024

def read_obj(path):
    V, VT, F, FT = [], [], [], []
    for line in open(path):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('vt '): VT.append([float(x) for x in line.split()[1:3]])
        elif line.startswith('f '):
            c = [p.split('/') for p in line.split()[1:]]
            F.append([int(p[0]) - 1 for p in c]); FT.append([int(p[1]) - 1 for p in c])
    return np.array(V), np.array(VT), F, FT

def read_mhclo(path):
    refs, w, d, sc, inv = [], [], [], {}, False
    for line in open(path):
        s = line.split()
        if not s or s[0].startswith('#'): continue
        if s[0] in ('x_scale', 'y_scale', 'z_scale'): sc[s[0][0]] = (int(s[1]), int(s[2]), float(s[3])); continue
        if s[0] == 'delete_verts': raise ValueError('delete_verts not supported: ' + path)
        if s[0] == 'verts': inv = True; continue
        try: nums = [float(x) for x in s]
        except ValueError: continue
        if not inv: continue
        if len(nums) == 1: refs.append([int(nums[0])] * 3); w.append([1.0, 0, 0]); d.append([0, 0, 0])
        elif len(nums) == 9: refs.append([int(x) for x in nums[:3]]); w.append(nums[3:6]); d.append(nums[6:9])
    return np.array(refs), np.array(w), np.array(d), sc

def proxies(BWfull):
    """-> list of (name, part, type, pos, nrm, uv, uv2, bw, morph{k: d}, tri)"""
    out = []
    for name, (objf, clof, _tex, part, typ, slot) in PROXIES.items():
        pv, vt, F, FT = read_obj(os.path.join(ASSETS, objf))
        refs, w, d, sc = read_mhclo(os.path.join(ASSETS, clof))
        assert len(refs) == len(pv), (name, len(refs), len(pv))
        S = np.array([abs(P0[sc[a][0], i] - P0[sc[a][1], i]) / sc[a][2] for i, a in enumerate('xyz')])
        pos = (P0[refs] * w[:, :, None]).sum(1) + d * S
        bw = (BWfull[refs] * w[:, :, None]).sum(1)
        mo = {k: (PM[k][refs] * w[:, :, None]).sum(1) for k in PM}
        # split UV seams, triangulate, and add a back-facing copy (fringe cards are seen from both sides)
        keys, ov, ot, corners = {}, [], [], []
        for f, ft in zip(F, FT):
            c = []
            for vi, ti in zip(f, ft):
                k = (vi, ti)
                if k not in keys: keys[k] = len(ov); ov.append(vi); ot.append(ti)
                c.append(keys[k])
            corners.append(c)
        tri = np.array(tris(corners)); ov = np.array(ov); ot = np.array(ot)
        P = pos[ov]
        N = smooth_normals_by_position(P, vnormals(P, tri))
        x, y, ww, hh = slot
        uv = np.stack([(x + vt[ot, 0] * ww) / ATLAS, 1 - (y + (1 - vt[ot, 1]) * hh) / ATLAS], 1)
        # inset a half texel so bilinear taps never reach the neighbouring atlas slot
        uv[:, 0] = np.clip(uv[:, 0], (x + 1) / ATLAS, (x + ww - 1) / ATLAS); uv[:, 1] = np.clip(uv[:, 1], 1 - (y + hh - 1) / ATLAS, 1 - (y + 1) / ATLAS)
        n = len(ov)
        P2 = np.vstack([P, P]); N2 = np.vstack([N, -N]); UV = np.vstack([uv, uv])
        T2 = np.vstack([tri, tri[:, ::-1] + n])
        UV2 = np.tile([1.0, typ], (2 * n, 1))
        BW2 = np.vstack([bw[ov], bw[ov]])
        MO2 = {k: np.vstack([m[ov], m[ov]]) for k, m in mo.items()}
        out.append((name, part, typ, P2, N2, UV, UV2, BW2, MO2, T2))
        print('proxy', name, 'verts', 2 * n, 'tris', len(T2), flush=True)
    return out

def hair_atlas():
    """1024 atlas, JPEG without chroma subsampling: R = strand luminance (mean 0.5 over the opaque area, tinted by the
    hair colour in the shader), G = alpha (coverage), B = R. Transparent texels get their neighbours' luminance so the mips
    don't bleed a dark or white halo into the fringe."""
    from scipy.ndimage import gaussian_filter
    L = np.full((ATLAS, ATLAS), 0.5); A = np.zeros((ATLAS, ATLAS))
    for name, (_o, _c, texf, _p, typ, (x, y, ww, hh)) in PROXIES.items():
        im = np.asarray(Image.open(os.path.join(ASSETS, texf)).convert('RGBA')).astype(np.float64) / 255
        a = im[:, :, 3]; rgb = im[:, :, :3] ** 2.2
        # premultiplied resize keeps the fringe colour honest
        pre = np.dstack([rgb * a[:, :, None], a])
        small = np.stack([np.asarray(Image.fromarray(pre[:, :, c].astype(np.float32), 'F').resize((ww, hh), Image.BILINEAR if ww >= im.shape[1] else Image.BOX)) for c in range(4)], -1)
        sa = np.clip(small[:, :, 3], 0, 1)
        lum = (small[:, :, :3] @ np.array([0.2126, 0.7152, 0.0722])) / np.maximum(sa, 1e-4)
        lum = lum ** (1 / 2.2)
        op = sa > 0.6
        lum = lum / max(lum[op].mean(), 1e-3) * 0.5 if op.any() else lum
        # bleed the luminance into transparent texels (normalised blur)
        wgt = gaussian_filter(sa, 4); fill = gaussian_filter(lum * sa, 4) / np.maximum(wgt, 1e-4)
        lum = np.where(sa > 0.05, lum, np.where(wgt > 1e-3, fill, 0.5))
        L[y:y + hh, x:x + ww] = np.clip(lum, 0, 1); A[y:y + hh, x:x + ww] = sa
    rgb = np.dstack([L, A, L])
    buf = io.BytesIO(); Image.fromarray(np.round(rgb * 255).astype(np.uint8)).save(buf, 'JPEG', quality=90, subsampling=0)
    Image.fromarray(np.round(rgb * 255).astype(np.uint8)).save(os.path.join(os.path.dirname(__file__), 'hair_preview.png'))
    return buf.getvalue()

def detail_maps(info):
    """Skin detail from MakeHuman's CC0 young male skins (same UV layout as the body): the light skin divided by its
    mean colour gives a ratio map (redder face and hands, lip colour, nostrils, eyelid creases, knuckles, scalp shadow)
    that the shader multiplies onto any skin tone; the dark skin's luminance ratio (lighter palms and soles) goes in a
    second, low-res map. Both are mid/low frequency and mip-mapped, so they hold at broadcast distance. Lash lines and
    lid shadows are painted on top from the eye geometry."""
    from scipy.ndimage import gaussian_filter
    row, col, pp, nn, r = info
    cover = np.zeros((TEX, TEX), bool); cover[row, col] = True
    reg = np.full((TEX, TEX), 255, np.uint8); reg[row, col] = r
    def load(f):
        im = Image.open(os.path.join(ASSETS, 'skins', 'textures', f)).convert('RGB').resize((TEX, TEX), Image.LANCZOS)
        return (np.asarray(im).astype(np.float64) / 255) ** 2.2
    Lt, Dt = load('young_lightskinned_male_diffuse.png'), load('young_darkskinned_male_diffuse.png')
    skin = cover & ((reg == REG['skin']) | (reg == REG['lip']))
    # normalise on the face (cheeks, nose, forehead below the hairline): the player's skin tone IS his face colour
    P3 = np.zeros((TEX, TEX, 3)); P3[row, col] = pp
    N3 = np.zeros((TEX, TEX, 3)); N3[row, col] = nn
    # (the normal test keeps out the mouth-interior islands, which sit at face positions behind the lips)
    face = skin & (reg == REG['skin']) & (N3[:, :, 2] > 0.5) & (P3[:, :, 2] > EYE_C[2] - 0.01) & (P3[:, :, 1] < EYE_C[1] + 0.035) & (P3[:, :, 1] > EYE_C[1] - 0.09) & (np.abs(P3[:, :, 0]) < 0.055)
    rat = Lt / np.median(Lt[face], 0)
    lum = lambda a: a @ np.array([0.2126, 0.7152, 0.0722])
    ratD = lum(Dt) / np.median(lum(Dt[skin & (P3[:, :, 1] < JP['neck'][1])]))
    # the dark skin has painted hair on the head: use the light skin's luminance there
    ypos = P3[:, :, 1]
    head = cover & (ypos > JP['neck'][1] + 0.01)
    ratD[head] = lum(rat)[head]
    # soften the very fine content (pores at 2 texels shimmer under minification), keep the features
    rat = gaussian_filter(rat, (0.7, 0.7, 0))
    # lash line + lid shadow: skin texels hugging an eyeball
    shade = np.ones((TEX, TEX))
    p = pp
    for c in (EYE_L, EYE_R):
        dc = np.linalg.norm(p - c, axis=1)
        R0 = EYE_RAD
        front = (p[:, 2] - c[2]) > 0.002
        m = np.clip(1 - (dc - R0) / 0.0035, 0, 1) * front
        up = np.clip((p[:, 1] - c[1] + 0.002) / 0.004, 0, 1)
        k = 1 - m * (0.08 + 0.32 * up)   # upper lash line, a lighter one under the eye
        cur = shade[row, col]; shade[row, col] = np.minimum(cur, k)
        # upper-lid crease shadow: a soft band above the eye
        band = np.clip(1 - np.abs(dc - R0 - 0.007) / 0.004, 0, 1) * front * np.clip((p[:, 1] - c[1] - 0.003) / 0.004, 0, 1)
        shade[row, col] = np.minimum(shade[row, col], 1 - 0.18 * band)
    shade = gaussian_filter(shade, 0.6)
    rat = rat * shade[:, :, None]
    # neutral outside the islands (and a little dilation so mips at island edges don't drag in grey)
    rat[~cover] = 1.0; ratD[~cover] = 1.0
    enc = np.sqrt(np.clip(rat * 0.5, 0, 1))   # stored sqrt-encoded for precision in the darks; the shader squares it back
    b1 = io.BytesIO(); Image.fromarray(np.round(enc * 255).astype(np.uint8)).save(b1, 'JPEG', quality=88, subsampling=0)
    Image.fromarray(np.round(enc * 255).astype(np.uint8)).save(os.path.join(os.path.dirname(__file__), 'detail_preview.png'))
    d2 = Image.fromarray(np.round(np.clip(ratD * 0.5, 0, 1) * 255).astype(np.uint8)).resize((TEX // 2, TEX // 2), Image.BOX)
    b2 = io.BytesIO(); d2.save(b2, 'JPEG', quality=88)
    return b1.getvalue(), b2.getvalue()

# ---------------------------------------------------------------- clips
CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Push_Loop',
         'Hit_Chest', 'Hit_Head', 'Death01', 'Dance_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Punch_Jab', 'Punch_Cross', 'Roll',
         'Idle_Talking_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'PickUp_Table', 'Interact', 'Spell_Simple_Shoot', 'Walk_Formal_Loop',
         'Driving_Loop', 'Pistol_Idle_Loop', 'Sword_Idle', 'Idle_Torch_Loop', 'Swim_Fwd_Loop', 'Swim_Idle_Loop', 'Fixing_Kneeling', 'Spell_Simple_Idle_Loop', 'Pistol_Aim_Neutral', 'Sword_Attack']
def b64(a): return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def sparse_morph(d):
    q = np.round(d * 10000).astype(np.int16)
    idx = np.where(np.abs(q).max(1) > 0)[0]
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
    vidx, tidx, tri = build_geometry(BODY_F, P0)
    pos = P0[vidx]
    nrm = smooth_normals_by_position(pos, vnormals(pos, tri))
    print('body verts', len(pos), 'tris', len(tri), flush=True)
    img, texinfo = bake(vidx, tidx, tri, pos, nrm)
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
    morph = {k: d[vidx] for k, d in PM.items()}
    parts = np.zeros(len(pos), np.uint8)
    bw = BW[vidx]
    foot = ((reg == REG['boot']) | (reg == REG['sole'])) & (pos[:, 1] < 0.105)
    tri_main = tri[~np.all(foot[tri], 1)]
    V = [posd]; N = [nrm]; UV = [M.vt[tidx]]; UV2 = [uv2]; BWl = [bw]; PT = [parts]; AO = [ao]; MO = {k: [d] for k, d in morph.items()}; F = [tri_main]; SLOTS = [np.zeros(len(pos), np.uint8)]
    base = len(pos)
    # eyes (MakeHuman eye helpers), weighted to the head
    evidx, etidx, etri = build_geometry(EYE_F, P0)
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
    for k in MO: MO[k].append(PM[k][evidx])
    F.append(etri + base); SLOTS.append(np.full(len(epos), 1, np.uint8)); base += len(epos)
    # boots
    tree = cKDTree(pos)
    for bv, bf, bn, bbw in boot_meshes(pos, reg):
        near = tree.query(bv)[1]
        V.append(bv); N.append(bn); UV.append(np.stack([bv[:, 1] / 0.2, (bv[:, 2] + 0.2) / 0.6], 1)); UV2.append(np.zeros((len(bv), 2)))
        BWl.append(bbw); PT.append(np.zeros(len(bv), np.uint8)); AO.append(np.ones(len(bv)))
        for k in MO: MO[k].append(morph[k][near])
        F.append(bf + base); SLOTS.append(np.full(len(bv), 4, np.uint8)); base += len(bv)
    # hair and friends
    global WELD
    _, WELD = np.unique(np.round(pos * 1e5).astype(np.int64), axis=0, return_inverse=True); WELD = WELD.ravel()
    sh = shells(pos, nrm, tri, scalp, beard)
    PARTS = ['body', 'short', 'afro', 'medium', 'cap', 'beard']
    for name in ('afro', 'cap', 'beard'):
        s = sh.get(name)
        if s is None: continue
        v, f, used, cover = s
        # vertices: [outer..., inner...] both from `used` (rim-strip shells) or just the outer ones (conform shells)
        src = np.concatenate([used, used]) if len(v) == 2 * len(used) else used
        V.append(v); N.append(nrm[src]); UV.append(M.vt[tidx][src])
        # uv2 = (edge coverage, type): 0.25 beard, 0.15 afro, cap 0 — the shader blends the shell into the skin by coverage
        UV2.append(np.stack([cover, np.full(len(v), 0.25 if name == 'beard' else 0.15)], 1) if name != 'cap' else np.stack([cover, np.zeros(len(v))], 1))
        BWl.append(bw[src]); PT.append(np.full(len(v), PARTS.index(name), np.uint8)); AO.append(np.ones(len(v)))
        for k in MO: MO[k].append(morph[k][src])
        F.append(f + base); SLOTS.append(np.full(len(v), 3 if name == 'cap' else 2, np.uint8)); base += len(v)
        print(name, len(v), len(f), flush=True)
    # scalp hair, eyebrows, eyelashes: fitted MakeHuman proxies (alpha-textured cards from the hair atlas)
    for name, part, typ, pv, pn, puv, puv2, pbw, pmo, ptri in proxies(BW):
        V.append(pv); N.append(pn); UV.append(puv); UV2.append(puv2); BWl.append(pbw)
        PT.append(np.full(len(pv), PARTS.index(part), np.uint8)); AO.append(np.ones(len(pv)))
        for k in MO: MO[k].append(pmo[k])
        F.append(ptri + base); SLOTS.append(np.full(len(pv), 2, np.uint8)); base += len(pv)
    V = np.vstack(V); N = np.vstack(N); UV = np.vstack(UV); UV2 = np.vstack(UV2); BWa = np.vstack(BWl); PT = np.concatenate(PT); AOa = np.concatenate(AO); F = np.vstack(F); SL = np.concatenate(SLOTS)
    MO = {k: np.vstack(v) for k, v in MO.items()}
    si, sw = top4(BWa)
    png = io.BytesIO(); Image.fromarray(img, 'RGBA').save(png, 'PNG', optimize=True)
    print('mask png', len(png.getvalue()) // 1024, 'KB')
    Image.fromarray(img, 'RGBA').save(os.path.join(os.path.dirname(__file__), 'mask_preview.png'))
    hair_jpg = hair_atlas(); det_jpg, det2_jpg = detail_maps(texinfo)
    print('hair atlas', len(hair_jpg) // 1024, 'KB, detail', len(det_jpg) // 1024, '+', len(det2_jpg) // 1024, 'KB', flush=True)
    mesh = {
        'count': int(len(V)), 'tris': int(len(F)),
        'pos': b64(np.round(V * 10000).astype(np.int16)), 'nrm': b64(np.round(N * 127).astype(np.int8)),
        'uv': b64(np.round(np.clip(UV, 0, 1) * 65535).astype(np.uint16)), 'uv2': b64(np.round(np.clip(UV2, 0, 1) * 65535).astype(np.uint16)),
        'si': b64(si), 'sw': b64(sw), 'part': b64(PT), 'kind': b64(SL), 'ao': b64(np.round(np.clip(AOa, 0, 1) * 255).astype(np.uint8)),
        'idx': b64(F.astype(np.uint16 if len(V) < 65536 else np.uint32)), 'idx32': bool(len(V) >= 65536),
        'morphs': {k: sparse_morph(d) for k, d in MO.items()},
    }
    data = {
        'credits': 'Body, skin detail, hair, eyebrows, eyelashes: MakeHuman hm08 + system assets (CC0). Animations: Quaternius Universal Animation Library (CC0).',
        'bones': SB, 'parent': PARENT, 'rest': REST, 'parts': PARTS, 'kinds': ['body', 'eye', 'hair', 'cap', 'boot'],
        'regions': REG, 'mask': 'data:image/png;base64,' + base64.b64encode(png.getvalue()).decode(),
        'detail': 'data:image/jpeg;base64,' + base64.b64encode(det_jpg).decode(), 'detail2': 'data:image/jpeg;base64,' + base64.b64encode(det2_jpg).decode(),
        'hair': 'data:image/jpeg;base64,' + base64.b64encode(hair_jpg).decode(), 'eyeRadius': EYE_RAD,
        'eyes': [list(map(float, EYE_L)), list(map(float, EYE_R))], 'height': HEIGHT,
        'mesh': mesh, 'clips': {c: pack_clip(c) for c in CLIPS},
    }
    js = '// generated by tools/athlete/mh_build.py — do not edit\n(function (r) { r.Rugby = r.Rugby || {}; r.Rugby.ATHLETE = ' + json.dumps(data, separators=(',', ':')) + '; })(globalThis);\n'
    open(OUT, 'w').write(js)
    print('wrote', OUT, len(js) // 1024, 'KB', 'verts', len(V), 'tris', len(F))

if __name__ == '__main__':
    main()
