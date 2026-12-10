"""
Pré-processamento do Parque dos Saguis.
Lê a implantação geral (prancha 3/6 do TFG) e gera os dados do mundo 3D.

Escala: calibrada pela área oficial do terreno (203.216,9 m², TCC cap. 4.1)
-> 0,1695 m/px na imagem original (3440 x 8098 px).
Conferência: passarela (vão 40 m, detalhe prancha 5/6) e via (Av. Pedro Friggi).

Uso:  python -I tools/build_data.py tools/src public/data
"""
import sys, os, json, math
import numpy as np
import cv2
from PIL import Image
from scipy import ndimage as nd
from skimage.morphology import skeletonize

Image.MAX_IMAGE_PIXELS = None
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

AREA_M2 = 203216.9
K = 0.75                     # fator de trabalho sobre a imagem original
rng = np.random.default_rng(42)

full = np.asarray(Image.open(os.path.join(SRC, 'implantacao.png')).convert('RGB'))
H0, W0 = full.shape[:2]

# ---------------------------------------------------------------- máscara do parque
def park_mask(a):
    m = a.astype(int).sum(2) > 60
    m[int(7850 * a.shape[0] / H0):, :] = False         # remove título/escala
    m = nd.binary_closing(m, iterations=6)
    m = nd.binary_fill_holes(m)
    lab, n = nd.label(m)
    sizes = nd.sum(m, lab, range(1, n + 1))
    return lab == (np.argmax(sizes) + 1)

mfull = park_mask(full)
# escala obtida pelo registro com os modelos SketchUp da autora (campo 106,2 x 70,1 m)
S0 = 0.14097                                   # m/px original (ver tools/skp/register.py)
print('escala original m/px', S0)

W, H = int(W0 * K), int(H0 * K)
a = np.asarray(Image.fromarray(full).resize((W, H), Image.LANCZOS)).astype(np.int16)
mask = cv2.resize(mfull.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)
S = S0 / K                                     # m/px trabalho
CX, CY = W / 2, H / 2
del full

def px2w(x, y):
    return ((x - CX) * S, (y - CY) * S)

def fpx(x, y):           # coords originais -> trabalho
    return (x * K, y * K)

def hexc(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)])

def near(col, tol, img=None):
    img = a if img is None else img
    return np.abs(img - hexc(col)).max(2) <= tol

# ---------------------------------------------------------------- árvores (detectadas)
SPECIES = ['existente', 'inga', 'cambuci', 'quaresmeira', 'manaca', 'ipe', 'sangra', 'tapia',
           'copaiba', 'acoita', 'pitanga', 'uvaia', 'aracá', 'jabuticaba', 'arbusto', 'suina']
import colorsys
trees_raw = json.load(open(os.path.join(SRC, 'trees_detected.json')))
trees = []
for x, y, r, cov, col in trees_raw:
    x, y, r = x * K, y * K, r * K
    xi, yi = int(x), int(y)
    if not (0 <= xi < W and 0 <= yi < H) or not mask[yi, xi]:
        continue
    cen = a[max(0, yi - 2):yi + 3, max(0, xi - 2):xi + 3].reshape(-1, 3).mean(0)
    if cen.sum() < 150:      # centro muito escuro => pergolado/banco (falso positivo)
        continue
    h, s_, v = colorsys.rgb_to_hsv(*[c / 255 for c in col])
    hue = h * 360
    rm = r * S
    fill = a[yi, xi]
    if 120 <= hue < 170 and s_ > 0.45 and rm < 2.6:
        sp = 'arbusto'
    elif 120 <= hue < 170:
        # árvore existente: preenchimento verde escuro (#74a07c)
        yy0, yy1 = max(0, int(y - r * .6)), int(y + r * .6); xx0, xx1 = max(0, int(x - r * .6)), int(x + r * .6)
        inner = a[yy0:yy1, xx0:xx1].reshape(-1, 3).astype(float)
        dk = ((inner[:, 0] < 140) & (inner[:, 1] < 180) & (inner[:, 1] > inner[:, 0] + 15)).mean() if len(inner) else 0
        sp = 'existente' if dk > 0.45 else rng.choice(['inga', 'cambuci'])
    elif 170 <= hue < 215:
        sp = 'sangra' if rm > 5.5 else 'tapia'
    elif 215 <= hue < 290:
        sp = rng.choice(['quaresmeira', 'manaca', 'suina'], p=[.5, .35, .15])
    elif 290 <= hue < 345:
        sp = 'quaresmeira'
    elif 40 <= hue < 62:
        sp = 'ipe'
    elif 62 <= hue < 120:
        sp = rng.choice(['uvaia', 'aracá', 'jabuticaba'])
    else:  # laranja / marrom / vermelho
        if rm < 2.4:
            sp = 'pitanga'
        else:
            sp = rng.choice(['copaiba', 'acoita'])
    wx, wz = px2w(x, y)
    trees.append([round(wx, 2), round(wz, 2), round(max(rm, 1.2), 2), sp])
