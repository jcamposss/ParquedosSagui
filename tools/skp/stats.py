import json, sys, numpy as np, os
from collections import defaultdict
from PIL import Image
n = sys.argv[1]
d = json.load(open(f'out_{n}/manifest.json')); defs, mats = d['defs'], d['materials']
cnt = defaultdict(int)
def walk(di, inh):
    for p in defs[di]['prims']:
        m = p['mat'] if p['mat'] >= 0 else inh
        cnt[m] += p['ni'] // 3
    for c in defs[di]['children']:
        walk(c['def'], c['mat'] if c['mat'] >= 0 else inh)
import sys; sys.setrecursionlimit(10000)
walk(d['root'], -1)
tot = sum(cnt.values()); print('total', tot)
for m, t in sorted(cnt.items(), key=lambda x: -x[1])[:40]:
    M = mats[m] if m >= 0 else None
    alpha = ''
    if M and M['textured']:
        f = f'out_{n}/tex/m{m}.png'
        if os.path.exists(f):
            im = Image.open(f); alpha = im.mode + str(im.size)
            if im.mode == 'RGBA': alpha += ' a<128:%.2f' % (np.asarray(im)[..., 3] < 128).mean()
        else: alpha = 'jpg?' + str([x for x in os.listdir(f'out_{n}/tex') if x.startswith(f'm{m}.')])
    print(t, m, M['name'] if M else '(none)', M['color'] if M else '', alpha)
