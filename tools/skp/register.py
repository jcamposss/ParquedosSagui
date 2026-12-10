import sys, json, numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
name, ex, ez, init_pp, init_sp = sys.argv[1], None, None, json.loads(sys.argv[2]), json.loads(sys.argv[3])
RES = 0.3; S = 0.1427
plan = np.asarray(Image.open('../src/implantacao.png').convert('L')).astype(np.float32)
top = cv2.imread(f'out_{name}_top.png', cv2.IMREAD_GRAYSCALE).astype(np.float32)
def edges(g):
    g = cv2.GaussianBlur(g, (0, 0), 1.0)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0); gy = cv2.Sobel(g, cv2.CV_32F, 0, 1)
    m = np.sqrt(gx * gx + gy * gy); m = np.clip(m / (np.percentile(m, 99) + 1e-6), 0, 1)
    return cv2.GaussianBlur(m, (0, 0), 2.0)
k = S / RES
# plan px -> top px : p_s = k * p_p + t
t = np.array(init_sp) - k * np.array(init_pp)
warp = np.array([[k, 0, t[0]], [0, k, t[1]]], np.float32)
Ep = edges(plan); Es = edges(top)
H, W = top.shape
crit = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 300, 1e-6)
# ECC: template = top, input = plan warped
# findTransformECC espera warp que leva coords do template para o input: input(x') with x' = W*x (template coords)
inv = cv2.invertAffineTransform(warp)
w = inv.astype(np.float32)
for sig in (6, 3, 1.5):
    a = cv2.GaussianBlur(Es, (0, 0), sig); b = cv2.GaussianBlur(Ep, (0, 0), sig / k)
    cc, w = cv2.findTransformECC(a, b, w, cv2.MOTION_AFFINE, crit, None, 5)
    print('ecc', sig, cc)
fw = cv2.invertAffineTransform(w)   # plan px -> top px
A = fw[:, :2]; sc = np.sqrt(abs(np.linalg.det(A))); ang = np.degrees(np.arctan2(A[1, 0], A[0, 0]))
print('scale m/px', sc * RES, 'rot deg', ang, 'shear check', A)
# overlay para conferência
wp = cv2.warpAffine(plan, fw, (W, H))
ov = np.dstack([top, top * 0.5 + wp * 0.5, wp]).clip(0, 255).astype(np.uint8)
cv2.imwrite(f'reg_{name}.png', ov)
json.dump(dict(plan_to_top=fw.tolist(), res=RES), open(f'reg_{name}.json', 'w'))