print('árvores', len(trees))

# ---------------------------------------------------------------- remoção de símbolos
sym = np.zeros((H, W), np.uint8)
for x, y, r, cov, col in trees_raw:
    x, y, r = x * K, y * K, r * K
    cv2.circle(sym, (int(x), int(y)), int(r + 4), 1, -1)
    cv2.circle(sym, (int(x - 5 * K), int(y + 6 * K)), int(r + 3), 1, -1)   # sombra projetada
lum = a.mean(2)
hsv = cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2HSV)
dark = (lum < 115) & mask
dark_d = cv2.dilate(dark.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & mask
pergola = near('#503024', 26) & mask
pergola = cv2.morphologyEx(pergola.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((11, 11), np.uint8)).astype(bool)

# campo de futebol: região (para recolocar marcações brancas)
field_c = near('#84b49c', 8)
fl, fn = nd.label(field_c)
fs = nd.sum(field_c, fl, range(1, fn + 1))
big = [i + 1 for i in np.argsort(-fs)[:3]]     # 2 metades + faixa
field_reg = np.isin(fl, big)
field_reg = cv2.morphologyEx(field_reg.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)).astype(bool)
field_lines = dark & field_reg

# símbolos de luminária (estrela branca com núcleo escuro) -> detectar antes de apagar
white = (a.min(2) > 222) & mask
wl, wn = nd.label(white)
lamps_px = []
objs = nd.find_objects(wl)
for i, sl in enumerate(objs):
    hgt, wid = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
    area = (wl[sl] == i + 1).sum()
    if 4 <= hgt <= 18 and 4 <= wid <= 18 and 8 <= area <= 160:
        cy_, cx_ = (sl[0].start + sl[0].stop) / 2, (sl[1].start + sl[1].stop) / 2
        # deve haver pixel escuro no centro (símbolo ⌖)
        if dark[int(cy_) - 2:int(cy_) + 3, int(cx_) - 2:int(cx_) + 3].any():
            lamps_px.append((cx_, cy_))
lamps_px_arr = np.array(lamps_px) if lamps_px else np.zeros((0, 2))
lampsym = np.zeros((H, W), np.uint8)
for x, y in lamps_px:
    cv2.circle(lampsym, (int(x), int(y)), 8, 1, -1)
print('luminárias de deck (símbolos)', len(lamps_px))

