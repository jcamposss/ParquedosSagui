import json, sys, numpy as np
from collections import defaultdict
d = json.load(open(sys.argv[1] + '/manifest.json'))
defs, mats = d['defs'], d['materials']
root = d['root']
# instâncias totais por definição (com multiplicidade) e tris instanciados + bounds world
cnt = defaultdict(int); xfs = defaultdict(list)
def walk(di, M, depth):
    cnt[di] += 1
    if len(xfs[di]) < 4000: xfs[di].append(M)
    for c in defs[di]['children']:
        X = np.array(c['xf']).reshape(4, 4).T
        walk(c['def'], M @ X, depth + 1)
walk(root, np.eye(4), 0)
tot = sum(cnt[i] * defs[i]['tris'] for i in cnt)
print('tris instanciados', tot, 'defs usadas', len(cnt))
rows = sorted(((cnt[i] * defs[i]['tris'], cnt[i], defs[i]['tris'], defs[i]['name'], i) for i in cnt), reverse=True)
for r in rows[:45]: print(r)
# bounds via translações
pts = np.array([M[:3, 3] for i in xfs for M in xfs[i]])
print('bounds translações', pts.min(0).round(1), pts.max(0).round(1))
print('root children', len(defs[root]['children']), 'root tris', defs[root]['tris'])
for c in defs[root]['children'][:60]:
    X = np.array(c['xf']).reshape(4, 4).T
    print('  ', defs[c['def']]['name'][:40], defs[c['def']]['tris'], len(defs[c['def']]['children']), X[:3, 3].round(1))
