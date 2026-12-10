"""
Converte a exportação do SketchUp (manifest.json + geom.bin + tex/) em GLB para a web,
já posicionado nas coordenadas do jogo (registro sobre a implantação geral).

- Componentes muito repetidos -> instanciamento (EXT_mesh_gpu_instancing)
- Demais geometrias -> lotes estáticos por material e por bloco de 64 m
- Folhagem: folhas modeladas viram "cards" (2 triângulos) e são rarefeitas com ampliação
  (mesmo aspecto visual, ~10x menos triângulos)
- Gera máscaras de cobertura (onde o modelo tem piso) e de copas, no espaço do mundo.

Uso: python -I convert.py <nome> <saida_glb> <pasta_data>
"""
import json, sys, os, math, struct, io
import numpy as np
import cv2
from PIL import Image
from collections import defaultdict

sys.setrecursionlimit(100000)
NAME, OUT_GLB, DATA = sys.argv[1], sys.argv[2], sys.argv[3]
SRC = f'out_{NAME}'
S0 = 0.14097            # m/px da implantação (registro com os modelos SketchUp)
CXO, CYO = 1720.0, 4049.0
RES = 0.3
rng = np.random.default_rng(7)
# corte entre os dois modelos: linha central da Av. Pedro Friggi (cada arquivo traz o parque inteiro como base,
# mas o detalhamento de Detroit é ao norte da avenida e o de Pararangaba ao sul)
ROAD_C = np.array([-109.74514500000001, -115.19598500000001]); ROAD_N = np.array([0.26387, 0.96456])
SIDE = -1.0 if NAME == 'detroit' else 1.0
HALF = 12.6   # faixa da avenida (asfalto + calçadas) fica livre para a via procedural
def side_s(p):  # p: (...,3) mundo -> distância assinada positiva no lado mantido, descontada a faixa
    return SIDE * ((p[..., 0] - ROAD_C[0]) * ROAD_N[0] + (p[..., 2] - ROAD_C[1]) * ROAD_N[1]) - HALF

def clip_half(vv, ii):
    """recorta triângulos pelo semiplano side_s>=0, interpolando atributos"""
    s = side_s(vv[:, :3].astype(np.float64))
    st = s[ii]
    inside = (st >= 0).all(1); out = (st < 0).all(1)
    if inside.all():
        return vv, ii
    mixed = ~inside & ~out
    newv = [vv]; newi = [ii[inside]]; nv = len(vv)
    for t in ii[mixed]:
        poly = []
        for k in range(3):
            a, b = t[k], t[(k + 1) % 3]
            sa, sb = s[a], s[b]
            if sa >= 0: poly.append(vv[a])
            if (sa >= 0) != (sb >= 0):
                u = sa / (sa - sb); q = vv[a] + (vv[b] - vv[a]) * u
                poly.append(q.astype(vv.dtype))
        if len(poly) < 3: continue
        P = np.array(poly); newv.append(P)
        newi.append(np.array([[nv, nv + j, nv + j + 1] for j in range(1, len(P) - 1)], ii.dtype)); nv += len(P)
    V = np.concatenate(newv); I = np.concatenate(newi) if newi else np.zeros((0, 3), ii.dtype)
    used = np.unique(I); remap = -np.ones(len(V), np.int64); remap[used] = np.arange(len(used))
    return V[used], remap[I].astype(ii.dtype)

man = json.load(open(f'{SRC}/manifest.json'))
defs, mats = man['defs'], man['materials']
geom = np.memmap(f'{SRC}/geom.bin', dtype=np.uint8, mode='r')

def prim_arrays(p):
    v = np.frombuffer(geom[p['vOff']:p['vOff'] + p['nv'] * 32], np.float32).reshape(-1, 8)
    i = np.frombuffer(geom[p['iOff']:p['iOff'] + p['ni'] * 4], np.uint32).reshape(-1, 3)
    return v, i

