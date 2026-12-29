// Geometry kit for building props offline: primitives, scans, distance fields, cloth, simplification, normals, baked shade.
import fs from 'node:fs'; import path from 'node:path'; import {createRequire} from 'node:module'; import {pathToFileURL} from 'node:url';
export const SP=process.env.PROP_SRC||'.'; const require=createRequire(SP+'/npm/x.js'); export const imp=(m)=>import(pathToFileURL(require.resolve(m)));
export const {MeshoptSimplifier:MS}=await imp('meshoptimizer'); await MS.ready;
const {NodeIO}=await imp('@gltf-transform/core'),{ALL_EXTENSIONS}=await imp('@gltf-transform/extensions'); export const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
export const TAU=Math.PI*2, clamp=(x,a=0,b=1)=>x<a?a:x>b?b:x, lerp=(a,b,t)=>a+(b-a)*t, smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
export function rng(seed){let s=seed|0;return()=>{s=(s+0x6d2b79f5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
const h3=(x,y,z)=>{let h=Math.imul(x|0,374761393)+Math.imul(y|0,668265263)+Math.imul(z|0,2147483647^1103515245);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296;};
export function noise(x,y,z=0){const X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z),f=(t)=>t*t*(3-2*t),u=f(x-X),v=f(y-Y),w=f(z-Z);const L=(k)=>lerp(lerp(h3(X,Y,Z+k),h3(X+1,Y,Z+k),u),lerp(h3(X,Y+1,Z+k),h3(X+1,Y+1,Z+k),u),v);return lerp(L(0),L(1),w)*2-1;}
export const fbm=(x,y,z,o=3)=>{let a=0,s=.5;for(let i=0;i<o;i++){a+=noise(x,y,z)*s;s*=.5;x=x*2.03+7.1;y=y*2.03+3.7;z=z*2.03+1.3;}return a;};
export const V={add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul:(a,k)=>[a[0]*k,a[1]*k,a[2]*k],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len:(a)=>Math.hypot(...a),norm:(a)=>{const l=Math.hypot(...a)||1;return[a[0]/l,a[1]/l,a[2]/l];}};
// rotation order: z, then x, then y, like a three.js 'YXZ' euler
export function xf(o={}){const {x=0,y=0,z=0,rx=0,ry=0,rz=0,s=1}=o,S=Array.isArray(s)?s:[s,s,s];const cx=Math.cos(rx),sx=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry),cz=Math.cos(rz),sz=Math.sin(rz);
  const m=[cy*cz+sy*sx*sz,-cy*sz+sy*sx*cz,sy*cx, cx*sz,cx*cz,-sx, -sy*cz+cy*sx*sz,sy*sz+cy*sx*cz,cy*cx];
  const f=(p)=>{const a=p[0]*S[0],b=p[1]*S[1],c=p[2]*S[2];return[m[0]*a+m[1]*b+m[2]*c+x,m[3]*a+m[4]*b+m[5]*c+y,m[6]*a+m[7]*b+m[8]*c+z];}; f.flip=S[0]*S[1]*S[2]<0; return f;}

export class Geo {
  constructor(){this.p=[];this.uv=[];this.c=[];this.cell=[];this.i=[];this.smooth=50;}
  get n(){return this.p.length;} get tris(){return this.i.length/3;}
  v(p,uv,cell,c=[1,1,1]){this.p.push(p);this.uv.push(uv);this.cell.push(cell);this.c.push(c);return this.p.length-1;}
  add(g,o){const off=this.n,f=o?(typeof o==='function'?o:xf(o)):(p)=>p,t=o?.tint,k=o?.k??1;for(let j=0;j<g.n;j++){const c=g.c[j];this.v(f(g.p[j]),[...g.uv[j]],o?.cell||g.cell[j],t?[c[0]*t[0]*k,c[1]*t[1]*k,c[2]*t[2]*k]:k!==1?c.map(q=>q*k):[...c]);}
    for(let j=0;j<g.i.length;j+=3)if(f.flip)this.i.push(g.i[j]+off,g.i[j+2]+off,g.i[j+1]+off);else this.i.push(g.i[j]+off,g.i[j+1]+off,g.i[j+2]+off);return this;}
  map(f){this.p=this.p.map((p,j)=>f(p,j));return this;}
  tint(f){this.c=this.c.map((c,j)=>{const t=typeof f==='function'?f(this.p[j],j,c):f;return Array.isArray(t)?[c[0]*t[0],c[1]*t[1],c[2]*t[2]]:c.map(q=>q*t);});return this;}
  box3(){const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(const p of this.p)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}return{lo,hi,size:hi.map((v,k)=>v-lo[k]),mid:hi.map((v,k)=>(v+lo[k])/2)};}
  ground(){const b=this.box3();return this.map(p=>[p[0]-b.mid[0],p[1]-b.lo[1],p[2]-b.mid[2]]);} // middle at the origin, standing on 0
  quad(a,b,c,d,cell,uv=[[0,0],[1,0],[1,1],[0,1]],col){const q=[a,b,c,d].map((p,j)=>this.v(p,uv[j],cell,col?[...col]:[1,1,1]));this.i.push(q[0],q[1],q[2],q[0],q[2],q[3]);return this;}
  // a box whose faces take a piece of the cell at true scale. m = metres one cell covers [along, across]; the grain runs along the longest side
  box(w,h,d,o={}){const {cell,x=0,y=0,z=0,m=[1,1],r=Math.random,grain}=o,g=new Geo(),S=[w,h,d],L=grain??S.indexOf(Math.max(...S)),f=xf(o),tp=o.taper||0;
    const faces=[[0,1,2,1],[0,2,1,-1],[1,2,0,1],[1,0,2,-1],[2,0,1,1],[2,1,0,-1]]; void x;void y;void z;
    for(const ax of [0,1,2])for(const s of [1,-1]){ if(o.skip?.includes((s<0?'-':'')+'xyz'[ax]))continue; const a=(ax+1)%3,b=(ax+2)%3; const P=(i,j)=>{const p=[0,0,0];p[ax]=s*S[ax]/2;p[a]=i*S[a]/2;p[b]=j*S[b]/2;if(tp&&p[L]>0)for(let k=0;k<3;k++)if(k!==L)p[k]*=1-tp;return p;};
      const q=s>0?[P(-1,-1),P(1,-1),P(1,1),P(-1,1)]:[P(-1,1),P(1,1),P(1,-1),P(-1,-1)]; const al=a===L, lu=al?S[a]:S[b], lv=al?S[b]:S[a]; const du=Math.min(1,lu/m[0]),dv=Math.min(1,lv/m[1]),u0=r()*(1-du),v0=r()*(1-dv);
      const uv=(p)=>{const A=p[a]/S[a]+.5,B=p[b]/S[b]+.5;return al?[u0+A*du,v0+B*dv]:[u0+B*du,v0+A*dv];}; g.quad(...q,cell,q.map(uv)); } void faces;
    return this.add(g,{x:o.x,y:o.y,z:o.z,rx:o.rx,ry:o.ry,rz:o.rz,tint:o.tint,k:o.k}); void f;}
  // surface of revolution. pts = [[radius, y], ...] from bottom to top; u goes round once
  lathe(pts,n,o={}){const {cell,u0=0,u1=1,v0=0,v1=1,sx=1,sz=1,wob=0,seam=0}=o,g=new Geo();let len=[0];for(let k=1;k<pts.length;k++)len.push(len[k-1]+Math.hypot(pts[k][0]-pts[k-1][0],pts[k][1]-pts[k-1][1]));const T=len[len.length-1]||1;
    pts.forEach(([r,y],k)=>{for(let j=0;j<=n;j++){const a=seam+j/n*TAU,w=1+wob*noise(Math.cos(a)*1.7+5,Math.sin(a)*1.7,y*3);g.v([Math.sin(a)*r*sx*w,y,Math.cos(a)*r*sz*w],[lerp(u0,u1,j/n),lerp(v0,v1,len[k]/T)],cell);}});
    for(let k=0;k<pts.length-1;k++)for(let j=0;j<n;j++){const a=k*(n+1)+j,b=a+1,c=b+n+1,d=a+n+1;if(pts[k][0]>1e-6)g.i.push(a,b,c);if(pts[k+1][0]>1e-6)g.i.push(a,c,d);}return this.add(g,{...o,cell:undefined});}
  // round bar along points; the texture runs along it, mirrored from piece to piece so nothing tears
  tube(pts,r,n,o={}){const {cell,m=1,cap=true,v0=0,v1=1}=o,g=new Geo(),R=typeof r==='function'?r:()=>r;const P=pts,N=P.length;let up=[0,1,0];const rings=[];let L=0;
    for(let k=0;k<N;k++){const t=V.norm(V.sub(P[Math.min(N-1,k+1)],P[Math.max(0,k-1)]));if(Math.abs(V.dot(t,up))>.95)up=Math.abs(t[0])<.8?[1,0,0]:[0,0,1];const s=V.norm(V.cross(t,up)),q=V.cross(s,t);up=q;if(k)L+=V.len(V.sub(P[k],P[k-1]));const rr=R(k/(N-1),k);const ring=[];const tt=L/m,uu=Math.abs(((tt+1)%2+2)%2-1);for(let j=0;j<=n;j++){const a=j/n*TAU;ring.push(g.v(V.add(P[k],V.add(V.mul(s,Math.cos(a)*rr),V.mul(q,Math.sin(a)*rr))),[uu,lerp(v0,v1,j/n)],cell));}rings.push(ring);}
    for(let k=0;k<N-1;k++)for(let j=0;j<n;j++){const a=rings[k][j],b=rings[k][j+1],c=rings[k+1][j+1],d=rings[k+1][j];g.i.push(a,c,b,a,d,c);}
    if(cap)for(const [k,s] of [[0,1],[N-1,-1]]){if(R(k/(N-1),k)<1e-4)continue;const base=rings[k].slice(0,n).map((q,j)=>g.v([...g.p[q]],o.capuv?[.5+.5*Math.cos(j/n*TAU),.5+.5*Math.sin(j/n*TAU)]:[.5+.1*Math.cos(j/n*TAU),.5+.1*Math.sin(j/n*TAU)],o.capCell||cell));for(let j=1;j<n-1;j++)if(s>0)g.i.push(base[0],base[j],base[j+1]);else g.i.push(base[0],base[j+1],base[j]);}
    return this.add(g,{...o,cell:undefined});}
  // grid surface: fn(u,v) -> point. thick > 0 gives it a second side and edges
  sheet(nx,ny,fn,o={}){const {cell,thick=0,uv=(u,v)=>[u,v],mask}=o,g=new Geo(),id=[];const A=[],D=1e-3;for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++)A.push(fn(i/nx,j/ny,i,j));
    const at=(i,j)=>A[clamp(j,0,ny)*(nx+1)+clamp(i,0,nx)];const nrm=(i,j)=>V.norm(V.cross(V.sub(at(i+1,j),at(i-1,j)),V.sub(at(i,j+1),at(i,j-1))));void D;
    const side=(s)=>{const o0=g.n;for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){const p=at(i,j),n=thick?nrm(i,j):[0,0,0];g.v(V.add(p,V.mul(n,s*thick/2)),uv(i/nx,j/ny),s<0&&o.back?o.back:cell,s<0&&o.backTint?[...o.backTint]:[1,1,1]);}for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){if(mask&&!mask(i,j))continue;const a=o0+j*(nx+1)+i,b=a+1,c=b+nx+1,d=a+nx+1;if((i+j)&1){if(s>0)g.i.push(a,b,c,a,c,d);else g.i.push(a,c,b,a,d,c);}else{if(s>0)g.i.push(a,b,d,b,c,d);else g.i.push(a,d,b,b,d,c);}}return o0;};
    const f=side(1);if(thick||o.double){const b=side(-1);if(thick&&!mask){const E=(l,flip)=>{for(let k=0;k<l.length-1;k++){const a=f+l[k],q=f+l[k+1],c=b+l[k+1],d=b+l[k];const vv=[a,q,c,d].map(h=>g.v([...g.p[h]],[...g.uv[h]],cell));if(flip)g.i.push(vv[0],vv[2],vv[1],vv[0],vv[3],vv[2]);else g.i.push(vv[0],vv[1],vv[2],vv[0],vv[2],vv[3]);}};const row=(j)=>[...Array(nx+1).keys()].map(i=>j*(nx+1)+i),col=(i)=>[...Array(ny+1).keys()].map(j=>j*(nx+1)+i);E(row(0),true);E(row(ny),false);E(col(0),false);E(col(nx),true);}}
    void id;return this.add(g,{...o,cell:undefined});}
  // ---- shade
  normals(crease=this.smooth){ // splits corners where faces meet sharply
    const cos=Math.cos(crease*Math.PI/180),F=this.i.length/3,fn=[],K=(p)=>`${Math.round(p[0]*2e4)},${Math.round(p[1]*2e4)},${Math.round(p[2]*2e4)}`,by=new Map();
    for(let f=0;f<F;f++){const [a,b,c]=[0,1,2].map(k=>this.p[this.i[f*3+k]]);const n=V.cross(V.sub(b,a),V.sub(c,a));fn.push([n,V.norm(n)]);for(let k=0;k<3;k++){const q=K(this.p[this.i[f*3+k]]);if(!by.has(q))by.set(q,[]);by.get(q).push(f);}}
    const out=new Geo();out.nrm=[];out.smooth=this.smooth;const seen=new Map();
    for(let f=0;f<F;f++)for(let k=0;k<3;k++){const v=this.i[f*3+k],q=K(this.p[v]);let n=[0,0,0];for(const g of by.get(q))if(V.dot(fn[g][1],fn[f][1])>=cos)n=V.add(n,fn[g][0]);n=V.norm(n);const key=`${v}|${n.map(t=>Math.round(t*60)).join()}`;let id=seen.get(key);if(id===undefined){id=out.v(this.p[v],this.uv[v],this.cell[v],this.c[v]);out.nrm.push(n);seen.set(key,id);}out.i.push(id);}
    return out;}
  // shade from the neighbourhood, painted into the vertices. floor: also darken towards y = 0
  shade({k=.75,dist=.5,rays=40,floor=true,min=.3}={}){const G=this.nrm?this:this.normals(),r=rng(7),T=[];for(let f=0;f<G.i.length;f+=3){const a=G.p[G.i[f]],b=G.p[G.i[f+1]],c=G.p[G.i[f+2]];T.push([a,V.sub(b,a),V.sub(c,a)]);}
    const dirs=[];for(let j=0;j<rays;j++){const u=(j+.5)/rays,ph=j*2.39996,ct=Math.sqrt(1-u),st=Math.sqrt(u);dirs.push([st*Math.cos(ph),st*Math.sin(ph),ct]);}
    const hit=(o,d)=>{let best=dist;if(floor&&d[1]<-1e-4){const t=-o[1]/d[1];if(t>0&&t<best)best=t;}for(const [a,e1,e2] of T){const h0=d[1]*e2[2]-d[2]*e2[1],h1=d[2]*e2[0]-d[0]*e2[2],h2=d[0]*e2[1]-d[1]*e2[0],det=e1[0]*h0+e1[1]*h1+e1[2]*h2;if(det>-1e-9&&det<1e-9)continue;const inv=1/det,s0=o[0]-a[0],s1=o[1]-a[1],s2=o[2]-a[2],u=inv*(s0*h0+s1*h1+s2*h2);if(u<0||u>1)continue;const q0=s1*e1[2]-s2*e1[1],q1=s2*e1[0]-s0*e1[2],q2=s0*e1[1]-s1*e1[0],v=inv*(d[0]*q0+d[1]*q1+d[2]*q2);if(v<0||u+v>1)continue;const t=inv*(e2[0]*q0+e2[1]*q1+e2[2]*q2);if(t>2e-4&&t<best)best=t;}return best;};
    const memo=new Map();for(let j=0;j<G.n;j++){const n=G.nrm[j],key=G.p[j].map(t=>Math.round(t*500)).join()+'|'+n.map(t=>Math.round(t*8)).join();let v=memo.get(key);if(v===undefined){const o=V.add(G.p[j],V.mul(n,.004)),t=V.norm(V.cross(Math.abs(n[1])<.9?[0,1,0]:[1,0,0],n)),b=V.cross(n,t);let s=0;for(const d of dirs){const w=[t[0]*d[0]+b[0]*d[1]+n[0]*d[2],t[1]*d[0]+b[1]*d[1]+n[1]*d[2],t[2]*d[0]+b[2]*d[1]+n[2]*d[2]];const h=hit(o,w);s+=h>=dist?1:Math.pow(h/dist,.6)*.8;}v=s/dirs.length;memo.set(key,v);}const m=Math.max(min,1-k*(1-v));G.c[j]=G.c[j].map(q=>q*m);}void r;return G;}
  // painted reflections for round metal things: bright towards the sky, dark at the horizon, one soft streak
  metal(k=1){const G=this.nrm?this:this.normals();for(let j=0;j<G.n;j++){const n=G.nrm[j],a=Math.atan2(n[0],n[2]);const e=lerp(.50,1,smooth(-.1,.9,n[1]))+.34*Math.pow(Math.max(0,Math.cos(a-.7)),10)*(1-Math.abs(n[1]))+.16*Math.pow(Math.max(0,Math.cos(a+1.9)),16)*(1-Math.abs(n[1]))-.18*smooth(0,-.8,n[1]);G.c[j]=G.c[j].map(q=>q*lerp(1,clamp(e,.25,1.15),k));}return G;}
}
// ---------------------------------------------------------------- fewer triangles
export function simplify(g,tris,{uvw=.6,nw=.15,sloppy=false,permissive=true,error=1}={}){ if(g.tris<=tris)return g;
  // weld first
  const map=new Map(),w=new Geo();w.smooth=g.smooth;const re=[];for(let j=0;j<g.n;j++){const p=g.p[j],u=g.uv[j],key=p.map(t=>Math.round(t*1e5)).join()+'|'+u.map(t=>Math.round(t*4096)).join()+'|'+g.cell[j];let id=map.get(key);if(id===undefined){id=w.v(p,u,g.cell[j],g.c[j]);map.set(key,id);}re.push(id);}
  for(let j=0;j<g.i.length;j+=3){const a=re[g.i[j]],b=re[g.i[j+1]],c=re[g.i[j+2]];if(a!==b&&b!==c&&a!==c)w.i.push(a,b,c);}
  const N=w.normals(60);const nn=w.p.map(()=>[0,0,0]);for(let f=0;f<w.i.length;f+=3){const [a,b,c]=[w.i[f],w.i[f+1],w.i[f+2]];const n=V.cross(V.sub(w.p[b],w.p[a]),V.sub(w.p[c],w.p[a]));for(const q of [a,b,c])nn[q]=V.add(nn[q],n);}void N;
  const P=new Float32Array(w.p.flat()),A=new Float32Array(w.p.flatMap((_,j)=>[...V.norm(nn[j]),...w.uv[j]])),I=new Uint32Array(w.i);let [R,err]=sloppy?MS.simplifySloppy(I,P,3,null,tris*3,1):MS.simplifyWithAttributes(I,P,3,A,5,[nw,nw,nw,uvw,uvw],null,tris*3,error,permissive?['Permissive','Prune']:['Prune']);void err;
  const out=new Geo();out.smooth=g.smooth;const use=new Map();for(const q of R){let id=use.get(q);if(id===undefined){id=out.v(w.p[q],w.uv[q],w.cell[q],w.c[q]);use.set(q,id);}out.i.push(id);}return out;}
