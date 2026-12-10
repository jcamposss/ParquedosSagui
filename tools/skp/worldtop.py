# vista de topo em coordenadas do MUNDO (após registro) cobrindo o parque inteiro
import json, sys, numpy as np, cv2, math
from collections import defaultdict
sys.setrecursionlimit(100000)
n = sys.argv[1]; RESW = float(sys.argv[2]); z0w, z1w = float(sys.argv[3]), float(sys.argv[4])
d = json.load(open(f'out_{n}/manifest.json')); defs, mats = d['defs'], d['materials']
g = np.memmap(f'out_{n}/geom.bin', dtype=np.uint8, mode='r')
S0 = 0.14097; CXO, CYO = 1720.0, 4049.0; RES = 0.3
lo = np.array(json.load(open(f'out_{n}_extent.json'))['lo'])
A = np.array(json.load(open(f'reg_{n}.json'))['plan_to_top'] + [[0, 0, 1]])
G2 = np.array([[S0, 0, -CXO * S0], [0, S0, -CYO * S0], [0, 0, 1]]) @ np.linalg.inv(A) @ np.array([[1 / RES, 0, -lo[0] / RES], [0, 1 / RES, -lo[1] / RES], [0, 0, 1]])
x0w, x1w = -245, 245
W, H = int((x1w - x0w) / RESW), int((z1w - z0w) / RESW)
img = np.full((H, W, 3), 25, np.uint8)
items = []
def walk(di, M, inh):
    D = defs[di]
    for p in D['prims']:
        if p['ni'] == 0: continue
        v = np.frombuffer(g[p['vOff']:p['vOff'] + p['nv'] * 32], np.float32).reshape(-1, 8)[:, :3].astype(np.float64)
        i = np.frombuffer(g[p['iOff']:p['iOff'] + p['ni'] * 4], np.uint32).reshape(-1, 3)
        w = v @ M[:3, :3].T + M[:3, 3]
        xz = np.c_[w[:, 0], w[:, 2], np.ones(len(w))] @ G2.T
        m = p['mat'] if p['mat'] >= 0 else inh
        col = mats[m]['color'][:3] if m >= 0 else [190, 190, 190]
        items.append((w[:, 1][i].max(1), xz[:, :2][i], col))
    for c in D['children']:
        walk(c['def'], M @ np.array(c['xf']).reshape(4, 4).T, c['mat'] if c['mat'] >= 0 else inh)
walk(d['root'], np.eye(4), -1)
items.sort(key=lambda t: float(np.median(t[0])))
for hmax, xy, col in items:
    o = np.argsort(hmax)
    pts = np.round(np.stack([(xy[o][..., 0] - x0w) / RESW, (xy[o][..., 1] - z0w) / RESW], -1)).astype(np.int32)
    cv2.fillPoly(img, list(pts), tuple(int(c) for c in col[::-1]))
cv2.imwrite(f'world_{n}_{int(z0w)}.png', img)
print('ok', W, H)