# ------------------------------------------------------------------ materiais / folhagem
tex_info = {}
for mi, M in enumerate(mats):
    if not M['textured']:
        continue
    for ext in ('png', 'jpg'):
        f = f'{SRC}/tex/m{mi}.{ext}'
        if os.path.exists(f):
            im = Image.open(f)
            has_a = im.mode in ('RGBA', 'LA') and (np.asarray(im.convert('RGBA'))[..., 3] < 128).mean() > 0.04
            tex_info[mi] = (f, has_a)
            break

LEAF_WORDS = ('leaf', 'folha', 'foliage', 'leaves', 'flower', 'flor', 'grass', 'grama', 'bamboo', 'caule', 'branch')
def is_foliage(mi):
    if mi < 0:
        return False
    t = tex_info.get(mi)
    return bool(t and t[1])

# ------------------------------------------------------------------ achatamento da hierarquia
# variantes: (def, material herdado efetivo para prims sem material)
inst = defaultdict(list)       # (di, inh) -> lista de matrizes 4x4 (espaço SKP Y-up m)
def uses_inherit(di):
    return any(p['mat'] < 0 for p in defs[di]['prims'])
import re as _re
LAMP_RE = _re.compile(r'^(poste \d+|poste 68|lamp post)', _re.I)
lamp_raw = []
_bb = {}
def def_bbox(di):
    if di in _bb: return _bb[di]
    D = defs[di]; lo_ = np.full(3, 1e9); hi_ = np.full(3, -1e9)
    for p in D['prims']:
        if p['ni'] == 0: continue
        v, _ = prim_arrays(p); lo_ = np.minimum(lo_, v[:, :3].min(0)); hi_ = np.maximum(hi_, v[:, :3].max(0))
    for c in D['children']:
        b = def_bbox(c['def'])
        if b[0][0] > 1e8: continue
        X = np.array(c['xf'], np.float64).reshape(4, 4).T
        cs = np.array([[x, y, z, 1] for x in (b[0][0], b[1][0]) for y in (b[0][1], b[1][1]) for z in (b[0][2], b[1][2])]) @ X.T
        lo_ = np.minimum(lo_, cs[:, :3].min(0)); hi_ = np.maximum(hi_, cs[:, :3].max(0))
    _bb[di] = (lo_, hi_); return _bb[di]
stack = [(man['root'], np.eye(4), -1)]
while stack:
    di, M, inh = stack.pop()
    D = defs[di]
    if LAMP_RE.match(D['name']):
        b = def_bbox(di)
        if b[0][0] < 1e8:
            cs = np.array([[x, y, z, 1] for x in (b[0][0], b[1][0]) for y in (b[0][1], b[1][1]) for z in (b[0][2], b[1][2])]) @ M.T
            lamp_raw.append((cs[:, :3].mean(0), cs[:, 1].max()))
    if D['prims']:
        key = (di, inh if uses_inherit(di) else -2)
        inst[key].append(M)
    for c in D['children']:
        X = np.array(c['xf'], np.float64).reshape(4, 4).T
        stack.append((c['def'], M @ X, c['mat'] if c['mat'] >= 0 else inh))
print('variantes', len(inst), 'instâncias', sum(len(v) for v in inst.values()))