// ---------------------------------------------------------------- scanned models
const docs=new Map();
export async function scan(id,{part,not,cell,cells,wrap=true,o}={}){ // cell: name of the atlas cell (or cells: {materialName: cell})
  const dir=`${SP}/ph/models/${id}`;if(!docs.has(id))docs.set(id,await io.read(`${dir}/${fs.readdirSync(dir).find(f=>f.endsWith('.gltf'))}`));const root=docs.get(id).getRoot(),g=new Geo(),f=o?xf(o):(p)=>p;
  for(const n of root.listNodes()){const m=n.getMesh();if(!m)continue;if(part&&!new RegExp(part).test(n.getName()))continue;if(not&&new RegExp(not).test(n.getName()))continue;const W=n.getWorldMatrix();
    for(const p of m.listPrimitives()){const mat=p.getMaterial()?.getName(),c=cells?cells[mat]:cell;if(!c)continue;const P=p.getAttribute('POSITION'),U=p.getAttribute('TEXCOORD_0'),I=p.getIndices(),off=g.n,e=[];for(let j=0;j<P.getCount();j++){P.getElement(j,e);const q=[W[0]*e[0]+W[4]*e[1]+W[8]*e[2]+W[12],W[1]*e[0]+W[5]*e[1]+W[9]*e[2]+W[13],W[2]*e[0]+W[6]*e[1]+W[10]*e[2]+W[14]];const u=[];U.getElement(j,u);g.v(f(q),[u[0],1-u[1]],c);}
      const N=I?I.getCount():P.getCount();for(let j=0;j<N;j++)g.i.push(off+(I?I.getScalar(j):j));}}
  if(wrap)for(let j=0;j<g.i.length;j+=3)for(const k of [0,1]){const q=[0,1,2].map(t=>g.i[j+t]),lo=Math.floor(Math.min(...q.map(t=>g.uv[t][k]))+1e-3);if(lo!==0)for(const t of q)if(g.uv[t][k]<-1e-3||g.uv[t][k]>1.001)g.uv[t][k]-=lo;}
  for(const u of g.uv){u[0]=clamp(u[0]);u[1]=clamp(u[1]);}
  return g;}
