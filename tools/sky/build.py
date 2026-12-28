from matte import *
def soft(x,l=0,r=0,t=0,b=0):
  h,w=x.shape[:2];X=np.arange(w)/w;Y=np.arange(h)/h;m=np.ones((h,w))
  f=lambda v:np.clip(v,0,1)**2*(3-2*np.clip(v,0,1))
  if l:m*=f(X/l)[None]
  if r:m*=f((1-X)/r)[None]
  if t:m*=f(Y/t)[:,None]
  if b:m*=f((1-Y)/b)[:,None]
  x=x.copy();x[...,3]*=m;return x
def pc(i,l,t,r,b):
  im=Image.open(f'raw/{i}.jpg');return tuple(int(v) for v in (im.width*l,im.height*t,im.width*r,im.height*b))
trim=lambda x,n=14:x[n:-n,n:-n]
near=soft(trim(cut('raw/82.jpg',pc(82,0,.3,1,.9),2600,r=6)),t=.05,b=.3)
mid=soft(trim(cut('raw/5.jpg',pc(5,0,.24,1,1),2400,r=5)),t=.04,b=.25)
mid=mid[:, :]
# 右上角混进来的另一朵云去掉
h,w=mid.shape[:2];yy,xx=np.mgrid[0:h,0:w];mid[...,3]*=1-np.clip((xx/w-.87)/.05,0,1)*np.clip((.42-yy/h)/.06,0,1)
one=soft(trim(cut('raw/3.jpg',None,1500,r=5,rot=24,lo=.2)),l=.04,r=.04,t=.04,b=.04)
from scipy.ndimage import label,binary_dilation
lb,_=label(one[...,3]>.5);big=np.argmax(np.bincount(lb.ravel())[1:])+1;one[...,3]*=np.clip(gaussian_filter(binary_dilation(lb==big,iterations=34).astype(float),14)*1.3,0,1) # 只留主体周围，去掉旋转留下的边角
h,w=mid.shape[:2];yy,xx=np.mgrid[0:h,0:w];mid[...,3]*=1-np.clip((xx/w-.92)/.03,0,1)*np.clip((.52-yy/h)/.05,0,1)
def tight(x):
  ys,xs=np.where(x[...,3]>.03);return x[ys.min():ys.max()+1,xs.min():xs.max()+1]
OUT=sys.argv[1]+'/'
def both(x,n,small):
  save(x,OUT+n+'.webp',82);im=Image.fromarray((x*255+.5).astype(np.uint8),'RGBA');im.resize((small,round(im.height*small/im.width)),Image.LANCZOS).save(OUT+n+'-s.webp',quality=80,method=6)
both(near,'near',1300);both(mid,'mid',1200);both(tight(one),'one',560)
