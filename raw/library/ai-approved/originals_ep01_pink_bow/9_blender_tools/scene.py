import bpy, bmesh, math, json, sys, os
from mathutils import Vector, Matrix, Euler
from bpy_extras.object_utils import world_to_camera_view
args=json.loads(sys.argv[sys.argv.index('--')+1])
W,L=args['W'],args['L']; CY=args['cluster_y']; OUT=args['out']; RES=args.get('res',[1600,2430]); SAMPLES=args.get('samples',48)
D=os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=SAMPLES; sc.cycles.use_denoising=True
sc.render.film_transparent=True; sc.view_settings.view_transform='Standard'
sc.render.resolution_x,sc.render.resolution_y=RES; sc.render.resolution_percentage=100
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'
def lin(c): return tuple(((v/255)**2.2) for v in c)+(1,)
def mat(name,col,rough=0.5,trans=0,ior=1.45,spec=0.3,tex=None,alpha_tex=False):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; p=nt.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value=lin(col); p.inputs['Roughness'].default_value=rough
    p.inputs['Transmission Weight'].default_value=trans; p.inputs['IOR'].default_value=ior
    p.inputs['Specular IOR Level'].default_value=spec
    if tex:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(os.path.join(D,tex))
        nt.links.new(t.outputs['Color'],p.inputs['Base Color'])
        if alpha_tex:
            nt.links.new(t.outputs['Alpha'],p.inputs['Alpha']); m.blend_method='HASHED' if hasattr(m,'blend_method') else None
    return m
M_mat=mat('placemat',(255,255,255),0.65,tex='placemat.png')
M_plate=mat('plate',(232,132,182),0.5,spec=0.3)
M_bow=mat('pbow',(255,255,255),0.6,tex='paperbow.png',alpha_tex=True)
M_wood=mat('wood',(228,200,160),0.7)
M_hat=mat('hat',(238,122,178),0.6)
M_rib=mat('rib',(242,92,160),0.35,spec=0.5)
M_glass=mat('glass',(255,255,255),0.03,trans=1.0,ior=1.4,spec=0.5)
M_cap=mat('cap',(230,80,150),0.35)
M_label=mat('label',(246,170,210),0.5)
M_catch=mat('catch',(255,255,255),0.8)
cols={}
for n in ['back','front','misc','catch']:
    c=bpy.data.collections.new(n); sc.collection.children.link(c); cols[n]=c
def link(o,cn):
    for c in o.users_collection: c.objects.unlink(o)
    cols[cn].objects.link(o)
def P(x,y,z=0): return Vector((x/100,(L-y)/100,z/100))
def lathe(name,prof,segs=64,material=None):
    me=bpy.data.meshes.new(name); bm=bmesh.new()
    rings=[]
    for (r,z) in prof:
        ring=[bm.verts.new((r/100*math.cos(2*math.pi*i/segs),r/100*math.sin(2*math.pi*i/segs),z/100)) for i in range(segs)]
        rings.append(ring)
    for a,b in zip(rings[:-1],rings[1:]):
        for i in range(segs):
            j=(i+1)%segs
            try: bm.faces.new((a[i],a[j],b[j],b[i]))
            except: pass
    bm.to_mesh(me); bm.free(); o=bpy.data.objects.new(name,me); sc.collection.objects.link(o)
    if material: o.data.materials.append(material)
    for f in o.data.polygons: f.use_smooth=True
    return o
def plane(name,sx,sy,material):
    bpy.ops.mesh.primitive_plane_add(size=1); o=bpy.context.object; o.name=name; o.scale=(sx/100,sy/100,1); o.data.materials.append(material); return o
def frame(right,away):
    # right/away are plane-coord vectors; world: x->x, y->-y
    r=Vector((right[0],-right[1],0)); a=Vector((away[0],-away[1],0)); z=Vector((0,0,1))
    return Matrix((r,a,z)).transposed().to_4x4()
def place(o,cx,cy,right,away,kx,ky,z=0,extra_rot=0):
    # kid-frame offset
    wx=cx+right[0]*kx+away[0]*ky; wy=cy+right[1]*kx+away[1]*ky
    Mx=frame(right,away)@Matrix.Rotation(extra_rot,4,'Z')
    o.matrix_world=Matrix.Translation(P(wx,wy,z))@Mx@Matrix.Diagonal(o.scale.to_4d()) if False else Matrix.Translation(P(wx,wy,z))@Mx
    return (wx,wy)
def apply_scale(o):
    bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.select_set(False)