# ------------------------------------------------------------------ registro SKP -> mundo
lo = np.array(json.load(open(f'out_{NAME}_extent.json'))['lo'])
reg = json.load(open(f'reg_{NAME}.json'))
A = np.array(reg['plan_to_top'] + [[0, 0, 1]])        # plano -> topo (px)
Ainv = np.linalg.inv(A)
# SKP (X,Z) -> topo px: (X - lox)/RES ; -> plano px: Ainv ; -> mundo: (px - C)*S0
Tt = np.array([[1 / RES, 0, -lo[0] / RES], [0, 1 / RES, -lo[1] / RES], [0, 0, 1]])
Tw = np.array([[S0, 0, -CXO * S0], [0, S0, -CYO * S0], [0, 0, 1]])
G2 = Tw @ Ainv @ Tt                                       # 3x3 afim 2D (X,Z)
W4 = np.eye(4)
W4[0, 0], W4[0, 2], W4[0, 3] = G2[0, 0], G2[0, 1], G2[0, 2]
W4[2, 0], W4[2, 2], W4[2, 3] = G2[1, 0], G2[1, 1], G2[1, 2]
sc2 = math.sqrt(abs(np.linalg.det(G2[:2, :2])))
W4[1, 1] = sc2                                           # mantém proporção vertical
print('lo', lo, 'escala SKP->mundo', sc2)
lamps_w = []
for c_, top in lamp_raw:
    p_ = W4 @ np.array([c_[0], top, c_[2], 1.0])
    if side_s(p_[:3]) >= 0: lamps_w.append([round(float(p_[0]), 2), round(float(p_[2]), 2), round(float(p_[1]), 2)])
json.dump(lamps_w, open(os.path.join(DATA, f'lamps_{NAME}.json'), 'w'))
print('postes', len(lamps_w), lamps_w[:4])

# ------------------------------------------------------------------ preparação das geometrias por definição
def card_from(v, i):
    """substitui folha modelada por um quad: ajusta mapa afim UV->posição e gera quad no retângulo UV"""
    uv = v[:, 6:8].astype(np.float64); P = v[:, :3].astype(np.float64)
    X = np.c_[uv, np.ones(len(uv))]
    coef, *_ = np.linalg.lstsq(X, P, rcond=None)
    u0, v0 = uv.min(0); u1, v1 = uv.max(0)
    q = np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
    pos = np.c_[q, np.ones(4)] @ coef
    n = np.cross(pos[1] - pos[0], pos[3] - pos[0]); n /= (np.linalg.norm(n) + 1e-9)
    out = np.zeros((4, 8), np.float32)
    out[:, :3] = pos; out[:, 3:6] = n; out[:, 6:8] = q
    return out, np.array([[0, 1, 2], [0, 2, 3]], np.uint32)

def thin_components(v, i, keep, grow):
    """mantém fração 'keep' dos componentes conexos (cards de folhas) e amplia cada um"""
    n = len(v)
    parent = np.arange(n)
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for a, b, c in i:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra; parent[find(c)] = ra
    roots = np.array([find(x) for x in range(n)])
    uniq, comp = np.unique(roots, return_inverse=True)
    sel = rng.random(len(uniq)) < keep
    tri_comp = comp[i[:, 0]]
    ti = i[sel[tri_comp]]
    vv = v.copy()
    cen = np.zeros((len(uniq), 3)); cnt = np.bincount(comp, minlength=len(uniq))[:, None]
    np.add.at(cen, comp, v[:, :3].astype(np.float64)); cen /= np.maximum(cnt, 1)
    vv[:, :3] = cen[comp] + (v[:, :3] - cen[comp]) * grow
    used = np.unique(ti)
    remap = -np.ones(n, np.int64); remap[used] = np.arange(len(used))
    return vv[used], remap[ti].astype(np.uint32)

