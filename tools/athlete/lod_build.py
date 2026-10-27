#!/usr/bin/env python3
"""Phone LOD for the athlete: decimates the mesh in src/data/athlete.js and writes src/data/athlete_lod.js.

    python3 tools/athlete/lod_build.py [target_tris]      (needs numpy)

Runs on the generated athlete.js (mh_build.py also calls it at the end), so it does not need the MakeHuman sources.
The hair shells that only some looks use (afro, medium, full beard) are dropped; 'short' and the scrum cap stay.
Simplification is a quadric-error half-edge collapse (Garland-Heckbert, vertex moves onto an existing neighbour), so every
surviving vertex is an original one and keeps its skin weights, UVs, kit UVs, part/kind/AO and morph deltas exactly.
UV-seam and open-edge vertices are pinned, so seams never crack. (pyfqmr, used by mh_build.py for the boots, moves
vertices to new positions and loses those attributes.) Same v3 packed layout as ATHLETE.mesh (si 5-bit bone indices,
sw 3 bytes, xpa part|kind|tangent-sign|ao, tan int8 xyz — see the mh_build.py header); loaded by Rugby.Athlete.lod().
"""
import base64, json, os, re, sys
import numpy as np
import heapq

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SRC = os.path.join(ROOT, 'src', 'data', 'athlete.js')
OUT = os.path.join(ROOT, 'src', 'data', 'athlete_lod.js')
KEEP_PARTS = (0, 1, 4)  # body, short hair, scrum cap


def unb64(s, dt):
    return np.frombuffer(base64.b64decode(s), dtype=dt)


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


def load(path=SRC):
    js = open(path).read()
    m = re.search(r'r\.Rugby\.ATHLETE = (\{.*\}); \}\)\(globalThis\);', js, re.S)
    return json.loads(m.group(1))


def qem(pos, tri, target, weights=None):
    """Half-edge collapse QEM. Returns (source vertex ids kept, faces indexing into them).
    Optional per-vertex `weights` scale the collapse cost of that vertex as a source, so
    regions that need density (face, hands) resist decimation without being pinned."""
    n = len(pos)
    faces = [list(f) for f in tri]
    alive = [True] * len(faces)
    vf = [set() for _ in range(n)]
    for fi, f in enumerate(faces):
        for v in f: vf[v].add(fi)
    # quadrics (area weighted face planes)
    Q = np.zeros((n, 4, 4))
    p0, p1, p2 = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    nr = np.cross(p1 - p0, p2 - p0); ar = np.linalg.norm(nr, axis=1); nr = nr / np.maximum(ar, 1e-12)[:, None]
    pl = np.concatenate([nr, -(nr * p0).sum(1, keepdims=True)], 1)
    K = pl[:, :, None] * pl[:, None, :] * ar[:, None, None]
    for k in range(3): np.add.at(Q, tri[:, k], K)
    # pinned: vertices on open edges (UV seams split the mesh, so these are the seams and the shell rims)
    ec = {}
    for a, b, c in tri:
        for x, y in ((a, b), (b, c), (c, a)):
            k = (x, y) if x < y else (y, x); ec[k] = ec.get(k, 0) + 1
    pinned = np.zeros(n, bool)
    for (x, y), k in ec.items():
        if k != 1: continue
        pinned[x] = pinned[y] = True
    ver = np.zeros(n, np.int64)
    P4 = np.concatenate([pos, np.ones((n, 1))], 1)

    def nbrs(v):
        s = set()
        for fi in vf[v]: s.update(faces[fi])
        s.discard(v); return s

    def cost(u, v):
        q = Q[u] + Q[v]; x = P4[v]
        # small length term keeps flat regions evenly tessellated
        c = float(x @ q @ x) + 1e-4 * float(((pos[u] - pos[v]) ** 2).sum())
        if weights is not None:
            c *= float(weights[u])
        return c

    heap = []
    def push(u):
        if pinned[u]: return
        for v in nbrs(u):
            heapq.heappush(heap, (cost(u, v), u, v, ver[u], ver[v]))
    for u in range(n):
        if vf[u]: push(u)
    nf = len(faces)
    while nf > target and heap:
        c, u, v, vu, vv = heapq.heappop(heap)
        if ver[u] != vu or ver[v] != vv or not vf[u] or not vf[v]: continue
        shared = [fi for fi in vf[u] if v in faces[fi]]
        if not shared: continue
        # link condition (keeps the surface manifold)
        if len(nbrs(u) & nbrs(v)) != len(shared): continue
        # no flipped or sliver faces around u
        ok = True
        for fi in vf[u]:
            if fi in shared: continue
            f = faces[fi]
            a, b, cc = (pos[x] for x in f)
            n0 = np.cross(b - a, cc - a)
            g = [v if x == u else x for x in f]
            a2, b2, c2 = (pos[x] for x in g)
            n1 = np.cross(b2 - a2, c2 - a2)
            l0, l1 = np.linalg.norm(n0), np.linalg.norm(n1)
            if l1 < 1e-12 or (n0 @ n1) < 0.35 * l0 * l1: ok = False; break
        if not ok: continue
        for fi in shared:
            alive[fi] = False; nf -= 1
            for x in faces[fi]: vf[x].discard(fi)
        for fi in list(vf[u]):
            faces[fi] = [v if x == u else x for x in faces[fi]]
            vf[v].add(fi)
        vf[u] = set()
        Q[v] += Q[u]
        ver[v] += 1; ver[u] += 1
        for w in nbrs(v): ver[w] += 1
        push(v)
        for w in nbrs(v): push(w)
    F = np.array([f for fi, f in enumerate(faces) if alive[fi]], np.int64)
    S, inv = np.unique(F, return_inverse=True)
    return S, inv.reshape(-1, 3)