# protos
def make_setting(cx,cy,right,away):
    grp='misc'
    m=plane('mat',42,29.7,M_mat); apply_scale(m); place(m,cx,cy,right,away,0,0,0.05); link(m,'misc')
    pl=lathe('plate',[(0,0.25),(6.3,0.25),(7.6,0.9),(8.6,1.5),(9.0,1.62)],material=M_plate)
    pcx,pcy=place(pl,cx,cy,right,away,-7,0.5,0.06); link(pl,'misc')
    # cutlery (along away axis)
    def box(sx,sy,sz,kx,ky,z):
        bpy.ops.mesh.primitive_cube_add(size=1); o=bpy.context.object; o.scale=(sx/100,sy/100,sz/100); o.data.materials.append(M_wood); apply_scale(o)
        bpy.ops.object.shade_smooth() if False else None
        place(o,cx,cy,right,away,kx,ky,z); link(o,'misc'); return o
    # spoon (right of centre) and fork (left), along away axis, crossing under the bow
    px,py=-7,0.5
    box(0.8,9.0,0.22,px+1.1,py-2.5,0.5)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1,segments=24,ring_count=12); sp=bpy.context.object; sp.scale=(0.013,0.02,0.003); sp.data.materials.append(M_wood); apply_scale(sp)
    place(sp,cx,cy,right,away,px+1.1,py+3.6,0.55); link(sp,'misc')
    box(0.8,8.0,0.22,px-1.1,py-2.8,0.5)
    box(1.6,1.6,0.22,px-1.1,py+2.0,0.52)
    for t in range(4): box(0.25,2.4,0.2,px-1.1-0.6+t*0.4,py+3.9,0.52)
    b=plane('pbow',12.4,8.7,M_bow); apply_scale(b); place(b,cx,cy,right,away,-7,-0.5,0.95); link(b,'misc')
    ox,oy=(16,2) if away==(0,-1) else (14,7)
    bx,by=cx+right[0]*ox+away[0]*oy, cy+right[1]*ox+away[1]*oy
    grpB='back' if by<CY else 'front'
    bo=lathe('bottle',[(0,0),(2.9,0.1),(3.05,0.6),(3.05,10.5),(2.7,12.3),(1.45,13.8),(1.4,14.6)],material=M_glass); bo.location=P(bx,by,0.1); link(bo,grpB)
    lb=lathe('label',[(3.08,5.5),(3.08,8.0)],material=M_label); lb.location=P(bx,by,0.1); link(lb,grpB)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=0.0158,depth=0.015); cp=bpy.context.object; cp.data.materials.append(M_cap); cp.location=P(bx,by,15.35); link(cp,grpB)
def make_hat(hx,hy):
    grpH='back' if hy<CY else 'front'
    bpy.ops.mesh.primitive_cone_add(vertices=64,radius1=0.048,radius2=0.0,depth=0.15,end_fill_type='NOTHING'); c=bpy.context.object; c.data.materials.append(M_hat)
    for f in c.data.polygons: f.use_smooth=True
    c.location=P(hx,hy,7.5); link(c,grpH)
    for sgn in (-1,1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.011,minor_radius=0.0023); t=bpy.context.object; t.scale=(1,0.45,1); t.rotation_euler=(math.radians(90),0,math.radians(20)); t.location=P(hx+sgn*1.0,hy,15.3); t.data.materials.append(M_rib); link(t,grpH)
# layout (owner's plan): side mats long side along table, end mats centred on runner, hats on runner
st=[]
for y in (21.5,67.17,112.83,158.5):
    st.append((17.25,y,(0,1),(1,0))); st.append((W-17.25,y,(0,-1),(-1,0)))
st.append((W/2,15.35,(-1,0),(0,1))); st.append((W/2,L-15.35,(1,0),(0,-1)))
for s_ in st: make_setting(*s_)
HATS=args.get('hats',[(43,37),(54,37),(65,37),(40,67.17),(68,67.17),(40,112.83),(68,112.83),(43,143),(54,143),(65,143)])
for h in HATS: make_hat(*h)
# catcher
bpy.ops.mesh.primitive_plane_add(size=1); cat=bpy.context.object; cat.scale=(W/100+0.6,L/100+0.6,1); cat.location=P(W/2,L/2,0); cat.is_shadow_catcher=True; link(cat,'catch')
# light
bpy.ops.object.light_add(type='SUN'); sun=bpy.context.object; sun.data.energy=args.get('sun',3.2); sun.data.angle=math.radians(28)
sun.rotation_euler=Euler((math.radians(18),math.radians(-12),math.radians(-20)))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(0.9,0.86,0.95,1); w.node_tree.nodes['Background'].inputs[1].default_value=0.75
# camera
tilt=math.radians(args.get('tilt',42))
bpy.ops.object.camera_add(); cam=bpy.context.object; sc.camera=cam; cam.data.type='ORTHO'; cam.data.ortho_scale=args.get('oscale',1.6)
cam.rotation_euler=(tilt,0,0)
d=Vector((0,math.sin(tilt),-math.cos(tilt)))
ctr=P(W/2,L/2,6)
cam.location=ctr-d*6
bpy.context.view_layer.update()
cor=[]
for (x,y) in [(0,0),(W,0),(W,L),(0,L)]:
    v=world_to_camera_view(sc,cam,P(x,y,0)); cor.append((v.x*RES[0],(1-v.y)*RES[1]))
json.dump(cor,open(OUT+'_corners.json','w'))
def render(show,name):
    for n,c in cols.items():
        c.hide_render = (n not in show)
    sc.render.filepath=OUT+'_'+name+'.png'; bpy.ops.render.render(write_still=True)
render(['back','misc','catch'],'back')
render(['front','catch'],'front') if args.get('front',True) else None