def def_geom(di):
    """lista de (mat, v, i) preparada (folhas simplificadas)"""
    D = defs[di]
    out = []
    prims = [(p['mat'], *prim_arrays(p)) for p in D['prims'] if p['ni'] > 0]
    if not prims:
        return out
    allv = np.concatenate([v[:, :3] for _, v, _ in prims])
    diag = float(np.linalg.norm(allv.max(0) - allv.min(0)))
    total = sum(len(i) for _, _, i in prims)
    fol_all = all(is_foliage(m) for m, _, _ in prims)
    for m, v, i in prims:
        if fol_all and diag < 1.6 and total > 8:
            cv, ci = card_from(v, i)
            out.append((m, cv, ci)); continue
        if is_foliage(m) and len(i) > 4000:
            ncomp_est = max(1, len(i) // 2)
            keep = min(1.0, 5000 / ncomp_est)
            grow = min(2.3, 1 / math.sqrt(keep))
            tv, ti = thin_components(v, i, keep, grow)
            out.append((m, tv, ti)); continue
        out.append((m, np.array(v), np.array(i)))
    return out

# ------------------------------------------------------------------ decisão: instanciar x lote
INST_MIN = 40
inst_meshes = []        # (geoms, mats_resolved, matrices_world)
batches = defaultdict(lambda: [[], [], 0])  # (mat, tile) -> [vlist, ilist, nv]
TILE = 96.0
cover_tris = []         # triângulos horizontais de piso (para máscara de cobertura)
canopy_pts = []         # centros/raios de copas
tri_count = 0
geom_cache = {}
contrib = defaultdict(int)
contrib_def = defaultdict(int)

def resolve(m, inh):
    return m if m >= 0 else (inh if inh >= 0 else -1)

for (di, inh), Ms in inst.items():
    if di not in geom_cache:
        geom_cache[di] = def_geom(di)
    G = geom_cache[di]
    if not G:
        continue
    G = [(resolve(m, inh), v, i) for m, v, i in G]
    Ms_w = [W4 @ M for M in Ms]
    Ms_w = [M for M in Ms_w if side_s(M[:3, 3]) >= 0 or len(Ms) == 1]
    if not Ms_w:
        continue
    nm_l = defs[di]['name'].lower()
    small_ = max(float(np.linalg.norm(v[:, :3].max(0) - v[:, :3].min(0))) for _, v, _ in G) < 1.6
    fol_def = all(is_foliage(m) for m, _, _ in G) or (small_ and any(w_ in nm_l for w_ in LEAF_WORDS))
    # rarefação de instâncias de folhagem muito repetidas
    if fol_def and len(Ms_w) > 400:
        keep = min(1.0, max(0.12, 30000 / (len(Ms_w) * max(1, sum(len(i) for _, _, i in G)) / 2)))
        keep = min(keep, 1.0)
        grow = min(2.2, 1 / math.sqrt(keep))
        sel = [M @ np.diag([grow, grow, grow, 1.0]) for M in Ms_w if rng.random() < keep]
        Ms_w = sel
        if not Ms_w:
            continue
    ntri = sum(len(i) for _, _, i in G)
    if fol_def or any(is_foliage(m) for m, _, _ in G):
        for M in Ms_w[:20000]:
            allv = np.concatenate([v[:, :3] for _, v, _ in G])
            c = allv.mean(0); r = float(np.linalg.norm(allv.max(0) - allv.min(0))) / 2
            cw = M[:3, :3] @ c + M[:3, 3]
            sc = abs(np.linalg.det(M[:3, :3])) ** (1 / 3)
            canopy_pts.append((cw[0], cw[2], r * sc, cw[1]))
    if len(Ms_w) >= INST_MIN:
        inst_meshes.append(([(resolve(m, inh), v, i) for m, v, i in G], Ms_w))
        tri_count += ntri * len(Ms_w)
        for m, v, i in G: contrib[resolve(m, inh)] += len(i) * len(Ms_w)
        contrib_def[(defs[di]['name'], len(Ms_w), ntri)] += ntri * len(Ms_w)
        continue
    for M in Ms_w:
        R = M[:3, :3]; t = M[:3, 3]
        Nm = np.linalg.inv(R).T
        flip = np.linalg.det(R) < 0
        for m, v, i in G:
            mm = resolve(m, inh)
            p = v[:, :3].astype(np.float64) @ R.T + t
            nrm = v[:, 3:6].astype(np.float64) @ Nm.T
            nrm /= (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12)
            vv = np.empty_like(v); vv[:, :3] = p; vv[:, 3:6] = nrm; vv[:, 6:8] = v[:, 6:8]
            ii = i[:, [0, 2, 1]] if flip else i
            vv, ii = clip_half(vv, ii)
            if len(ii) == 0:
                continue
            p = vv[:, :3].astype(np.float64); i = ii if not flip else ii[:, [0, 2, 1]]
            cen = p.mean(0)
            key = (mm, int(math.floor(cen[0] / TILE)), int(math.floor(cen[2] / TILE)))
            B = batches[key]
            B[0].append(vv); B[1].append(ii.astype(np.int64) + B[2]); B[2] += len(vv)
            tri_count += len(ii)
            contrib[mm] += len(ii); contrib_def[(defs[di]['name'], len(Ms_w), ntri)] += len(i)
            # piso: triângulos quase horizontais e grandes
            a_, b_, c_ = p[i[:, 0]], p[i[:, 1]], p[i[:, 2]]
            cr = np.cross(b_ - a_, c_ - a_); ar = 0.5 * np.linalg.norm(cr, axis=1)
            hz = (np.abs(cr[:, 1]) / (2 * ar + 1e-12) > 0.9) & (ar > 0.05)
            if hz.any() and not is_foliage(mm):
                cover_tris.append(np.stack([a_[hz], b_[hz], c_[hz]], 1))

for m_, t_ in sorted(contrib.items(), key=lambda x: -x[1])[:15]: print('  mat', t_, m_, mats[m_]['name'] if m_ >= 0 else '-', is_foliage(m_))
for k_, t_ in sorted(contrib_def.items(), key=lambda x: -x[1])[:25]: print('  def', t_, k_)
print('triângulos finais', tri_count, 'lotes', len(batches), 'malhas instanciadas', len(inst_meshes))

# ------------------------------------------------------------------ máscaras de cobertura (mundo, 0,5 m)
meta = json.load(open(os.path.join(DATA, 'meta.json')))
wx0, wz0 = meta['world']['x0'], meta['world']['z0']
CG = 0.5
CW = int((meta['world']['x1'] - wx0) / CG); CH = int((meta['world']['z1'] - wz0) / CG)
cov = np.zeros((CH, CW), np.uint8); hmap = np.full((CH, CW), -99.0, np.float32)
if cover_tris:
    T = np.concatenate(cover_tris)
    order = np.argsort(T[:, :, 1].mean(1))   # pinta do mais baixo ao mais alto
    T = T[order]
    pts = np.round(np.stack([(T[:, :, 0] - wx0) / CG, (T[:, :, 2] - wz0) / CG], -1)).astype(np.int32)
    cv2.fillPoly(cov, list(pts), 255)
    # altura do piso (o mais alto por pixel ~ superfície caminhável superior)
    ys = T[:, :, 1].mean(1)
    for k in range(0, len(pts), 20000):
        sub = pts[k:k + 20000]; yv = ys[k:k + 20000]
        for P_, y_ in zip(sub, yv):
            cv2.fillConvexPoly(hmap, P_, float(y_))
cov = cv2.morphologyEx(cov, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
Image.fromarray(cov).save(os.path.join(DATA, f'cover_{NAME}.png'))
np.save(os.path.join('.', f'hmap_{NAME}.npy'), hmap)
_cg = {}
for x, z, r, y in canopy_pts:   # agrega por célula de 1,5 m: centro, raio e topo da copa
    k = (int(x // 1.5), int(z // 1.5)); o = _cg.get(k)
    if o is None or y + r > o[3] + o[2]: _cg[k] = (x, z, r, y)
json.dump(dict(canopies=[[round(float(x), 2), round(float(z), 2), round(float(r), 2), round(float(y), 2)] for x, z, r, y in _cg.values()]),
          open(os.path.join(DATA, f'canopy_{NAME}.json'), 'w'))

# ------------------------------------------------------------------ escrita do GLB
bin_parts = []; bin_len = 0
def add_buf(b, align=4):
    global bin_len
    pad = (-bin_len) % align
    if pad:
        bin_parts.append(b'\0' * pad); bin_len += pad
    off = bin_len; bin_parts.append(b); bin_len += len(b)
    return off
gl = dict(asset=dict(version='2.0', generator='parque-dos-saguis skp converter'), scene=0, scenes=[dict(nodes=[])],
          nodes=[], meshes=[], accessors=[], bufferViews=[], materials=[], textures=[], images=[], samplers=[dict(wrapS=10497, wrapT=10497, minFilter=9987, magFilter=9729)],
          extensionsUsed=['EXT_mesh_gpu_instancing'], buffers=[])
def view(b, target=None, align=4):
    off = add_buf(b, align)
    bv = dict(buffer=0, byteOffset=off, byteLength=len(b))
    if target:
        bv['target'] = target
    gl['bufferViews'].append(bv); return len(gl['bufferViews']) - 1
def accessor(arr, ctype, typ, target=None, minmax=False):
    bv = view(arr.tobytes(), target)
    a = dict(bufferView=bv, componentType=ctype, count=int(arr.shape[0]), type=typ)
    if minmax:
        a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    gl['accessors'].append(a); return len(gl['accessors']) - 1

def srgb2lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
mat_map = {}
img_map = {}
def material(mi):
    if mi in mat_map:
        return mat_map[mi]
    if mi < 0:
        M = dict(name='default', pbrMetallicRoughness=dict(baseColorFactor=[0.75, 0.75, 0.75, 1], metallicFactor=0, roughnessFactor=0.9), doubleSided=True)
    else:
        S = mats[mi]
        col = [srgb2lin(c) for c in S['color'][:3]]
        op = S['opacity'] if S['useOpacity'] else 1.0
        M = dict(name=S['name'], pbrMetallicRoughness=dict(baseColorFactor=col + [op], metallicFactor=0.0, roughnessFactor=0.85), doubleSided=True)
        nm = S['name'].lower()
        if any(k in nm for k in ('metal', 'steel', 'aço', 'aco', 'inox', 'chrome', 'aluminio', 'alumínio')):
            M['pbrMetallicRoughness']['metallicFactor'] = 0.7; M['pbrMetallicRoughness']['roughnessFactor'] = 0.4
        if any(k in nm for k in ('glass', 'vidro', 'translucent', 'policarb')):
            M['pbrMetallicRoughness']['roughnessFactor'] = 0.1
        if op < 0.99:
            M['alphaMode'] = 'BLEND'
        t = tex_info.get(mi)
        if t:
            f, has_a = t
            if f not in img_map:
                im = Image.open(f)
                mx = 1024
                if max(im.size) > mx:
                    k = mx / max(im.size); im = im.resize((max(1, int(im.size[0] * k)), max(1, int(im.size[1] * k))), Image.LANCZOS)
                bio = io.BytesIO()
                if has_a:
                    im.convert('RGBA').save(bio, 'PNG', optimize=True); mime = 'image/png'
                else:
                    im.convert('RGB').save(bio, 'JPEG', quality=86); mime = 'image/jpeg'
                bv = view(bio.getvalue(), None)
                gl['images'].append(dict(bufferView=bv, mimeType=mime))
                gl['textures'].append(dict(source=len(gl['images']) - 1, sampler=0))
                img_map[f] = len(gl['textures']) - 1
            M['pbrMetallicRoughness']['baseColorTexture'] = dict(index=img_map[f])
            # textura colorida: no SketchUp a cor do material já está embutida na imagem
            M['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, op]
            if has_a:
                M['alphaMode'] = 'MASK'; M['alphaCutoff'] = 0.5
                M['extras'] = dict(foliage=True)
    gl['materials'].append(M)
    mat_map[mi] = len(gl['materials']) - 1
    return mat_map[mi]

def prim_of(m, v, i):
    pos = np.ascontiguousarray(v[:, :3], np.float32)
    nrm = np.ascontiguousarray(v[:, 3:6], np.float32)
    uv = np.ascontiguousarray(np.c_[v[:, 6], 1.0 - v[:, 7]], np.float32)
    idx = np.ascontiguousarray(i.reshape(-1), np.uint32)
    attrs = dict(POSITION=accessor(pos, 5126, 'VEC3', 34962, True), NORMAL=accessor(nrm, 5126, 'VEC3', 34962))
    if m >= 0 and tex_info.get(m):
        attrs['TEXCOORD_0'] = accessor(uv, 5126, 'VEC2', 34962)
    return dict(attributes=attrs, indices=accessor(idx, 5125, 'SCALAR', 34963), material=material(m))

# lotes
for (m, tx, tz), (vl, il, nv) in batches.items():
    v = np.concatenate(vl); i = np.concatenate(il)
    if len(i) == 0:
        continue
    gl['meshes'].append(dict(name=f'b_{m}_{tx}_{tz}', primitives=[prim_of(m, v, i)]))
    gl['nodes'].append(dict(mesh=len(gl['meshes']) - 1, name=f'lote_{tx}_{tz}'))
    gl['scene'] and None
    gl['scenes'][0]['nodes'].append(len(gl['nodes']) - 1)

# instâncias
def trs(M):
    L = M[:3, :3]; t = M[:3, 3]
    U, Sg, Vt = np.linalg.svd(L)
    R = U @ Vt
    if np.linalg.det(R) < 0:
        U[:, -1] *= -1; R = U @ Vt
    Sm = R.T @ L
    s = np.diag(Sm).copy()
    # quaternion de R
    tr = np.trace(R)
    if tr > 0:
        S_ = math.sqrt(tr + 1) * 2; w = 0.25 * S_; x = (R[2, 1] - R[1, 2]) / S_; y = (R[0, 2] - R[2, 0]) / S_; z = (R[1, 0] - R[0, 1]) / S_
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        S_ = math.sqrt(1 + R[0, 0] - R[1, 1] - R[2, 2]) * 2; w = (R[2, 1] - R[1, 2]) / S_; x = 0.25 * S_; y = (R[0, 1] + R[1, 0]) / S_; z = (R[0, 2] + R[2, 0]) / S_
    elif R[1, 1] > R[2, 2]:
        S_ = math.sqrt(1 + R[1, 1] - R[0, 0] - R[2, 2]) * 2; w = (R[0, 2] - R[2, 0]) / S_; x = (R[0, 1] + R[1, 0]) / S_; y = 0.25 * S_; z = (R[1, 2] + R[2, 1]) / S_
    else:
        S_ = math.sqrt(1 + R[2, 2] - R[0, 0] - R[1, 1]) * 2; w = (R[1, 0] - R[0, 1]) / S_; x = (R[0, 2] + R[2, 0]) / S_; y = (R[1, 2] + R[2, 1]) / S_; z = 0.25 * S_
    return t, [x, y, z, w], s
for G, Ms in inst_meshes:
    prims = [prim_of(m, v, i) for m, v, i in G if len(i)]
    if not prims:
        continue
    gl['meshes'].append(dict(primitives=prims))
    T_, Q_, S_ = zip(*[trs(M) for M in Ms])
    ext = dict(attributes=dict(TRANSLATION=accessor(np.array(T_, np.float32), 5126, 'VEC3'),
                               ROTATION=accessor(np.array(Q_, np.float32), 5126, 'VEC4'),
                               SCALE=accessor(np.array(S_, np.float32), 5126, 'VEC3')))
    gl['nodes'].append(dict(mesh=len(gl['meshes']) - 1, extensions=dict(EXT_mesh_gpu_instancing=ext)))
    gl['scenes'][0]['nodes'].append(len(gl['nodes']) - 1)

binary = b''.join(bin_parts)
binary += b'\0' * ((-len(binary)) % 4)
gl['buffers'] = [dict(byteLength=len(binary))]
if not gl['textures']:
    for k in ('textures', 'images', 'samplers'):
        gl.pop(k)
js = json.dumps(gl, separators=(',', ':')).encode()
js += b' ' * ((-len(js)) % 4)
with open(OUT_GLB, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(binary), 0x004E4942)); f.write(binary)
print('GLB', OUT_GLB, round((12 + 16 + len(js) + len(binary)) / 1e6, 1), 'MB')
