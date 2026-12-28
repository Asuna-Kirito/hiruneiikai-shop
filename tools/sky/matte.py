import numpy as np,sys
from PIL import Image
from scipy.ndimage import uniform_filter,gaussian_filter,maximum_filter
Image.MAX_IMAGE_PIXELS=None
def ramp(t,stops):
  xs=[s[0] for s in stops];return np.stack([np.interp(t,xs,[int(s[1][k:k+2],16)/255 for s in stops]) for k in (0,2,4)],-1)
def paint(a,r,q=6):
  # 八个方向各取一小片高斯邻域，按平整程度加权：笔触是圆的，没有方块感
  g=a[...,:3].mean(-1)*.7+a[...,3]*.3;num=0;den=0
  for k in range(8):
    th=k*np.pi/4;dy,dx=int(round(np.sin(th)*r)),int(round(np.cos(th)*r));sh=lambda x:np.roll(np.roll(x,dy,0),dx,1)
    m=gaussian_filter(g,r*.62);v=sh(gaussian_filter(g*g,r*.62)-m*m);w=1/(1e-5+np.clip(v,0,None))**(q/4)
    mc=np.stack([sh(gaussian_filter(a[...,c],r*.62)) for c in range(4)],-1);num=num+mc*w[...,None];den=den+w
  return num/den[...,None]
STOPS=[(0,'8fb0ee'),(.3,'b4cdf8'),(.55,'d9e6ff'),(.75,'f6f4ff'),(.9,'ffffff'),(1,'ffffff')]
def cut(src,box,width,lo=.12,hi=.8,gamma=1,r=6,rim=1.5,rot=0):
  im=Image.open(src).convert('RGB');im=im.rotate(rot,Image.BICUBIC,fillcolor=im.getpixel((20,im.height//2))) if rot else im;im=im.crop(box or (0,0)+im.size);im=im.resize((width,round(im.height*width/im.width)),Image.LANCZOS)
  p=np.asarray(im).astype(np.float32)/255
  d=p[...,2]-p[...,0]
  # 天空的蓝红差：每行取高分位，再纵向平滑，适应上深下浅
  sky=np.percentile(d,97,axis=1);sky=np.maximum(gaussian_filter(sky,im.height*.08),.18)[:,None]
  a=1-d/sky;a=np.clip((a-lo)/(hi-lo),0,1)
  lum=(p[...,0]*.5+p[...,1]*.35+p[...,2]*.15)
  L=lum[a>.9];q0,q1=np.percentile(L,3),np.percentile(L,93);t=np.clip((lum-q0)/(q1-q0),0,1)**gamma
  t=np.clip(t+rim*(1-gaussian_filter(a,width*.006)),0,1) # 靠边的地方提亮：去掉抠图暗圈，也像逆光的亮边
  c=ramp(t,STOPS)
  x=np.concatenate([c,a[...,None]],-1)
  if r: x=paint(x,r)
  x=np.clip(x,0,1)
  return x
def save(x,name,q=86): Image.fromarray((x*255+.5).astype(np.uint8),'RGBA').save(name,quality=q,method=6);import os;print(name,x.shape,os.path.getsize(name)//1024,'KB')
