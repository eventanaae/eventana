import numpy as np, json, sys
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0,'../v8')
def homog(src,dst):
    A=[]
    for (x,y),(u,v) in zip(src,dst):
        A.append([x,y,1,0,0,0,-u*x,-u*y,-u]); A.append([0,0,0,x,y,1,-v*x,-v*y,-v])
    _,_,Vt=np.linalg.svd(np.array(A)); return Vt[-1].reshape(3,3)
def warp(img,src_pts,dst_pts,size):
    # PIL perspective: output->input mapping
    H=homog(dst_pts,src_pts); H=H/H[2,2]
    return img.transform(size,Image.PERSPECTIVE,H.ravel()[:8].tolist(),Image.BICUBIC)
def circles_mask(size,origin,circ,feather=3):
    m=Image.new('L',size,0); d=ImageDraw.Draw(m)
    for (x,y,r) in circ: d.ellipse((origin[0]+x-r,origin[1]+y-r,origin[0]+x+r,origin[1]+y+r),fill=255)
    return m.filter(ImageFilter.GaussianBlur(feather))
def grade(r):
    a=np.array(r).astype(float); rgb=a[...,:3]
    lum=rgb.mean(2,keepdims=True); rgb=lum+(rgb-lum)*0.85
    rgb=rgb*np.array([0.965,0.905,0.985])
    rgb+=np.random.normal(0,2.2,rgb.shape)
    a[...,:3]=np.clip(rgb,0,255)
    return Image.fromarray(a.astype(np.uint8),'RGBA').filter(ImageFilter.GaussianBlur(0.7))
def comp(bare_path,prefix,Q,circ,origin,out,bow_mask=None):
    bare=Image.open(bare_path).convert('RGB'); S=bare.size
    cor=json.load(open(prefix+'_corners.json'))
    canvas=bare.convert('RGBA')
    for part in ['back','front']:
        r=Image.open(prefix+'_'+part+'.png').convert('RGBA')
        r=grade(r)
        w=warp(r,cor,Q,S)
        if part=='front':
            canvas.paste(bare,(0,0),origin if circ is None else circles_mask(S,origin,circ))
        canvas=Image.alpha_composite(canvas,w)
    if bow_mask is not None: canvas.paste(bare,(0,0),bow_mask)
    canvas.convert('RGB').save(out)
    return canvas
