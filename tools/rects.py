import sys, json, numpy as np, cv2
from PIL import Image
from collections import Counter
Image.MAX_IMAGE_PIXELS=None
a=np.asarray(Image.open('tools/src/implantacao.png').convert('RGB')).astype(int)
S=0.14097; CX,CY=1720,4049
def w(x,y): return [round((x-CX)*S,2), round((y-CY)*S,2)]
def pal(b):
    x0,y0,x1,y1=b; sub=a[y0:y1,x0:x1].reshape(-1,3)//4*4
    return [('#%02x%02x%02x'%k,v) for k,v in Counter(map(tuple,sub)).most_common(14)]
def rect(b, cols, tol, close=5):
    x0,y0,x1,y1=b; sub=a[y0:y1,x0:x1]
    m=np.zeros(sub.shape[:2],bool)
    for c in cols:
        cc=np.array([int(c[i:i+2],16) for i in (1,3,5)]); m|=np.abs(sub-cc).max(2)<=tol
    m=cv2.morphologyEx(m.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((close,close),np.uint8))
    n,lab,st,cen=cv2.connectedComponentsWithStats(m,8)
    i=1+np.argmax(st[1:,4]); ys,xs=np.where(lab==i)
    (cx,cy),(rw,rh),ang=cv2.minAreaRect(np.stack([xs+x0,ys+y0],1).astype(np.float32))
    return dict(c=w(cx,cy), size=[round(rw*S,2),round(rh*S,2)], ang=round(np.radians(ang),4), px=[round(cx),round(cy)])
if sys.argv[1]=='pal':
    for b in json.loads(sys.argv[2]): print(b, pal(b))
if sys.argv[1]=='go':
    F={
     'poli_n':([1010,200,1280,460],['#8cb8d4','#d8ac8c','#a4c89c','#90bcd4','#8cb8d0'],8),
     'half_courts':([1880,570,2130,790],['#90acc8','#90accc','#e4bcac','#94acc8'],8),
     'canino':([1590,190,1790,330],['#84b49c','#84b09c','#84b4a0','#88b4a0','#80b09c'],6),
     'academia':([1680,200,1830,370],['#e8e8e8','#e4e4e4','#e8e8ec'],6),
     'multiuso':([20,5620,400,5900],['#c4c8cc','#c4c4cc','#c0c4c8','#c4c8d0','#c0c4cc','#c4c4c8','#c8ccd0','#c8c8d0'],5),
     'poli_s':([100,6600,560,6900],['#8cb8d4','#d8ac8c','#a4c89c','#8cb8d0','#90bcd4'],8),
     'sand_s':([60,6000,520,6450],['#f4e4c4','#f4e4c0'],6),
     'sand_a':([860,320,1100,560],['#f4e4c4','#f4e4c0'],6),
     'sand_b':([1180,180,1430,430],['#f4e4c4','#f4e4c0'],6),
     'piscina':([700,640,880,820],['#d8c8b0','#dcccb4','#d8ccb4','#dcd0b8','#d4c8b0'],6),
     'quiosque':([700,600,880,820],['#b45414','#b05414'],10),
     'epdm_n':([690,880,1000,1150],['#cca4cc','#d0a8cc','#cca8cc','#cca4c8'],8),
     'areia_n':([1000,1150,1250,1350],['#c8ac8c','#c8ac88','#c4ac88','#c8b08c'],6),
     'grama_n':([930,1000,1100,1260],['#84b49c','#84b09c','#84b4a0','#88b4a0','#80b09c'],6),
     'escola':([0,6700,700,8000],['#e0e0e0'],4),
     'grama_s':([350,7100,560,7350],['#84b49c','#84b09c','#84b4a0','#88b4a0','#80b09c'],6),
     'areia_s':([350,6950,560,7200],['#c8ac8c','#c8ac88','#c4ac88','#c8b08c'],6),
     'pingpong_1':([900,560,1030,700],['#90bc94','#8cbc94','#94bc98'],8),
     'pingpong_2':([1350,200,1480,330],['#90bc94','#8cbc94','#94bc98'],8),
     'admin':([1180,540,1350,690],['#fcfcfc'],6,9),
     'arquibancada':([1520,1020,1820,1260],['#887c7c','#787c7c','#6c6464','#7c7070','#8c8484'],24,7),
    }
    out={}
    for k,v in F.items():
        try: out[k]=rect(*v)
        except Exception as e: print('fail',k,e)
    for k,v in out.items(): print(k,v)
    json.dump(out,open('public/data/rects.json','w'),indent=0)
