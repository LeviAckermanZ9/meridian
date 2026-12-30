"""Analytic mean-element propagator: secular J2 plus first-order short-period terms.
Agrees with SGP4 to about 0.4 km RMS over two days for near-circular LEO."""
import numpy as np
from astro import MU,RE,J2,unit,elems

# Mean elements: a (km), i, O, L (mean argument of latitude), ex=e cos w, ey=e sin w
def rates(a,i,e2=0.0):
    n=np.sqrt(MU/a**3); p=a*(1-e2); k=1.5*J2*(RE/p)**2*n
    c2=np.cos(i)**2
    return -k*np.cos(i), 0.5*k*(5*c2-1), n+0.5*k*np.sqrt(1-e2)*(3*c2-1)

def pos(el,dt):
    a,i,O,L,ex,ey=[el[...,q] for q in range(6)]
    e2=ex*ex+ey*ey
    dO,dw,dM=rates(a,i,e2)
    O=O+dO*dt; L=L+(dM+dw)*dt
    cw,sw=np.cos(dw*dt),np.sin(dw*dt)
    ex,ey=ex*cw-ey*sw,ex*sw+ey*cw
    cL,sL=np.cos(L),np.sin(L)
    er=ex*cL+ey*sL; et=ex*sL-ey*cL
    u=L+2*et+2.5*er*et
    ci,si=np.cos(i),np.sin(i); s2=si*si
    g=J2*RE**2/a
    r=a*(1-er+et*et)+g*(0.25*s2*np.cos(2*u)+0.75*(3*s2-2))
    u=u+(g/a)*0.125*s2*np.sin(2*u)
    cu,su,cO,sO=np.cos(u),np.sin(u),np.cos(O),np.sin(O)
    return np.stack([r*(cO*cu-sO*su*ci),r*(sO*cu+cO*su*ci),r*(su*si)],-1)

def mean_from_state(r,v):
    a,e,inc,raan,u=elems(r,v)
    i=np.radians(inc); uu=np.radians(u); s2=np.sin(i)**2
    g=J2*RE**2/a
    am=a-1.5*g*s2*np.cos(2*uu)
    rn=np.linalg.norm(r,axis=-1,keepdims=True)
    h=np.cross(r,v); ev=np.cross(v,h)/MU-r/rn
    O=np.radians(raan)
    node=np.stack([np.cos(O),np.sin(O),np.zeros_like(O)],-1); w=np.cross(unit(h),node)
    ex=np.sum(ev*node,-1); ey=np.sum(ev*w,-1)
    et=ex*np.sin(uu)-ey*np.cos(uu)
    return np.stack([am,i,O,uu-2*et,ex,ey],-1)

SC=np.array([2.0,1e-3,1e-3,1e-3,1e-3,1e-3])

def fit_many(el,ts,Rs,us,nfree=6,iters=15,sig=1e-4,eprior=0.004):
    """Batched LM fit of mean elements to lines of sight. el (N,6), ts (N,M), Rs,us (N,M,3)."""
    el=np.array(el,float); N,M=ts.shape; sc=SC[:nfree]
    def res(e):
        r=(unit(pos(e[:,None,:],ts)-Rs)-us)/sig
        r=np.nan_to_num(r.reshape(N,-1),nan=1e6,posinf=1e6,neginf=-1e6)
        if nfree==6: r=np.concatenate([r,e[:,4:6]/eprior],1)
        return r
    r=res(el); cost=np.sum(r*r,1); lam=np.full(N,1e-2); I=np.eye(nfree)
    for _ in range(iters):
        J=np.empty(r.shape+(nfree,))
        for k in range(nfree):
            e2=el.copy(); e2[:,k]+=sc[k]*0.02
            J[:,:,k]=(res(e2)-r)/0.02
        A=np.einsum('nmi,nmj->nij',J,J); g=np.einsum('nmi,nm->ni',J,r)
        A=A+lam[:,None,None]*(A*I)+1e-8*I
        dx=np.clip(np.linalg.solve(A,-g[...,None])[...,0],-10,10)
        e2=el.copy(); e2[:,:nfree]+=dx*sc
        if nfree==6:
            en=np.hypot(e2[:,4],e2[:,5]); f=np.minimum(1,0.1/np.maximum(en,1e-12)); e2[:,4:]*=f[:,None]
        r2=res(e2); c2=np.sum(r2*r2,1); ok=c2<cost
        el[ok]=e2[ok]; r[ok]=r2[ok]; cost[ok]=c2[ok]
        lam=np.where(ok,lam*0.3,np.minimum(lam*5,1e6))
    rr=r[:,:3*M].reshape(N,M,3)
    return el,np.degrees(np.sqrt(np.mean(np.sum(rr*rr,2),1))*sig)