def build(target=7600, src=SRC, out=OUT):
    D = load(src)
    m = D['mesh']
    n = m['count']
    pos = unb64(m['pos'], np.int16).reshape(n, 3).astype(np.float64) / 10000
    nrm = unb64(m['nrm'], np.int8).reshape(n, 3)
    uv = unb64(m['uv'], np.uint16).reshape(n, 2)
    uv2 = unb64(m['uv2'], np.uint16).reshape(n, 2)
    # v3 packed layout (see mh_build.py header): si 3x5-bit, sw 3 bytes (4th = 255-sum),
    # xpa = part(4b)|kind(3b)|tangent sign(1b)|ao(8b), tan = int8 xyz
    sib = unb64(m['si'], np.uint8).reshape(n, 3).astype(np.int64)
    v5 = sib[:, 0] | sib[:, 1] << 8 | sib[:, 2] << 16
    si = np.stack([(v5 >> 0) & 31, (v5 >> 5) & 31, (v5 >> 10) & 31, (v5 >> 15) & 31], 1).astype(np.uint8)
    sw = unb64(m['sw'], np.uint8).reshape(n, 3)
    xpa = unb64(m['xpa'], np.uint8).reshape(n, 2).astype(np.int64)
    xv = xpa[:, 0] | xpa[:, 1] << 8
    part = (xv & 15).astype(np.uint8)
    kind = ((xv >> 4) & 7).astype(np.uint8)
    tanw = ((xv >> 7) & 1).astype(np.int8)
    ao = (xv >> 8).astype(np.uint8)
    tan = unb64(m['tan'], np.int8).reshape(n, 3)
    idx = unb64(m['idx'], np.uint32 if m['idx32'] else np.uint16).reshape(-1, 3).astype(np.int64)
    morphs = {}
    for k, sp in m['morphs'].items():
        if 'i' in sp:   # sparse; dense morphs (african/asian) carry no index array
            ii = unb64(sp['i'], np.uint32 if n >= 65536 else np.uint16).astype(np.int64)
            dd = unb64(sp['d'], np.int16).reshape(-1, 3)
            full = np.zeros((n, 3), np.int16); full[ii] = dd
        elif sp.get('q8'):   # dense, quantised at 0.5 mm: upsample to the 0.1 mm int16 grid
            full = (unb64(sp['d'], np.int8).reshape(n, 3).astype(np.int16)) * 5
        else:
            full = unb64(sp['d'], np.int16).reshape(n, 3).copy()
        morphs[k] = full

    keep = np.isin(part, KEEP_PARTS)
    tri = idx[np.all(keep[idx], 1)]
    print('source', n, 'verts', len(idx), 'tris; kept', len(tri), 'tris', flush=True)

    S, Fo = qem(pos, tri, target)
    # (half-edge collapses keep every face's winding, so no fix-up is needed)
    nv = len(S)
    print('lod', nv, 'verts', len(Fo), 'tris', flush=True)

    def sparse(full):
        q = full[S]
        ii = np.where(np.abs(q).max(1) > 0)[0]
        if len(ii) == nv:   # dense on the LOD as well: 0.5 mm int8, no index (full arrays are 0.1 mm int16 units)
            return {'d': b64(np.round(q.astype(np.float64) / 5).astype(np.int8)), 'n': int(nv), 'q8': True}
        return {'i': b64(ii.astype(np.uint32 if nv >= 65536 else np.uint16)), 'd': b64(q[ii]), 'n': int(len(ii))}
    # re-pack the same v3 layout
    v5k = si[S, 0].astype(np.int64) | si[S, 1] << 5 | si[S, 2] << 10 | si[S, 3] << 15
    sip = np.zeros((nv, 3), np.uint8); sip[:, 0] = v5k & 255; sip[:, 1] = (v5k >> 8) & 255; sip[:, 2] = (v5k >> 16) & 255
    xvk = part[S].astype(np.int64) | kind[S] << 4 | (tanw[S] > 0) << 7 | ao[S] << 8
    xpap = np.zeros((nv, 2), np.uint8); xpap[:, 0] = xvk & 255; xpap[:, 1] = (xvk >> 8) & 255
    mesh = {
        'count': int(nv), 'tris': int(len(Fo)),
        'pos': b64(np.round(pos[S] * 10000).astype(np.int16)), 'nrm': b64(nrm[S]),
        'uv': b64(uv[S]), 'uv2': b64(uv2[S]), 'si': b64(sip), 'sw': b64(sw[S]),
        'xpa': b64(xpap), 'tan': b64(tan[S]),
        'idx': b64(Fo.astype(np.uint16 if nv < 65536 else np.uint32)), 'idx32': bool(nv >= 65536),
        'morphs': {k: sparse(v) for k, v in morphs.items()},
    }
    js = ('// generated by tools/athlete/lod_build.py from src/data/athlete.js — do not edit\n'
          '(function (r) { r.Rugby = r.Rugby || {}; r.Rugby.ATHLETE_LOD = ' + json.dumps({'mesh': mesh}, separators=(',', ':')) + '; })(globalThis);\n')
    open(out, 'w').write(js)
    print('wrote', out, len(js) // 1024, 'KB')


if __name__ == '__main__':
    build(int(sys.argv[1]) if len(sys.argv) > 1 else 7600)