# bancos: traços pretos espessos (arcos ao redor das árvores nos decks)
thick = cv2.morphologyEx(dark.astype(np.uint8), cv2.MORPH_OPEN, np.ones((4, 4), np.uint8)).astype(bool)
thick &= ~pergola & ~field_reg
bl, bn = nd.label(thick)
mask_er = cv2.erode(mask.astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool)
benches = []
for i, sl in enumerate(nd.find_objects(bl)):
    comp = bl[sl] == i + 1
    area = comp.sum()
    if area < 40 or area > 2500:
        continue
    ys, xs = np.nonzero(comp)
    xs = xs + sl[1].start; ys = ys + sl[0].start
    rect = cv2.minAreaRect(np.stack([xs, ys], 1).astype(np.float32))
    (rx, ry), (rw, rh), ang = rect
    if max(rw, rh) * S > 14:
        continue
    # amostra pontos ao longo do componente (para curvas)
    sk = skeletonize(comp)
    sy, sx = np.nonzero(sk)
    if len(sx) < 3:
        continue
    pts = np.stack([sx + sl[1].start, sy + sl[0].start], 1).astype(float)
    # ordena pontos ao longo da maior direção (PCA) e reamostra cada ~1.2 m
    c = pts.mean(0); u, s_, vt = np.linalg.svd(pts - c)
    order = np.argsort((pts - c) @ vt[0])
    pts = pts[order]
    seg = [pts[0]]
    for p in pts[1:]:
        if np.hypot(*(p - seg[-1])) * S >= 1.1:
            seg.append(p)
    if len(seg) < 2:
        seg.append(pts[-1])
    cxp, cyp = int(np.mean([q[0] for q in seg])), int(np.mean([q[1] for q in seg]))
    if not mask_er[cyp, cxp]:
        continue
    benches.append([[round(v, 2) for v in px2w(*p)] for p in seg])
print('bancos', len(benches))

# ---- reconstrução por classes (votação suavizada) sob os símbolos
BASE = [  # rótulo: (cores da planta, tolerância)
    (1, ['#74a07c'], 10),
    (2, ['#84b49c'], 9),
    (3, ['#74acdc'], 18),
    (4, ['#d4b0a4'], 12),
    (5, ['#e8dccc'], 9),
    (6, ['#e0c498'], 12),
    (7, ['#a8b8ac', '#a0b8ac'], 9),
    (8, ['#f4e4c4'], 9),
    (9, ['#e0e0e0'], 4),
    (10, ['#c4c8cc', '#c8cccc'], 7),
    (11, ['#787c7c'], 10),
    (12, ['#fcfcfc'], 8),
    (13, ['#b88c6c', '#bc9070'], 12),
    (8, ['#c8ac8c', '#c8ac88'], 8),
]
L = np.zeros((H, W), np.uint8)
R_, G_, B_ = a[..., 0], a[..., 1], a[..., 2]
graylight = (np.abs(R_ - 186) <= 8) & (np.abs(G_ - 195) <= 8) & (B_ >= 177) & (B_ <= 192) & mask
L[graylight] = 15
grassm = (np.abs(R_ - 183) <= 9) & (np.abs(G_ - 199) <= 8) & (B_ >= 158) & (B_ <= 176) & mask & (L == 0)
L[grassm] = 1
del R_, G_, B_
for lab_, cols, tol in BASE:
    mm_ = np.zeros((H, W), bool)
    for c_ in cols:
        mm_ |= near(c_, tol)
    L[mm_ & (L == 0) & mask] = lab_
unknown = (L == 0) & mask
solid_other = cv2.morphologyEx(unknown.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)).astype(bool)
L[solid_other] = 14                                # EPDM, quadras etc. (mantém cor)
F = (sym.astype(bool) | dark_d | pergola | lampsym.astype(bool) | (unknown & ~solid_other)) & mask
src = mask & ~F
_, (iy, ix) = nd.distance_transform_edt(~src, return_indices=True)
L[F] = L[iy[F], ix[F]]
clean = a.copy()
clean[F] = a[iy[F], ix[F]]
del iy, ix

# campo de futebol: retângulo da faixa branca; linhas pretas da planta viram marcações brancas
wc = near('#fcfcfc', 8)
wl_, wn_ = nd.label(wc)
fc = (int(1406 * K), int(775 * K))
cms = nd.center_of_mass(wc, wl_, range(1, wn_ + 1))
szs = nd.sum(wc, wl_, range(1, wn_ + 1))
cand = [(np.hypot(cy_ - fc[1], cx_ - fc[0]), i + 1) for i, ((cy_, cx_), sz) in enumerate(zip(cms, szs)) if sz > 5000]
fid = min(cand)[1]
ys_, xs_ = np.nonzero(wl_ == fid)
FIELD_RECT = cv2.minAreaRect(np.stack([xs_, ys_], 1).astype(np.float32))
fr_in = (FIELD_RECT[0], (FIELD_RECT[1][0] - 2 * 13 * K, FIELD_RECT[1][1] - 2 * 13 * K), FIELD_RECT[2])
field_in = np.zeros((H, W), np.uint8)
cv2.fillPoly(field_in, [cv2.boxPoints(fr_in).astype(np.int32)], 1)
field_in = field_in.astype(bool)
L[field_in] = 2
field_lines = field_in & (lum < 120)
print('campo (m)', FIELD_RECT[1][0] * S, FIELD_RECT[1][1] * S, FIELD_RECT[2])

