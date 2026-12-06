exec(open('comp.py').read())
ns={}; exec(open('../v8/build.py').read(),ns)
import numpy as np
from scipy import ndimage
def bow_mask_R(bare):
    a=np.array(bare.convert('HSV')).astype(int); H,W=a.shape[:2]; yy,xx=np.mgrid[0:H,0:W]
    below=(yy-2980)*(2560-1840)-(xx-1840)*(2440-2980)>0
    m=(a[...,1]>45)&below&(xx>1750)&(yy>2350)
    m=ndimage.binary_closing(m,iterations=3)
    return Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))
S='/tmp/claude-0/-home-user/010ae441-61ce-5cb5-b1ed-b65df0014b7f/scratchpad/'
K=108/104
def stretch_pts(Q,cx): return [(cx+(x-cx)*K,y) for x,y in Q]
def stretch_img(im,cx):
    w,h=im.size; nw=int(round(w*K)); r=im.resize((nw,h),Image.LANCZOS); off=int(round(cx*K-cx)); return r.crop((off,0,off+w,h))
QL0=[(1465,503),(2733,498),(2448,2858),(892,2863)]; QR0=[(888,488),(2160,488),(2640,2880),(1104,2880)]
cxL=sum(p[0] for p in QL0)/4; cxR=sum(p[0] for p in QR0)/4
QL=stretch_pts(QL0,cxL); QR=stretch_pts(QR0,cxR)
bL0=Image.open('../v7/bL.png').convert('RGB'); bR0=Image.open('../v7/bR.png').convert('RGB')
bL=stretch_img(bL0,cxL); bR=stretch_img(bR0,cxR); bL.save('bLw.png'); bR.save('bRw.png')
mL=stretch_img(ns['bow_mask_L'](bL0),cxL); mR=stretch_img(bow_mask_R(bR0),cxR)
cmL=stretch_img(ns['circles_mask'](bL0.size,(1560,1120),ns['CIRC_L']),cxL); cmR=stretch_img(ns['circles_mask'](bR0.size,(1400,1120),ns['CIRC_R']),cxR)
cL=comp('bLw.png','rL',QL,None,cmL,'cL.png',bow_mask=mL)
cR=comp('bRw.png','rR',QR,None,cmR,'cR.png',bow_mask=mR)
cL.convert('RGB').crop((600,300,2950,3200)).resize((1175,1450)).save(S+'cL_z.jpg',quality=90)
cR.convert('RGB').crop((600,300,2950,3200)).resize((1175,1450)).save(S+'cR_z.jpg',quality=90)
