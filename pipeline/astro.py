"""Frames, observer geometry and catalogue loading. All internal vectors are in the mean equator of date."""
import numpy as np, math
MU=398600.4418; RE=6378.137; J2=1.08262668e-3; WE=7.2921150e-5
F=1/298.257223563; E2=F*(2-F)
# The per-night characterisation files mix up station sites, so the registry coordinates are used.
SITES={4:(36.970648,22.146465,6.0),7:(53.1094,6.1076,46.0),11:(52.8344,6.3785,10.0),12:(36.9705402,22.1464347,20.579),
13:(37.2592424,22.5874235,1441.31),14:(36.9708,22.14646,20.0),15:(52.0,4.198,1.234),18:(51.99155,4.1989,56.0)}

def jd(t):  # unix seconds -> jd
    return 2440587.5+np.asarray(t)/86400.0

def site_ecef(lat,lon,h):
    la,lo=math.radians(lat),math.radians(lon)
    n=RE/math.sqrt(1-E2*math.sin(la)**2); h/=1000
    return np.array([(n+h)*math.cos(la)*math.cos(lo),(n+h)*math.cos(la)*math.sin(lo),(n*(1-E2)+h)*math.sin(la)])

def gmst(t):
    d=jd(t)-2451545.0
    return np.radians((280.46061837+360.98564736629*d)%360)

def prec(t):
    """Rotation J2000 -> mean of date (IAU76)."""
    T=(float(jd(t))-2451545.0)/36525
    s=math.pi/180/3600
    ze=(2306.2181*T+0.30188*T*T+0.017998*T**3)*s
    z=(2306.2181*T+1.09468*T*T+0.018203*T**3)*s
    th=(2004.3109*T-0.42665*T*T-0.041833*T**3)*s
    def r3(a): c,s_=math.cos(a),math.sin(a); return np.array([[c,s_,0],[-s_,c,0],[0,0,1]])
    def r2(a): c,s_=math.cos(a),math.sin(a); return np.array([[c,0,-s_],[0,1,0],[s_,0,c]])
    return r3(-z)@r2(th)@r3(-ze)

def radec2v(ra,dec):
    ra,dec=np.radians(ra),np.radians(dec)
    return np.stack([np.cos(dec)*np.cos(ra),np.cos(dec)*np.sin(ra),np.sin(dec)],-1)

def v2radec(v):
    v=v/np.linalg.norm(v,axis=-1,keepdims=True)
    return np.degrees(np.arctan2(v[...,1],v[...,0]))%360, np.degrees(np.arcsin(np.clip(v[...,2],-1,1)))

def obs_pos(ecef,t):
    """Observer position and velocity in of-date inertial frame."""
    g=gmst(t); c,s=np.cos(g),np.sin(g)
    x=c*ecef[0]-s*ecef[1]; y=s*ecef[0]+c*ecef[1]; z=np.full_like(x,ecef[2])
    r=np.stack([x,y,z],-1); v=np.stack([-WE*y,WE*x,np.zeros_like(x)],-1)
    return r,v

def unit(v): return v/np.linalg.norm(v,axis=-1,keepdims=True)
def ang(a,b): return np.degrees(np.arctan2(np.linalg.norm(np.cross(a,b),axis=-1),np.sum(a*b,-1)))

def sun_vec(t):
    d=jd(t)-2451545.0
    g=np.radians(357.529+0.98560028*d); L=np.radians(280.459+0.98564736*d)
    lam=L+np.radians(1.915)*np.sin(g)+np.radians(0.020)*np.sin(2*g); e=np.radians(23.439-3.6e-7*d)
    return np.stack([np.cos(lam),np.cos(e)*np.sin(lam),np.sin(e)*np.sin(lam)],-1)

def elems(r,v):
    rn=np.linalg.norm(r,axis=-1); v2=np.sum(v*v,-1)
    a=1/(2/rn-v2/MU)
    h=np.cross(r,v); hn=np.linalg.norm(h,axis=-1)
    inc=np.degrees(np.arccos(np.clip(h[...,2]/hn,-1,1)))
    raan=np.degrees(np.arctan2(h[...,0],-h[...,1]))%360
    ev=(np.cross(v,h)/MU-r/rn[...,None]); e=np.linalg.norm(ev,axis=-1)
    node=np.stack([-h[...,1],h[...,0],np.zeros_like(rn)],-1); node=unit(node)
    w=np.cross(h/hn[...,None],node)
    u=np.degrees(np.arctan2(np.sum(r*w,-1),np.sum(r*node,-1)))%360
    return a,e,inc,raan,u

def load_cat(path='cat.tle'):
    from sgp4.api import Satrec
    L=[l.rstrip('\n') for l in open(path)]
    out={}
    i=0
    while i+2<len(L):
        if not L[i+1].startswith('1 '): i+=1; continue
        n,l1,l2=L[i].strip(),L[i+1],L[i+2]; i+=3
        try:
            s=Satrec.twoline2rv(l1,l2)
        except Exception: continue
        out[s.satnum]=(n,s,l1,l2)
    return out

def sgp(s,t):
    t=np.atleast_1d(np.asarray(t,float))
    j=np.full_like(t,2440587.5); e,r,v=s.sgp4_array(j,t/86400.0)
    r=np.array(r); v=np.array(v); r[np.array(e)!=0]=np.nan
    return r,v

SITE_NAMES={4:'Kalamata A',7:'Drachten',11:'Dwingeloo',12:'Kalamata B',13:'Mpakano',14:'Kalamata C',15:'Monster',18:'Monster B'}
SITE_COUNTRY={4:'Greece',7:'Netherlands',11:'Netherlands',12:'Greece',13:'Greece',14:'Greece',15:'Netherlands',18:'Netherlands'}
