import json, sys, numpy as np
n = sys.argv[1]
d = json.load(open(f'out_{n}/manifest.json')); defs, mats = d['defs'], d['materials']
g = np.memmap(f'out_{n}/geom.bin', dtype=np.uint8, mode='r')
sys.setrecursionlimit(10000)
area_by_y = {}
rows = []
def walk(di, M, inh, depth):
    D = defs[di]
    for p in D['prims']:
        if p['ni'] == 0: continue
        v = np.frombuffer(g[p['vOff']:p['vOff'] + p['nv'] * 32], np.float32).reshape(-1, 8)
        i = np.frombuffer(g[p['iOff']:p['iOff'] + p['ni'] * 4], np.uint32).reshape(-1, 3)
        w = v[:, :3].astype(np.float64) @ M[:3, :3].T + M[:3, 3]
        a, b, c = w[i[:, 0]], w[i[:, 1]], w[i[:, 2]]
        cr = np.cross(b - a, c - a); ar = 0.5 * np.linalg.norm(cr, axis=1)
        up = np.abs(cr[:, 1]) / (2 * ar + 1e-9) > 0.95
        big = up & (ar > 2.0)
        if big.any():
            m = p['mat'] if p['mat'] >= 0 else inh
            for y, A in zip(((a + b + c) / 3)[big, 1], ar[big]):
                rows.append((round(y, 2), A, m))
    for ch in D['children']:
        X = np.array(ch['xf']).reshape(4, 4).T
        walk(ch['def'], M @ X, ch['mat'] if ch['mat'] >= 0 else inh, depth + 1)
walk(d['root'], np.eye(4), -1, 0)
from collections import defaultdict
agg = defaultdict(float); mg = defaultdict(lambda: defaultdict(float))
for y, A, m in rows:
    agg[round(y, 1)] += A; mg[round(y, 1)][m] += A
for y in sorted(agg, key=lambda y: -agg[y])[:20]:
    top = sorted(mg[y].items(), key=lambda x: -x[1])[:3]
    print(y, round(agg[y]), [(mats[m]['name'] if m >= 0 else '-', round(a)) for m, a in top])
