"""MakeHuman (CC0) base mesh helpers: load hm08, apply targets, joints, skin weights, mhclo proxies.
Source: https://github.com/makehumancommunity/makehuman (makehuman/data, assets released CC0 in 2020)."""
import os, json
import numpy as np

class MH:
    def __init__(self, data_dir):
        self.dir = data_dir
        V, VT, F, FT, G = [], [], [], [], []
        group = None
        for line in open(os.path.join(data_dir, '3dobjs', 'base.obj')):
            if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('vt '): VT.append([float(x) for x in line.split()[1:3]])
            elif line.startswith('g '): group = line.split()[1]
            elif line.startswith('f '):
                c = [p.split('/') for p in line.split()[1:]]
                F.append([int(p[0]) - 1 for p in c]); FT.append([int(p[1]) - 1 for p in c]); G.append(group)
        self.base = np.array(V) * 0.1          # decimetres -> metres
        self.vt = np.array(VT)
        self.faces, self.ftex, self.fgroup = F, FT, np.array(G)
        self.skel = json.load(open(os.path.join(data_dir, 'rigs', 'default.mhskel')))
        self.mhw = json.load(open(os.path.join(data_dir, 'rigs', 'default_weights.mhw')))['weights']
        self._tcache = {}

    def target(self, rel):
        if rel not in self._tcache:
            d = np.zeros_like(self.base)
            for line in open(os.path.join(self.dir, 'targets', rel)):
                if not line.strip() or line[0] == '#': continue
                p = line.split()
                d[int(p[0])] = [float(p[1]) * 0.1, float(p[2]) * 0.1, float(p[3]) * 0.1]
            self._tcache[rel] = d
        return self._tcache[rel]

    def shape(self, mods):
        v = self.base.copy()
        for rel, w in mods.items():
            if w: v += self.target(rel) * w
        return v

    def joint(self, v, name):
        return v[self.skel['joints'][name]].mean(0)

    def bone_head(self, v, b): return self.joint(v, self.skel['bones'][b]['head'])
    def bone_tail(self, v, b): return self.joint(v, self.skel['bones'][b]['tail'])

    def group_faces(self, *names):
        return [i for i, g in enumerate(self.fgroup) if g in names]

    def weights(self):
        """{bone: (idx array, w array)}"""
        return {b: (np.array([p[0] for p in l]), np.array([p[1] for p in l])) for b, l in self.mhw.items()}

def tris(faces):
    out = []
    for f in faces:
        if len(f) == 4: out += [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]
        else: out.append(f[:3])
    return out