# ---------------------------------------------------------------- avenida (Av. Pedro Friggi)
ROAD_C = np.array(fpx(941.5, 3231.5))
ang = math.radians(-15.3)
ROAD_D = np.array([math.cos(ang), math.sin(ang)])
ROAD_N = np.array([-ROAD_D[1], ROAD_D[0]])
yy, xx = np.mgrid[0:H, 0:W]
road_v = ((xx - ROAD_C[0]) * ROAD_N[0] + (yy - ROAD_C[1]) * ROAD_N[1]) * S   # metros
road_band = np.abs(road_v) < 12.6
del yy, xx

# ---------------------------------------------------------------- classificação e cores realistas
classes = np.zeros((H, W), np.uint8)   # 0 fora,1 grama,2 água,3 caminho,4 duro/outros,5 campo,6 areia,7 deck,8 asfalto
REAL = {2: '#4f8b3b', 3: '#3a4836', 4: '#b0604a', 5: '#d8cfbf', 6: '#cd955a', 7: '#a2a59d', 8: '#e2cc9c',
        9: '#b8b6ae', 10: '#bdbcb5', 11: '#929089', 12: '#e6e3dc', 13: '#8b5d3c', 15: '#c4c2b6'}
CLS = {1: 1, 2: 5, 3: 2, 4: 3, 5: 3, 6: 3, 7: 3, 8: 6, 9: 4, 10: 4, 11: 4, 12: 4, 13: 7, 14: 4, 15: 3}
out = clean.astype(np.float32)
for lab_, cls in CLS.items():
    m = (L == lab_) & mask
    classes[m] = cls
    if lab_ in REAL:
        out[m] = hexc(REAL[lab_])
rest = (L == 14) & mask
asph = road_band & mask & (L == 10)
classes[asph] = 8
out[asph] = hexc('#45474a')
curb = road_band & mask & (L == 11)
out[curb] = hexc('#9a9890')
hsvf = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
hsvf[..., 1][rest] = np.clip(hsvf[..., 1][rest] * 1.35, 0, 255)
hsvf[..., 2][rest] = hsvf[..., 2][rest] * 0.93
out = cv2.cvtColor(hsvf.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32)
fl_dil = cv2.dilate(field_lines.astype(np.uint8), np.ones((2, 2), np.uint8)).astype(bool)
out[fl_dil] = (232, 234, 228)
grass = classes == 1
out[grass] = hexc('#6f8f45')          # tom base, detalhado no shader
out[~mask] = 0
del hsvf

# ---------------------------------------------------------------- exporta texturas do parque

water0 = (classes == 2)
water_cl = cv2.morphologyEx(water0.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))).astype(bool) & mask
gaps = water_cl & ~water0 & ~road_band
water = water_cl & ~road_band
water = cv2.GaussianBlur(water.astype(np.float32), (0, 0), 3) > 0.5
out[water] = hexc('#3a4430')
bank = cv2.dilate(water.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool) & ~water & (classes == 1)
out[bank] = hexc('#55603a')
alb = np.clip(out, 0, 255).astype(np.uint8)
half = H // 2
Image.fromarray(alb[:half]).save(os.path.join(OUT, 'park_a.jpg'), quality=90)
Image.fromarray(alb[half:]).save(os.path.join(OUT, 'park_b.jpg'), quality=90)
water_soft = cv2.GaussianBlur(water.astype(np.float32), (0, 0), 1.2)
hard = np.isin(classes, [3, 4, 5, 6, 7, 8])
MW, MH = W // 2, H // 2
masks = np.zeros((MH, MW, 4), np.uint8)
masks[..., 0] = cv2.resize((grass * 255).astype(np.uint8), (MW, MH), interpolation=cv2.INTER_AREA)
masks[..., 1] = cv2.resize((water_soft * 255).astype(np.uint8), (MW, MH), interpolation=cv2.INTER_AREA)
masks[..., 2] = cv2.resize((np.isin(classes, [3, 4, 7, 8]) * 255).astype(np.uint8), (MW, MH), interpolation=cv2.INTER_AREA)
masks[..., 3] = cv2.resize((mask * 255).astype(np.uint8), (MW, MH), interpolation=cv2.INTER_AREA)
Image.fromarray(masks, 'RGBA').save(os.path.join(OUT, 'park_masks.png'))

