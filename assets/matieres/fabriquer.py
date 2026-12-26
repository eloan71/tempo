import numpy as np
from PIL import Image
def noise(h,w,fy,fx,rng):
    # bruit périodique lissé : se répète sans couture
    g=rng.random((fy,fx)); y=np.arange(h)*fy/h; x=np.arange(w)*fx/w
    y0=y.astype(int);x0=x.astype(int); s=lambda t:t*t*(3-2*t)
    ty=s(y-y0)[:,None];tx=s(x-x0)[None]
    a=g[y0%fy][:,x0%fx];b=g[y0%fy][:,(x0+1)%fx];c=g[(y0+1)%fy][:,x0%fx];d=g[(y0+1)%fy][:,(x0+1)%fx]
    return (a*(1-tx)+b*tx)*(1-ty)+(c*(1-tx)+d*tx)*ty
N=480
def wood(name,dark,light,rings,pore,seed):
    r=np.random.default_rng(seed)
    X=np.arange(N)[None]/N
    # fil vertical : les cernes ondulent lentement le long de la planche
    warp=noise(N,N,2,4,r)*1.5+noise(N,N,4,9,r)*.35+noise(N,N,9,40,r)*.05
    p=(X*rings+warp*2)%1
    ring=np.where(p<.82,p/.82,(1-p)/.18)**1.7
    fib=noise(N,N,6,240,r)*.55+noise(N,N,14,160,r)*.45
    tone=noise(N,N,2,5,r)
    po=(noise(N,N,34,240,r)>.86)*noise(N,N,10,60,r)
    v=np.clip(.62-.33*ring+.34*(fib-.5)+.34*(tone-.5)-pore*po,0,1)[...,None]
    im=np.array(dark)*(1-v)+np.array(light)*v
    Image.fromarray(im.clip(0,255).astype('uint8')).save(f'{name}.jpg',quality=72)
wood('noyer',(38,20,12),(104,64,40),5,.5,3)
wood('acajou',(112,60,32),(178,112,68),4,.35,8)
wood('erable',(205,164,110),(243,215,168),3,.12,5)
r=np.random.default_rng(1);n=256
f=(noise(n,n,128,40,r)+noise(n,n,40,128,r)+noise(n,n,128,128,r))/3+ (noise(n,n,5,5,r)-.5)*.12
v=(f-.5)[...,None]*20
Image.fromarray((np.array((24,68,50))+v).clip(0,255).astype('uint8')).save('feutre.jpg',quality=70)
s=[Image.open(x+'.jpg').resize((400,400)) for x in('noyer','acajou','erable','feutre')]
m=Image.new('RGB',(1600,400));[m.paste(q,(i*400,0)) for i,q in enumerate(s)];m.save('all.png')
