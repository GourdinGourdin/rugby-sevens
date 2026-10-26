"""Read the Quaternius Universal Animation Library glTF: rest skeleton + animation clips.
Source (CC0): https://github.com/J-Ponzo/gltf-universal-animation-library (mirror of quaternius.itch.io)."""
import json, base64, os
import numpy as np
from scipy.spatial.transform import Rotation as Rot, Slerp

CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

class GLTF:
    def __init__(self, path):
        self.d = json.load(open(path))
        base = os.path.dirname(path)
        self.bufs = []
        for b in self.d['buffers']:
            u = b['uri']
            self.bufs.append(base64.b64decode(u.split(',', 1)[1]) if u.startswith('data:') else open(os.path.join(base, u), 'rb').read())
        self.nodes = self.d['nodes']
        self.parent = {}
        for i, n in enumerate(self.nodes):
            for c in n.get('children', []): self.parent[c] = i
        self.joints = self.d['skins'][0]['joints']
        self.name2node = {n['name']: i for i, n in enumerate(self.nodes)}

    def acc(self, i):
        a = self.d['accessors'][i]; bv = self.d['bufferViews'][a['bufferView']]
        dt = CT[a['componentType']]; n = NC[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        arr = np.frombuffer(self.bufs[bv['buffer']], dtype=dt, count=a['count'] * n, offset=off)
        return arr.reshape(a['count'], n) if n > 1 else arr

    def rest(self, i):
        n = self.nodes[i]
        return (np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float), np.array(n.get('scale', [1, 1, 1]), float))

    def local_m(self, t, q, s):
        M = np.eye(4); M[:3, :3] = Rot.from_quat(q).as_matrix() @ np.diag(s); M[:3, 3] = t; return M

    def world_rest(self, i):
        M = self.local_m(*self.rest(i))
        while i in self.parent:
            i = self.parent[i]; M = self.local_m(*self.rest(i)) @ M
        return M

    def clip(self, name, fps=30):
        """Sample a clip at fps: {node: {'t': (F,3), 'r': (F,4)}}, duration."""
        a = next(x for x in self.d['animations'] if x['name'] == name)
        dur = 0; tracks = {}
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            ti = self.acc(s['input']); dur = max(dur, float(ti.max()))
        F = max(2, int(round(dur * fps)) + 1)
        ts = np.linspace(0, dur, F)
        for ch in a['channels']:
            node = ch['target']['node']; path = ch['target']['path']
            if path == 'scale': continue
            s = a['samplers'][ch['sampler']]
            ti = self.acc(s['input']).astype(float); vo = self.acc(s['output']).astype(float)
            if len(ti) == 1: ti = np.array([0, dur]); vo = np.vstack([vo, vo])
            if path == 'rotation':
                if ti[-1] < dur: ti = np.append(ti, dur); vo = np.vstack([vo, vo[-1]])
                v = Slerp(ti, Rot.from_quat(vo))(np.clip(ts, ti[0], ti[-1])).as_quat()
            else:
                v = np.stack([np.interp(ts, ti, vo[:, k]) for k in range(3)], 1)
            tracks.setdefault(node, {})['r' if path == 'rotation' else 't'] = v
        return tracks, dur, F
