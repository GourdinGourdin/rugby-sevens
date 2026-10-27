#!/usr/bin/env python3
"""Phone LOD for the athlete: decimates the mesh in src/data/athlete.js and writes src/data/athlete_lod.js.

    python3 tools/athlete/lod_build.py [target_tris]      (needs numpy)

Runs on the generated athlete.js (mh_build.py also calls it at the end), so it does not need the MakeHuman sources.
The hair shells that only some looks use (afro, medium, full beard) are dropped; 'short' and the scrum cap stay.
Simplification is a quadric-error half-edge collapse (Garland-Heckbert, vertex moves onto an existing neighbour), so every
surviving vertex is an original one and keeps its skin weights, UVs, kit UVs, part/kind/AO and morph deltas exactly.
UV-seam and open-edge vertices are pinned, so seams never crack. (pyfqmr, used by mh_build.py for the boots, moves
vertices to new positions and loses those attributes.) Same layout as ATHLETE.mesh; loaded by Rugby.Athlete.lod().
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


def qem(pos, tri, target):
    """Half-edge collapse QEM. Returns (source vertex ids kept, faces indexing into them)."""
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
        return float(x @ q @ x) + 1e-4 * float(((pos[u] - pos[v]) ** 2).sum())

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
    si = unb64(m['si'], np.uint8).reshape(n, 4)
    sw = unb64(m['sw'], np.uint8).reshape(n, 4)
    part = unb64(m['part'], np.uint8)
    kind = unb64(m['kind'], np.uint8)
    ao = unb64(m['ao'], np.uint8)
    idx = unb64(m['idx'], np.uint32 if m['idx32'] else np.uint16).reshape(-1, 3).astype(np.int64)
    morphs = {}
    for k, sp in m['morphs'].items():
        ii = unb64(sp['i'], np.uint32 if n >= 65536 else np.uint16).astype(np.int64)
        dd = unb64(sp['d'], np.int16).reshape(-1, 3)
        full = np.zeros((n, 3), np.int16); full[ii] = dd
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
        return {'i': b64(ii.astype(np.uint32 if nv >= 65536 else np.uint16)), 'd': b64(q[ii]), 'n': int(len(ii))}
    mesh = {
        'count': int(nv), 'tris': int(len(Fo)),
        'pos': b64(np.round(pos[S] * 10000).astype(np.int16)), 'nrm': b64(nrm[S]),
        'uv': b64(uv[S]), 'uv2': b64(uv2[S]), 'si': b64(si[S]), 'sw': b64(sw[S]),
        'part': b64(part[S]), 'kind': b64(kind[S]), 'ao': b64(ao[S]),
        'idx': b64(Fo.astype(np.uint16 if nv < 65536 else np.uint32)), 'idx32': bool(nv >= 65536),
        'morphs': {k: sparse(v) for k, v in morphs.items()},
    }
    js = ('// generated by tools/athlete/lod_build.py from src/data/athlete.js — do not edit\n'
          '(function (r) { r.Rugby = r.Rugby || {}; r.Rugby.ATHLETE_LOD = ' + json.dumps({'mesh': mesh}, separators=(',', ':')) + '; })(globalThis);\n')
    open(out, 'w').write(js)
    print('wrote', out, len(js) // 1024, 'KB')


if __name__ == '__main__':
    build(int(sys.argv[1]) if len(sys.argv) > 1 else 7600)