// ---------------------------------------------------------------- distance fields
export const sd={
  box:(p,c,b,r=0)=>{const q=[0,1,2].map(k=>Math.abs(p[k]-c[k])-b[k]+r);return Math.hypot(...q.map(v=>Math.max(v,0)))+Math.min(Math.max(...q),0)-r;},
  ell:(p,c,r)=>{const k0=Math.hypot(...[0,1,2].map(k=>(p[k]-c[k])/r[k])),k1=Math.hypot(...[0,1,2].map(k=>(p[k]-c[k])/(r[k]*r[k])));return k0*(k0-1)/(k1||1e-6);},
  cap:(p,a,b,r,r2=r)=>{const pa=V.sub(p,a),ba=V.sub(b,a),h=clamp(V.dot(pa,ba)/V.dot(ba,ba));return V.len(V.sub(pa,V.mul(ba,h)))-lerp(r,r2,h);},
  cyl:(p,c,r,h,ax=1)=>{const q=V.sub(p,c),o=[0,1,2].filter(k=>k!==ax),d=[Math.hypot(q[o[0]],q[o[1]])-r,Math.abs(q[ax])-h];return Math.min(Math.max(...d),0)+Math.hypot(...d.map(v=>Math.max(v,0)));},
  un:(a,b,k=0)=>{if(!k)return Math.min(a,b);const h=clamp(.5+.5*(b-a)/k);return lerp(b,a,h)-k*h*(1-h);}, cut:(a,b,k=0)=>-sd.un(-a,b,k),
};
export function field(fn,lo,hi,step,{tris,cell,m=[.5,.5],crease=60,off=[.1,.1],flat=false,uvAxis}={}){ // surface nets, then simplified, then laid out along the main axes
  const N=[0,1,2].map(k=>Math.ceil((hi[k]-lo[k])/step)+2),id=(i,j,k)=>(k*N[1]+j)*N[0]+i,F=new Float32Array(N[0]*N[1]*N[2]);for(let k=0;k<N[2];k++)for(let j=0;j<N[1];j++)for(let i=0;i<N[0];i++)F[id(i,j,k)]=fn([lo[0]+(i-.5)*step,lo[1]+(j-.5)*step,lo[2]+(k-.5)*step]);
  const g=new Geo(),vid=new Int32Array(F.length).fill(-1);for(let k=0;k<N[2]-1;k++)for(let j=0;j<N[1]-1;j++)for(let i=0;i<N[0]-1;i++){let s=[0,0,0],n=0;const c=(a,b,d)=>F[id(i+a,j+b,k+d)];for(const [a,b] of [[[0,0,0],[1,0,0]],[[0,1,0],[1,1,0]],[[0,0,1],[1,0,1]],[[0,1,1],[1,1,1]],[[0,0,0],[0,1,0]],[[1,0,0],[1,1,0]],[[0,0,1],[0,1,1]],[[1,0,1],[1,1,1]],[[0,0,0],[0,0,1]],[[1,0,0],[1,0,1]],[[0,1,0],[0,1,1]],[[1,1,0],[1,1,1]]]){const x=c(...a),y=c(...b);if((x<0)!==(y<0)){const t=x/(x-y);for(let q=0;q<3;q++)s[q]+=lerp(a[q],b[q],t);n++;}}
    if(n)vid[id(i,j,k)]=g.v([lo[0]+(i-.5+s[0]/n)*step,lo[1]+(j-.5+s[1]/n)*step,lo[2]+(k-.5+s[2]/n)*step],[0,0],cell);}
  const Q=(a,b,c,d,flip)=>{if(a<0||b<0||c<0||d<0)return;if(flip)g.i.push(a,c,b,a,d,c);else g.i.push(a,b,c,a,c,d);};
  for(let k=1;k<N[2]-1;k++)for(let j=1;j<N[1]-1;j++)for(let i=1;i<N[0]-1;i++){const a=F[id(i,j,k)]<0;if(a!==(F[id(i+1,j,k)]<0))Q(vid[id(i,j-1,k-1)],vid[id(i,j,k-1)],vid[id(i,j,k)],vid[id(i,j-1,k)],!a);if(a!==(F[id(i,j+1,k)]<0))Q(vid[id(i-1,j,k-1)],vid[id(i-1,j,k)],vid[id(i,j,k)],vid[id(i,j,k-1)],!a);if(a!==(F[id(i,j,k+1)]<0))Q(vid[id(i-1,j-1,k)],vid[id(i,j-1,k)],vid[id(i,j,k)],vid[id(i-1,j,k)],!a);}
  g.smooth=crease;const s=tris?simplify(g,tris,{uvw:0,nw:.25}):g;return triplanar(s,cell,m,off,uvAxis,flat);}
