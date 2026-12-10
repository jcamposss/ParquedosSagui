import json, sys, numpy as np, cv2
from collections import defaultdict
src = sys.argv[1]; res = float(sys.argv[2]) if len(sys.argv) > 2 else 0.25
d = json.load(open(src + '/manifest.json')); defs, mats = d['defs'], d['materials']
geom = np.memmap(src + '/geom.bin', dtype=np.uint8, mode='r')
cache = {}
def prim_data(p):
    k = p['vOff']
    if k not in cache:
        v = np.frombuffer(geom[p['vOff']:p['vOff'] + p['nv'] * 32], np.float32).reshape(-1, 8)
        i = np.frombuffer(geom[p['iOff']:p['iOff'] + p['ni'] * 4], np.uint32)
        cache[k] = (v[:, :3].astype(np.float64), i.reshape(-1, 3))
    return cache[k]
tris_by_col = defaultdict(list)
skip = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else set()
def matcol(mi, inh):
    m = mi if mi >= 0 else inh
    if m is None or m < 0: return (200, 200, 200)
    c = mats[m]['color']; return (c[0], c[1], c[2])
def walk(di, M, inh):
    D = defs[di]
    if D['name'] in skip: return
    for p in D['prims']:
        if p['ni'] == 0: continue
        v, i = prim_data(p)
        w = v @ M[:3, :3].T + M[:3, 3]
        tris_by_col[matcol(p['mat'], inh)].append((w[:, [0, 2]][i], w[:, 1][i].max(1)))
    for c in D['children']:
        X = np.array(c['xf']).reshape(4, 4).T
        walk(c['def'], M @ X, c['mat'] if c['mat'] >= 0 else inh)
walk(d['root'], np.eye(4), None)
allxy = np.concatenate([np.concatenate([t[0].reshape(-1, 2) for t in L]) for L in tris_by_col.values()])
lo, hi = np.percentile(allxy, 0.05, 0), np.percentile(allxy, 99.95, 0)
print('extent', lo.round(1), hi.round(1)); json.dump(dict(lo=lo.tolist(), hi=hi.tolist()), open(sys.argv[1] + '_extent.json', 'w'))
W, H = int((hi[0] - lo[0]) / res) + 1, int((hi[1] - lo[1]) / res) + 1
img = np.full((H, W, 3), 30, np.uint8); zb = np.full((H, W), -1e9)
# painter's: ordena grupos de triângulos por altura
items = []
for col, L in tris_by_col.items():
    for xy, hmax in L: items.append((hmax, xy, col))
flat = []
for hmax, xy, col in items:
    for k in range(len(xy)): flat.append((hmax[k], k, xy, col))
print('tris', len(flat))
order = sorted(range(len(items)), key=lambda j: np.median(items[j][0]))
for j in order:
    hmax, xy, col = items[j]
    o = np.argsort(hmax)
    pts = ((xy[o] - lo) / res).astype(np.int32)
    cv2.fillPoly(img, list(pts), col[::-1] if False else tuple(int(c) for c in col[::-1]))
cv2.imwrite(sys.argv[1] + '_top.png', img)
print('img', W, H)