# minimapa (planta limpa, sem árvores apagadas: usa planta original reduzida)
mini_src = np.asarray(Image.open(os.path.join(SRC, 'implantacao.png')).convert('RGB').resize((W // 3, H // 3), Image.LANCZOS))
mm = (cv2.resize(mask.astype(np.uint8), (W // 3, H // 3), interpolation=cv2.INTER_NEAREST) > 0)
mini = np.zeros((H // 3, W // 3, 4), np.uint8)
mini[..., :3] = mini_src
mini[..., 3] = mm * 255
Image.fromarray(mini, 'RGBA').save(os.path.join(OUT, 'minimap.png'))

# ---------------------------------------------------------------- mundo estendido
MARGIN = 260.0
PW, PH = W * S, H * S
WX0, WX1 = -PW / 2 - MARGIN, PW / 2 + MARGIN
WZ0, WZ1 = -PH / 2 - MARGIN, PH / 2 + MARGIN

# distância (m) até o parque e até a água, em grade de 1 m
G = 1.0
GW, GH = int((WX1 - WX0) / G), int((WZ1 - WZ0) / G)
def world_grid_from_park(arr, fill=0):
    """reamostra array do parque (H,W) para grade-mundo de G metros"""
    gx = (np.arange(GW) * G + WX0 + G / 2) / S + CX
    gy = (np.arange(GH) * G + WZ0 + G / 2) / S + CY
    mx = np.clip(gx.astype(int), 0, W - 1); my = np.clip(gy.astype(int), 0, H - 1)
    res = arr[my][:, mx]
    inside = ((gx >= 0) & (gx < W))[None, :] & ((gy >= 0) & (gy < H))[:, None]
    return np.where(inside, res, fill)

park_g = world_grid_from_park(mask, False)
water_g = world_grid_from_park(water, False)
d_park = nd.distance_transform_edt(~park_g) * G           # m fora do parque
d_water = nd.distance_transform_edt(~water_g) * G

gxw = np.arange(GW) * G + WX0 + G / 2
gzw = np.arange(GH) * G + WZ0 + G / 2
GX, GZ = np.meshgrid(gxw, gzw)
rc = px2w(*ROAD_C)
road_vg = (GX - rc[0]) * ROAD_N[0] + (GZ - rc[1]) * ROAD_N[1]
road_ug = (GX - rc[0]) * ROAD_D[0] + (GZ - rc[1]) * ROAD_D[1]

# ---------------------------------------------------------------- relevo (fundo de vale)
def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)
AMPH_C = px2w(*fpx(1957, 436))
# o piso do parque vem dos modelos SketchUp (plano em y=0, córrego modelado a -0,74):
# o terreno procedural fica logo abaixo dentro do parque e sobe suavemente no entorno urbano
d_in = nd.distance_transform_edt(park_g) * G
h_out = np.minimum(d_park, 160) * 0.035 * smooth(0, 40, d_park)
h_in = -0.12 - 1.9 * smooth(2, 6, d_in)
h = np.where(park_g, h_in, h_out)
# avenida: aterro nivelado sobre o córrego (galeria); dentro do parque a faixa é recortada dos modelos
tb = smooth(14, 19, np.abs(road_vg))
h_road = np.where(park_g, -0.06, h_out)
h = h * tb + h_road * (1 - tb)

# suaviza levemente e reduz para grade de 2 m
h = np.where(park_g & (np.abs(road_vg) > 19), h, nd.gaussian_filter(h, 0.8))
HG = 2.0
step = int(HG / G)
hh = h[::step, ::step].astype(np.float32)
hh.tofile(os.path.join(OUT, 'height.bin'))
print('heightmap', hh.shape, hh.min(), hh.max())

# ---------------------------------------------------------------- textura do entorno (0,5 m/px)
OG = 0.5
OW, OH = int((WX1 - WX0) / OG), int((WZ1 - WZ0) / OG)
def up(arr):  # grade 1 m -> 0,5 m
    return cv2.resize(arr.astype(np.float32), (OW, OH), interpolation=cv2.INTER_LINEAR)
dpk = up(d_park)
rv = up(road_vg); ru = up(road_ug)
GXo = up(GX); GZo = up(GZ)

# grade urbana alinhada à avenida
BU, BV = 118.0, 52.0
gu = np.mod(ru + 37.0, BU); gv = np.mod(rv - 21.0, BV)
street = ((gu < 10) | (gv < 9)) & (dpk > 14)
perim = (dpk > 3.5) & (dpk < 12.5)
perim_side = ((dpk > 1.2) & (dpk <= 3.5)) | ((dpk >= 12.5) & (dpk < 14.5))
street_side = (((gu >= 10) & (gu < 12)) | ((gu > BU - 2)) | ((gv >= 9) & (gv < 11)) | (gv > BV - 2)) & (dpk > 14.5)
aven = np.abs(rv) < 10.4
aven_med = np.abs(rv) < 2.05
aven_side = (np.abs(rv) >= 10.4) & (np.abs(rv) < 12.4)

noise = cv2.GaussianBlur(rng.random((OH, OW)).astype(np.float32), (0, 0), 3) - 0.5
ot = np.zeros((OH, OW, 3), np.float32)
lot_col = np.array([[128, 118, 98], [118, 126, 88], [140, 128, 108], [104, 118, 78]], np.float32)
cell = (np.floor((ru + 37) / 10).astype(int) * 7 + np.floor((rv - 21) / 22.5).astype(int) * 13) % 4
ot[:] = lot_col[cell]
ot[street_side | perim_side] = (156, 152, 144)
ot[street | perim] = (66, 68, 70)
ot[aven_side] = (150, 148, 140)
ot[aven] = (62, 64, 67)
ot[aven_med & ~aven_side] = (96, 118, 66)
ot += noise[..., None] * 28
ot[dpk <= 0.6] = 0
Image.fromarray(np.clip(ot, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'outside.jpg'), quality=86)

# ---------------------------------------------------------------- casas do entorno
houses = []
street_trees = []
for iu in range(-12, 13):
    for iv in range(-25, 26):
        for side in (0, 1):
            for k in range(10):
                u = iu * BU - 37.0 + 10 + 1.5 + k * 10.4 + 5.2 - BU * 0.0
                # dentro do bloco: faixa [10, BU] em u, [9, BV] em v
                if u - iu * BU + 37.0 > BU - 3:
                    continue
                v0 = iv * BV + 21.0 + 9
                v = v0 + (10.5 if side == 0 else BV - 9 - 10.5) + 0.0
                cxw = rc[0] + ROAD_D[0] * u + ROAD_N[0] * v
                czw = rc[1] + ROAD_D[1] * u + ROAD_N[1] * v
                if not (WX0 + 12 < cxw < WX1 - 12 and WZ0 + 12 < czw < WZ1 - 12):
                    continue
                gi = int((czw - WZ0) / G); gj = int((cxw - WX0) / G)
                if d_park[gi, gj] < 21 or abs(road_vg[gi, gj]) < 26:
                    continue
                if rng.random() < 0.07:
                    continue   # terreno vazio
                w = rng.uniform(7.0, 9.6); dpt = rng.uniform(8, 15)
                floors = 1 if rng.random() < 0.62 else 2
                face = 1 if side == 0 else -1
                # recuo em direção à rua
                off = face * (-(10.5 - dpt / 2 - rng.uniform(1.5, 4.5)))
                hx = cxw + ROAD_N[0] * off; hz = czw + ROAD_N[1] * off
                houses.append([round(hx, 2), round(hz, 2), round(w, 2), round(dpt, 2),
                               round(math.atan2(ROAD_D[1], ROAD_D[0]), 4), floors,
                               int(rng.integers(0, 12)), int(rng.random() < 0.55), face])
                if rng.random() < 0.16:
                    sv = v0 - 0.8 if side == 0 else v0 + BV - 9 - 0.2 - 1.0
                    tx = rc[0] + ROAD_D[0] * u + ROAD_N[0] * (v0 + (0.9 if side == 0 else BV - 10.9))
                    tz = rc[1] + ROAD_D[1] * u + ROAD_N[1] * (v0 + (0.9 if side == 0 else BV - 10.9))
                    street_trees.append([round(tx, 2), round(tz, 2)])
print('casas', len(houses))

# ---------------------------------------------------------------- rede de caminhos (NPCs, iluminação)
pathm = (classes == 3)
pathm = cv2.morphologyEx(pathm.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8)).astype(bool)
pathm &= ~(road_band)
DS = 4
pm_s = cv2.resize(pathm.astype(np.uint8), (W // DS, H // DS), interpolation=cv2.INTER_AREA) > 0
pm_s = nd.binary_opening(pm_s, iterations=1)
pd = nd.distance_transform_edt(pm_s)
sk = skeletonize(pm_s)
ys, xs = np.nonzero(sk)
idx = -np.ones(sk.shape, np.int32)
idx[ys, xs] = np.arange(len(xs))
nodes = []
for x, y in zip(xs, ys):
    nodes.append([round(v, 2) for v in px2w((x + 0.5) * DS, (y + 0.5) * DS)] + [round(float(pd[y, x]) * DS * S, 2)])
edges = []
for i, (x, y) in enumerate(zip(xs, ys)):
    for dx, dy in ((1, 0), (0, 1), (1, 1), (-1, 1)):
        x2, y2 = x + dx, y + dy
        if 0 <= x2 < sk.shape[1] and 0 <= y2 < sk.shape[0] and idx[y2, x2] >= 0:
            edges.append([i, int(idx[y2, x2])])
print('nós de caminho', len(nodes))

# luminárias ao longo dos caminhos (~26 m)
lamps = []
for x, y in lamps_px:
    wx, wz = px2w(x, y)
    lamps.append([round(wx, 2), round(wz, 2), 1])
taken = np.zeros_like(sk)
order = np.argsort(xs * 0 + ys)
placed = []
for i in rng.permutation(len(xs)):
    x, y = xs[i], ys[i]
    wx, wz = px2w((x + .5) * DS, (y + .5) * DS)
    if any((wx - p[0]) ** 2 + (wz - p[1]) ** 2 < 26 ** 2 for p in placed):
        continue
    placed.append((wx, wz))
    hw = pd[y, x] * DS * S
    # desloca para a borda do caminho (perpendicular aprox.)
    nb = [(xs[j], ys[j]) for j in range(max(0, i - 0), i + 1)]
    lamps.append([round(wx, 2), round(wz, 2), 0, round(hw + 0.6, 2)])
print('luminárias', len(lamps))

# ---------------------------------------------------------------- decks, pergolados e pontes
def comps_of(m, minarea):
    lab, n = nd.label(m)
    res = []
    for i, sl in enumerate(nd.find_objects(lab)):
        comp = lab[sl] == i + 1
        if comp.sum() < minarea:
            continue
        ys, xs = np.nonzero(comp)
        res.append((xs + sl[1].start, ys + sl[0].start, comp, sl))
    return res

decks = []
deckm = (classes == 7) | pergola
deckm = cv2.morphologyEx(deckm.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
cnts, _ = cv2.findContours(deckm, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
for c in cnts:
    if cv2.contourArea(c) * S * S < 20:
        continue
    c = cv2.approxPolyDP(c, 1.5, True)[:, 0, :]
    decks.append([[round(v, 2) for v in px2w(*p)] for p in c])
print('decks', len(decks))

pergolas = []
for xs_, ys_, comp, sl in comps_of(pergola, int(7 / (S * S))):
    (rx, ry), (rw, rh), ang_ = cv2.minAreaRect(np.stack([xs_, ys_], 1).astype(np.float32))
    if max(rw, rh) * S > 9 or min(rw, rh) * S < 2.2 or max(rw, rh) / max(1, min(rw, rh)) > 1.7:
        continue
    wx, wz = px2w(rx, ry)
    if any((wx - p_[0]) ** 2 + (wz - p_[1]) ** 2 < 9 for p_ in pergolas):
        continue
    pergolas.append([round(wx, 2), round(wz, 2), round(rw * S, 2), round(rh * S, 2), round(math.radians(ang_), 4)])
print('pergolados', len(pergolas))

# pontes sobre o córrego: lacunas do desenho da água nas travessias de caminhos
from scipy.spatial import cKDTree
wsk = skeletonize(water0)
wy, wx = np.nonzero(wsk)
wpts = np.stack([wx, wy], 1).astype(float)
kt = cKDTree(wpts)
wdist = nd.distance_transform_edt(water_cl)
bridges = []
for xs_, ys_, comp, sl in comps_of(gaps, int(4 / (S * S))):
    P = np.array([xs_.mean(), ys_.mean()])
    nb = kt.query_ball_point(P, 18 / S)
    if len(nb) < 5:
        continue
    q = wpts[nb] - wpts[nb].mean(0)
    _, _, vt = np.linalg.svd(q)
    t = vt[0]
    ext = (np.stack([xs_, ys_], 1) - P) @ t
    width = (ext.max() - ext.min()) * S
    if width < 1.8:
        continue
    # largura local do córrego (máx. distância transversal)
    nrm = np.array([-t[1], t[0]])
    hw = 0
    for k_ in range(1, int(9 / S)):
        q2 = P + nrm * k_
        if not water_cl[int(q2[1]), int(q2[0])]:
            break
        hw = k_
    hw2 = 0
    for k_ in range(1, int(9 / S)):
        q2 = P - nrm * k_
        if not water_cl[int(q2[1]), int(q2[0])]:
            break
        hw2 = k_
    span = (hw + hw2) * S + 4.5
    Pc = P + nrm * (hw - hw2) / 2
    wx_, wz_ = px2w(*Pc)
    bridges.append([round(wx_, 2), round(wz_, 2), round(math.atan2(t[1], t[0]), 4), round(span, 2), round(min(max(width, 2.5), 4.5), 2)])
print('pontes', len(bridges))

# ---------------------------------------------------------------- limites e meta
cnts, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
c = max(cnts, key=cv2.contourArea)
c = cv2.approxPolyDP(c, 2.0, True)[:, 0, :]
boundary = [[round(v, 2) for v in px2w(*p)] for p in c]

meta = dict(
    scale_m_per_px_original=S0, park_w=PW, park_h=PH,
    world=dict(x0=WX0, x1=WX1, z0=WZ0, z1=WZ1),
    height=dict(nx=int(hh.shape[1]), nz=int(hh.shape[0]), cell=HG, x0=WX0, z0=WZ0),
    park_tex=dict(x0=-PW / 2, x1=PW / 2, z0=-PH / 2, z1=PH / 2, split=half / H),
    road=dict(c=list(px2w(*ROAD_C)), d=ROAD_D.tolist(), n=ROAD_N.tolist()),
    amph=list(AMPH_C),
    water_level=-1.05,
)
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), indent=1)
json.dump(dict(trees=trees, street_trees=street_trees, houses=houses, lamps=lamps, benches=benches,
               decks=decks, pergolas=pergolas, bridges=bridges, boundary=boundary,
               paths=dict(nodes=nodes, edges=edges)),
          open(os.path.join(OUT, 'world.json'), 'w'), separators=(',', ':'))
print('ok')