export function triplanar(s,cell,m=[.5,.5],off=[.1,.1],uvAxis){const g=new Geo();g.smooth=s.smooth;const seen=new Map(),b=s.box3();for(let f=0;f<s.i.length;f+=3){const T=[0,1,2].map(k=>s.i[f+k]),[a,q,c]=T.map(t=>s.p[t]),n=V.norm(V.cross(V.sub(q,a),V.sub(c,a)));const an=n.map(Math.abs);let ax=uvAxis?uvAxis(n):an[1]>=an[0]*.95&&an[1]>=an[2]*.95?1:an[0]>an[2]?0:2;const pr=(p)=>{const l=[p[0]-b.lo[0],p[1]-b.lo[1],p[2]-b.lo[2]];return ax===1?[l[0],l[2]]:ax===0?[l[2],l[1]]:[l[0],l[1]];};
    for(const t of T){const key=t*3+ax;let id=seen.get(key);if(id===undefined){const u=pr(s.p[t]);const fold=(v)=>{v=Math.abs(v)%2;return v>1?2-v:v;};id=g.v(s.p[t],[fold(u[0]/m[0]+off[0]),fold(u[1]/m[1]+off[1])],cell,s.c[t]);seen.set(key,id);}g.i.push(id);}}return g;}
// ---------------------------------------------------------------- cloth
// nx,ny cells; w,h metres; start(u,v)->point; pins(i,j)->bool; solids: list of functions p -> pushed p
export function cloth(nx,ny,w,h,start,{pin=()=>false,solid=[],steps=600,wind=[0,0,0],stiff=1,bend=.35,floor=null,seed=3,rough=0,drag=.985,gravity=9.8,cloth:extra}={}){const r=rng(seed),P=[],O=[],X=[];for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){const p=start(i/nx,j/ny).map(v=>v+(r()-.5)*rough);P.push(p);O.push([...p]);X.push(pin(i,j));}
  const id=(i,j)=>j*(nx+1)+i,C=[],a=w/nx,b=h/ny,D=Math.hypot(a,b);for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){if(i<nx)C.push([id(i,j),id(i+1,j),a,stiff]);if(j<ny)C.push([id(i,j),id(i,j+1),b,stiff]);if(i<nx&&j<ny){C.push([id(i,j),id(i+1,j+1),D,.6]);C.push([id(i+1,j),id(i,j+1),D,.6]);}if(i<nx-1)C.push([id(i,j),id(i+2,j),2*a,bend]);if(j<ny-1)C.push([id(i,j),id(i,j+2),2*b,bend]);}
  const dt=1/90;for(let s=0;s<steps;s++){const g=gravity*dt*dt;for(let q=0;q<P.length;q++){if(X[q])continue;const p=P[q],o=O[q],v=[(p[0]-o[0])*drag,(p[1]-o[1])*drag,(p[2]-o[2])*drag];O[q]=[...p];const gust=.6+.4*Math.sin(s*.13+q*.21);p[0]+=v[0]+wind[0]*gust*dt*dt;p[1]+=v[1]-g+wind[1]*dt*dt;p[2]+=v[2]+wind[2]*gust*dt*dt;}
    for(let it=0;it<8;it++){for(const [i,j,l,k] of C){const p=P[i],q=P[j],d0=q[0]-p[0],d1=q[1]-p[1],d2=q[2]-p[2],L=Math.hypot(d0,d1,d2)||1e-6,wA=X[i]?0:1,wB=X[j]?0:1;if(!(wA+wB))continue;const e=(L-l)/L*k/(wA+wB);p[0]+=d0*e*wA;p[1]+=d1*e*wA;p[2]+=d2*e*wA;q[0]-=d0*e*wB;q[1]-=d1*e*wB;q[2]-=d2*e*wB;}
      for(let q=0;q<P.length;q++){if(X[q])continue;for(const f of solid)f(P[q],O[q]);if(floor!==null&&P[q][1]<floor){P[q][1]=floor;O[q][0]=lerp(O[q][0],P[q][0],.5);O[q][2]=lerp(O[q][2],P[q][2],.5);}}}
    extra?.(P,s);}
  return (u,v)=>P[Math.round(v*ny)*(nx+1)+Math.round(u*nx)];}
// solids for cloth: keep points outside a box / ball, with some grip
export const keepOut={
  box:(lo,hi,e=.012,grip=.6)=>(p,o)=>{const d=[p[0]-lo[0]+e,hi[0]+e-p[0],p[1]-lo[1]+e,hi[1]+e-p[1],p[2]-lo[2]+e,hi[2]+e-p[2]];let m=1e9,k=-1;for(let i=0;i<6;i++){if(d[i]<=0)return;if(d[i]<m){m=d[i];k=i;}}const ax=k>>1;p[ax]+=(k&1)?m:-m;for(let i=0;i<3;i++)if(i!==ax)o[i]=lerp(o[i],p[i],grip);o[ax]=p[ax];},
  ball:(c,r,grip=.4)=>(p,o)=>{const d=V.sub(p,c),l=V.len(d);if(l<r){const q=V.add(c,V.mul(d,r/(l||1e-6)));for(let i=0;i<3;i++){p[i]=q[i];o[i]=lerp(o[i],q[i],grip);}}},
};
