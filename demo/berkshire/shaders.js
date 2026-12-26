// Shading for the Berkshire Street demo. Bounced light comes from build/bake.cpp; only the sun is worked out live.
export const common = `
precision highp float; precision highp sampler2DShadow; precision highp samplerCube;
uniform vec3 uSun, uSunColor, uEye, uProbe; uniform sampler2D uSky, uWalls, uGround, uShadowA, uShadowB; uniform mat4 uShA, uShB; uniform vec4 uMax; uniform samplerCube uEnv; uniform float uEnvOn, uTime, uSoft;
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p){ return vec2(h1(p),h1(p+37.7)); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm2(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*n2(p); p=p*2.03+17.3; a*=.5; } return s; }
vec3 dec(vec3 c,float m){ return c*c*m; }
vec3 skyTex(vec3 d,float lod){ vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,acos(clamp(d.y,-1.,1.))/3.14159265); return dec(textureLod(uSky,uv,lod).rgb,uMax.x); }
const vec2 PD[16]=vec2[](vec2(-.94,-.4),vec2(.95,-.77),vec2(-.09,-.93),vec2(.34,.29),vec2(-.92,.46),vec2(-.82,-.88),vec2(-.38,.28),vec2(.97,.76),vec2(.44,-.98),vec2(.54,-.47),vec2(-.26,-.42),vec2(.79,.19),vec2(-.24,1.),vec2(-.81,.91),vec2(.2,.79),vec2(.14,-.14));
float shadowIn(sampler2D m,vec3 q,float texel,float range,float bias){ // nearer blockers give sharper edges, as the real sun does
  float a=h1(gl_FragCoord.xy+uTime)*6.2831; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)); float s=0.,n=0.; q.z-=bias;
  for(int i=0;i<10;i++){ float d=textureLod(m,q.xy+R*PD[i]*texel*9.,0.).r; if(d<q.z){ s+=q.z-d; n++; } } if(n<.5) return 1.;
  float w=clamp(s/n*range*.0055/(.0000001+uSoft),1.5,16.)*texel,l=0.; for(int i=0;i<16;i++) l+=step(q.z,textureLod(m,q.xy+R*PD[i]*w,0.).r); return l/16.; }
float sunlight(vec3 p,vec3 n){ vec3 o=p+n*.05; vec3 a=(uShA*vec4(o,1.)).xyz*.5+.5; float e=max(abs(a.x-.5),abs(a.y-.5)); if(e<.49) return shadowIn(uShadowA,a,1./4096.,900.,.00012);
  vec3 b=(uShB*vec4(p+n*.25,1.)).xyz*.5+.5; e=max(abs(b.x-.5),abs(b.y-.5)); if(e>.495) return 1.; return shadowIn(uShadowB,b,1./4096.,1800.,.0006); }
vec3 envAt(vec3 p,vec3 r,float rough){ // reflections: the street as seen from its middle, moved to fit where you stand
  vec3 c=skyTex(r,rough*7.); if(uEnvOn<.5) return c; vec3 q=p-uProbe; float t=1e5; vec3 S=vec3(.482,0.,-.876),A=vec3(.876,0.,.482); float ra=dot(r,A),qa=dot(q,A); t=min(t,(42.*sign(ra)-qa)/(abs(ra)<1e-3?1e-3:ra)); float rs=dot(r,S),qs=dot(q,S); t=min(t,(200.*sign(rs)-qs)/(abs(rs)<1e-3?1e-3:rs)); if(r.y<0.) t=min(t,(-6.-q.y)/r.y); t=max(t,1.); return textureLod(uEnv,normalize(q+r*t),rough*8.).rgb; }
vec3 haze(vec3 c,vec3 p){ vec3 v=p-uEye; float d=length(v); v/=d; vec3 h=skyTex(normalize(vec3(v.x,max(v.y,.03)+.03,v.z)),4.)*.8; float f=1.-exp(-d*.00042); return mix(c,h,f); }
vec3 lit(vec3 p,vec3 n,vec3 ng,vec3 alb,float rough,float f0,vec3 E,float sh){ // E is bounced light over pi
  vec3 v=normalize(uEye-p),l=uSun,h=normalize(l+v); float nl=max(dot(n,l),0.),nv=max(dot(n,v),1e-3),nh=max(dot(n,h),0.),vh=max(dot(v,h),0.); if(dot(ng,l)<=0.) nl=0.;
  float a=rough*rough,a2=a*a,dd=nh*nh*(a2-1.)+1.,D=a2/(3.14159*dd*dd),k=(rough+1.)*(rough+1.)/8.,G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.),F=f0+(1.-f0)*pow(1.-vh,5.);
  vec3 c=alb*(E+uSunColor*nl*sh/3.14159)+uSunColor*nl*sh*D*G*F; float fr=f0+(max(1.-rough,f0)-f0)*pow(1.-nv,5.); vec3 r=reflect(-v,n); r.y=abs(r.y)*.98+.02; float occ=clamp(dot(E,vec3(.3,.5,.2))/.9,0.,1.); return c+envAt(p,r,rough)*fr*occ*mix(1.,.3,rough); }
`;
export const vert = `
in vec3 position; in vec3 normal; in vec3 aAlb; in vec4 aLight; in vec2 aMap; in vec2 aUv; uniform vec3 uC; uniform float uS; uniform vec2 uJit; out vec3 P,Nn,Alb; out vec4 Li; out vec2 Mp,Uv;
void main(){ P=position*uS+uC; Nn=normal; Alb=aAlb*aAlb; Li=aLight; Mp=aMap; Uv=aUv; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); gl_Position.xy+=uJit*gl_Position.w; }`;
// One surface shader; KIND picks the material.
export const frag = `
in vec3 P,Nn,Alb; in vec4 Li; in vec2 Mp,Uv; uniform sampler2D uTex,uTex2,uTex3; layout(location=0) out vec4 O;
vec3 bump(vec3 n,vec3 T,vec3 B,vec2 s){ return normalize(n+T*s.x+B*s.y); }
vec4 tiled(sampler2D t,vec2 uv){ // two offset copies blended by broad noise, so the repeat does not show
  float m=smoothstep(.35,.65,n2(uv*.37)); return mix(texture(t,uv),texture(t,mat2(.8,.6,-.6,.8)*uv*.93+vec2(.37,.71)),m); }
void main(){
  vec3 n=normalize(Nn),ng=n; float ay=abs(n.y); vec3 T=ay>.9?vec3(1,0,0):normalize(cross(vec3(0,1,0),n)),B=ay>.9?vec3(0,0,-1):cross(n,T); vec2 q=vec2(dot(P,T),ay>.9?-P.z:P.y); float dist=length(uEye-P),near=smoothstep(140.,30.,dist);
  vec3 E=dec(Li.rgb,uMax.y); if(Li.a>.5) E=dec(texture(uWalls,Mp).rgb,uMax.y); vec3 alb=Alb; float rough=.6,f0=.04; float grime=fbm2(q*.35+7.);
#if KIND==0 // painted wood trim, rails, metal
  float lum=dot(alb,vec3(.3,.5,.2)); alb*=.80*(.93+.13*fbm2(q*vec2(3.,1.3))); alb*=1.-.13*smoothstep(.55,.8,grime); rough=lum<.06?.42:.55; float g=n2(vec2(q.x*2.,q.y*46.)); n=bump(n,T,B,vec2(0.,(g-.5)*.05*near));
#elif KIND==1 // clapboards
  float ex=.375,y=(P.y)/ex,row=floor(y),f=y-row,w=fwidth(y),aa=smoothstep(.75,.2,w); float off=h1(vec2(row,3.))*16.,bx=(q.x+off)/12.,joint=abs(fract(bx)-.5)*12.; float id=h1(vec2(row,floor(bx+.5)));
  alb*=.8*(1.+(id-.5)*.07*aa); vec2 g=vec2(q.x*1.1+id*31.,q.y*34.); float grain=fbm2(g); alb*=1.-.07*grain*near; alb*=1.-.12*smoothstep(.5,.78,grime);
  float slope=max(0.,uSun.y)/max(.12,dot(n,uSun)),sc1=clamp(.045*slope/ex,.05,.5); float under=smoothstep(1.-sc1-w,1.-sc1+w,f)*step(0.,dot(n,uSun)); float crease=smoothstep(.86,1.,f);
  float dark=mix(1.,mix(1.,.55,crease),aa); E*=dark; float shl=1.-under*aa*.9; float edge=smoothstep(.06+w,.0,f); n=bump(n,T,B,vec2((n2(vec2(q.x*.7,row*7.))-.5)*.05,-.11*aa-edge*.5*aa+(grain-.5)*.09*near)); float jl=smoothstep(.025+fwidth(q.x)*.7,.004,joint)*near; E*=1.-.55*jl; alb*=1.-.4*jl; rough=.5; 
#elif KIND==2 // brick
  vec2 uv=q/3.44; vec3 s=texture(uTex,uv).rgb,c=texture(uTex2,uv).rgb; c=c*c; float mort=smoothstep(1.2,1.75,s.g*2.); alb=c*vec3(.92,.95,.98)*mix(.72,1.15,fbm2(q*.23)); alb=mix(alb,vec3(dot(alb,vec3(.33))),mort*.45); n=bump(n,T,B,(s.rb*2.-1.)*vec2(.95)); rough=.85; E*=mix(1.,.8,mort); alb*=1.-.3*smoothstep(1.2,0.,P.y-8.7)*grime;
#elif KIND==3 // asphalt
  vec4 s=tiled(uTex,q/4.6); float wear=fbm2(q*.045),spot=fbm2(q*.6+3.); alb=vec3(.135,.131,.124)*mix(.62,1.32,wear)*mix(.35,1.,clamp(s.g*2.,0.,1.6)); vec4 k=texture(uTex2,q/7.3); float ck=smoothstep(.40,.30,k.g*1.)*smoothstep(.44,.62,fbm2(q*.07+31.)); alb*=1.-.45*ck;
  { vec2 sq=vec2(dot(P.xz,vec2(.482,-.876)),dot(P.xz,vec2(.876,.482)))/vec2(31.,9.),c=floor(sq),f=(fract(sq)-.5)*vec2(31.,9.); vec2 r=h2(c+5.),hs=vec2(2.+r.x*8.,1.5+r.y*2.),d=abs(f+(h2(c+9.)-.5)*vec2(10.,1.))-hs; float in1=step(.70,h1(c+2.)),e=max(d.x,d.y)+(n2(q*3.)-.5)*.12; alb*=mix(1.,.66,in1*smoothstep(.05,-.05,e)); alb*=1.-.5*in1*smoothstep(.12,.03,abs(e))*near; }
  alb*=1.-.28*smoothstep(.62,.8,spot); n=bump(n,T,B,(s.rb*2.-1.)*.42*near); rough=.95;
#elif KIND==4 // concrete sidewalk
  vec4 s=tiled(uTex,q/6.8); vec3 S=vec3(.482,0.,-.876),A=vec3(.876,0.,.482); vec2 sq=vec2(dot(P,S),dot(P,A))/5.; vec2 fj=abs(fract(sq)-.5),wj=fwidth(sq); float jn=max(smoothstep(.494-wj.x*.7,.498,fj.x),smoothstep(.494-wj.y*.7,.498,fj.y)*0.); float id=h1(floor(sq.xx)); alb=vec3(.40,.385,.355)*(.84+.26*id)*mix(.25,1.,clamp(s.g*2.,0.,1.5))*mix(.72,1.12,fbm2(q*.16)); alb*=1.-.35*smoothstep(.6,.8,fbm2(q*.9+4.)); alb*=1.-.7*jn; E*=1.-.4*jn; n=bump(n,T,B,(s.rb*2.-1.)*.55*near); rough=.88;
#elif KIND==5 // lawn
  vec3 c=texture(uTex,q/3.1).rgb; c=c*c; vec3 c2=texture(uTex,q/11.7+.3).rgb; float dry=smoothstep(.42,.72,fbm2(q*.12)); alb=mix(c,c2*c2,.35)*vec3(.72,.80,.62)*.72; alb=mix(alb,alb*vec3(1.5,1.12,.8),dry*.7); alb=mix(vec3(dot(alb,vec3(.35,.55,.1))),alb,.72)*.9; alb=mix(alb,vec3(.085,.062,.042)*(.6+.8*n2(q*9.)),smoothstep(.5,.66,fbm2(q*.55+11.))*.55); vec3 gn=normalize(cross(dFdx(P),dFdy(P))); if(abs(gn.y)<.75){ ng=n=normalize(vec3(gn.xz,0.).xzy)*sign(dot(gn,uEye-P)); alb=vec3(.27,.265,.25)*mix(.7,1.2,fbm2(q*2.3)); rough=.85; } n=bump(n,T,B,(h2(floor(q*40.))-.5)*.5*near); rough=.95; f0=.02;
#elif KIND==6 // curbs and road paint
  float lum=dot(alb,vec3(.3,.5,.2)); vec4 s=texture(uTex,q/5.); float worn=smoothstep(.35,.62,fbm2(q*1.7)+.18*(s.g*2.-1.)); alb=lum>.42?mix(vec3(.17),vec3(.62,.61,.57),worn):mix(vec3(.31,.305,.29)*mix(.7,1.2,fbm2(q*2.3)),alb*.8,.25)*(.8+.4*h1(floor(q*28.))*near); rough=.8; n=bump(n,T,B,(s.rb*2.-1.)*.4*near);
#elif KIND==7 // roof shingles
  float y=q.y/.45; if(ay<.9) y=dot(P,cross(n,T))/.45; float r=floor(y),f=y-r,x=q.x/1.+h1(vec2(r,1.))*3.; float id=h1(vec2(floor(x),r)); alb=vec3(.13,.13,.135)*(.7+.6*id); E*=mix(1.,.6,smoothstep(.85,1.,f)*near); rough=.95;
#elif KIND==8 // facades seen from afar
  vec3 c=texture(uTex,Uv).rgb; alb*=pow(c,vec3(2.2))*.85; rough=.7;
#elif KIND==9 // house numbers
  vec3 c=texture(uTex,Uv).rgb; alb=pow(c,vec3(2.2))*.8; rough=.4;
#elif KIND==10 // glass, with a room behind it
  float id=sqrt(Alb.r),w=max(sqrt(Alb.g)*16.,1.),h=max(sqrt(Alb.b)*16.,1.); vec2 u=(Uv-.5)*vec2(w,h); vec3 v=normalize(P-uEye); vec3 r=vec3(dot(v,T),v.y,-dot(v,n)); r=mix(r,vec3(1e-4),vec3(lessThan(abs(r),vec3(1e-4)))); r.z=max(r.z,.05); 
  vec3 c0=vec3(u,0.); vec3 rm=vec3(w*.5+2.6,h*.5+2.2,11.+id*5.); vec3 tt=(vec3(rm.x*sign(r.x),(r.y>0.?rm.y:-(rm.y+.6)),rm.z)-c0)/r; float t=min(min(tt.x,tt.y),tt.z); vec3 hit=c0+r*t; float dp=hit.z/rm.z; vec3 wall=mix(vec3(.62,.56,.47),vec3(.42,.47,.50),step(.5,fract(id*5.3))); wall=mix(wall,vec3(.60,.42,.30),step(.8,fract(id*9.7))); if(tt.y<=t+1e-4) wall=r.y>0.?vec3(.72):vec3(.23,.14,.08); 
  if(tt.z<=t+1e-4){ vec2 k=hit.xy-vec2((fract(id*17.)-.5)*rm.x,.4); float fr=max(abs(k.x)/1.3,abs(k.y)/1.); if(fr<1.) wall=fr>.86?vec3(.16,.1,.06):mix(vec3(.25,.3,.28),vec3(.5,.42,.3),n2(k*3.+id*50.)); if(hit.y<-h*.5+.4&&abs(hit.x-id*2.)<2.9) wall=vec3(.17,.16,.2)*(.7+.6*fract(id*31.)); }
  float room=.17*exp(-dp*1.1)+.03; vec3 inn=wall*room*(E+.25)*2.; inn+=wall*vec3(1.,.66,.36)*.22*step(.86,fract(id*13.7))*exp(-length(hit.xy-vec2(0.,.5))*.14);
  float cur=fract(id*3.77); vec2 cu=(c0+r*(.35/r.z)).xy; float sideW=w*(.12+.16*fract(id*23.)); vec3 cloth=mix(vec3(.72,.69,.62),vec3(.5,.52,.5),step(.6,fract(id*41.))); float sun0=sunlight(P,n)*max(0.,dot(n,uSun)); vec3 inL=(E+uSunColor*sun0/3.14159)*.42; if(cur<.62&&abs(cu.x)>w*.5-sideW){ float fo=.72+.28*sin(cu.x*19.+id*9.+sin(cu.y*.6)); inn=cloth*fo*inL; } float drop=h*.5-h*fract(id*7.13)*.62; if(cur>.4&&cu.y>drop){ float sl=fract(cu.y*5.2); inn=vec3(.76,.74,.68)*mix(.66,1.,smoothstep(0.,.35,sl))*inL; }
  vec2 wv=vec2(n2(P.xy*1.1+id*40.+P.z)-.5,n2(P.zy*.9+id*70.+P.x)-.5)*.0015+(h2(vec2(id*91.,step(0.,u.y)*3.))-.5)*.012; n=normalize(n+T*wv.x+B*wv.y); vec3 vw=-v; float nv=max(dot(n,vw),0.),F=.075+.925*pow(1.-nv,5.); vec3 rr=reflect(-vw,n); float gs=sunlight(P,ng); float sp=pow(max(dot(rr,uSun),0.),2500.)*220.*gs; float occ=clamp(dot(E,vec3(.3,.5,.2))/.45,0.25,1.); vec3 col=inn*(1.-F)*vec3(.9,.95,.92)+envAt(P,rr,0.)*F*1.05*occ+uSunColor*sp*F; float dirt=smoothstep(.6,.85,grime)*.03; col+=dirt*E; O=vec4(haze(col,P),1.);
#endif
#if KIND!=10
#if KIND==3||KIND==4||KIND==5||KIND==6
  if(max(abs(P.x),abs(P.z))<uMax.w-8.) E=dec(texture(uGround,(P.xz+ng.xz*.7+uMax.w)/(2.*uMax.w)).rgb,uMax.y)*mix(1.,.75,1.-max(ng.y,0.));
#endif
  float sh=dot(ng,uSun)>0.?sunlight(P,ng):0.;
#if KIND==1
  sh*=shl;
#endif
  O=vec4(haze(lit(P,n,ng,alb,rough,f0,E,sh),P),1.);
#endif
}`;
export const barkVert = `
in vec3 position; in vec3 normal; in vec2 aUv; in vec4 iA; in vec2 iB; in vec3 iTop; in vec3 iLow; uniform vec2 uJit; out vec3 P,Nn,E; out vec2 Uv; out float Hh;
void main(){ float c=cos(iB.x)*iB.y,s=sin(iB.x)*iB.y; P=iA.xyz+vec3(c*position.x+s*position.z,iB.y*position.y,-s*position.x+c*position.z); Nn=vec3(cos(iB.x)*normal.x+sin(iB.x)*normal.z,normal.y,-sin(iB.x)*normal.x+cos(iB.x)*normal.z); Uv=aUv; Hh=position.y; E=mix(iLow*.8,iTop*.5,smoothstep(4.,40.,position.y))*(.62+.38*Nn.y)*smoothstep(-1.,1.6,position.y); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); gl_Position.xy+=uJit*gl_Position.w; }`;
export const barkFrag = `
in vec3 P,Nn,E; in vec2 Uv; in float Hh; uniform sampler2D uTex; layout(location=0) out vec4 O;
void main(){ vec3 n=normalize(Nn),ng=n,T=normalize(cross(vec3(0,1,0)+.01,n)),B=cross(n,T); vec4 s=texture(uTex,vec2(Uv.x,Uv.y/3.2)); n=normalize(n+(T*(s.r*2.-1.)+B*(s.b*2.-1.))*1.1); vec3 alb=mix(vec3(.17,.145,.12),vec3(.23,.215,.185),n2(P.xy*1.3+P.z))*mix(.3,1.1,clamp(s.g*1.9,0.,1.4)); alb=mix(alb,alb*vec3(.75,.95,.6),smoothstep(3.,0.,Hh)*.5); float sh=dot(ng,uSun)>-.1?sunlight(P,ng):0.; O=vec4(haze(lit(P,n,ng,alb,.92,.03,E,sh),P),1.); }`;
export const leafVert = `
in vec3 position; in vec3 cP,cN,cU; in vec2 cS; in vec4 iA; in vec2 iB; in vec3 iTop; in vec3 iLow; uniform float uBig; uniform vec2 uJit; out vec3 P,N0,Nc,E; out vec2 Uv; out float Ao,Id,Hy;
void main(){ vec3 V=cross(cN,cU); vec2 q=position.xy; float s=cS.x*1.25*uBig; vec3 p=cP+(cU*q.x+V*q.y)*s+cN*(q.x*q.x+q.y*q.y)*-.35*s; mat3 R=mat3(cos(iB.x),0.,-sin(iB.x),0.,1.,0.,sin(iB.x),0.,cos(iB.x)); P=iA.xyz+R*p*iB.y; N0=R*cN; Nc=R*normalize(vec3(cP.x,(cP.y-22.)*.9+4.,cP.z)); Ao=cS.y; Id=fract(cP.x*7.3+cP.y*3.1+cP.z*5.7); Uv=(q+.5)*.5+vec2(step(.5,fract(Id*5.)),step(.5,fract(Id*11.)))*.5; Hy=cP.y; float a=pow(Ao,1.1)*1.35+.04; E=mix(iLow,iTop,smoothstep(8.,34.,cP.y))*a; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); gl_Position.xy+=uJit*gl_Position.w; }`;
export const leafFrag = `
in vec3 P,N0,Nc,E; in vec2 Uv; in float Ao,Id,Hy; uniform sampler2D uTex; uniform float uA2C; layout(location=0) out vec4 O;
void main(){ vec4 t=texture(uTex,Uv); vec2 tx=vec2(1024.)*dFdx(Uv),ty=vec2(1024.)*dFdy(Uv); float lod=max(0.,.5*log2(max(dot(tx,tx),dot(ty,ty)))); float a=t.a*(1.+lod*.22); a=(a-.5)/max(fwidth(a),.0001)+.5; if(uA2C<.5){ if(a<.5) discard; a=1.; } else if(a<.04) discard;
  vec3 c=t.rgb/max(t.a,.02); c=c*c; c*=mix(vec3(.52,.66,.62),vec3(.86,.80,.70),Id); vec3 v=normalize(uEye-P),n=normalize(N0); if(dot(n,v)<0.) n=-n; vec3 ns=normalize(n*.75+normalize(Nc)*.6); float sh=sunlight(P,uSun*4.); float f=max(dot(ns,uSun),0.),bk=max(dot(-n,uSun),0.); float sc=pow(max(dot(-v,uSun),0.),3.);
  vec3 sun=uSunColor/3.14159*sh; vec3 col=c*(E*(.75+.35*ns.y)+sun*f*.92)+c*vec3(1.25,1.12,.50)*(sun*(bk*.55+.07+sc*.40)+E*.25); vec3 h=normalize(uSun+v); float sp=pow(max(dot(n,h),0.),42.)*.17; float fr=.035+.35*pow(1.-max(dot(n,v),0.),5.); col+=uSunColor*sh*sp*.1+E*fr*.32; O=vec4(haze(col,P),clamp(a,0.,1.)); }`;
export const grassVert = `
in vec3 position; in vec4 iA; in vec4 iB; uniform vec2 uJit; out vec3 P,Nn; out float K,Id;
void main(){ float c=cos(iA.w),s=sin(iA.w); vec3 q=position*vec3(iB.x,iB.y,iB.x); q.xz+=vec2(iB.z,iB.w)*q.y*q.y*1.4; P=iA.xyz+vec3(c*q.x+s*q.z,q.y,-s*q.x+c*q.z); K=position.y; Id=fract(iA.w*9.1); Nn=normalize(vec3(s*.5,1.,c*.5)); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); gl_Position.xy+=uJit*gl_Position.w; }`;
export const grassFrag = `
in vec3 P,Nn; in float K,Id; layout(location=0) out vec4 O;
void main(){ float dry=smoothstep(.42,.72,fbm2(P.xz*vec2(1.,-1.)*.12)); vec3 alb=mix(vec3(.05,.07,.02),vec3(.115,.15,.05),K)*(.7+.6*Id); alb=mix(alb,vec3(.23,.2,.09)*(.5+.7*K),dry*.45+step(.9,Id)*.4); vec3 E=dec(texture(uGround,(P.xz+uMax.w)/(2.*uMax.w)).rgb,uMax.y)*mix(.45,1.,K); float sh=sunlight(P,vec3(0,1,0)); vec3 v=normalize(uEye-P); float tr=pow(max(dot(-v,uSun),0.),3.); O=vec4(haze(alb*(E+uSunColor/3.14159*sh*(.55+tr)*mix(.4,1.,K)),P),1.); }`;
export const litterFrag = `
in vec3 P,Nn; in float K,Id; layout(location=0) out vec4 O;
void main(){ vec3 alb=mix(vec3(.20,.13,.05),vec3(.30,.22,.07),Id); alb=mix(alb,vec3(.13,.15,.04),step(.75,Id)); vec3 E=dec(texture(uGround,(P.xz+uMax.w)/(2.*uMax.w)).rgb,uMax.y); O=vec4(haze(alb*(E+uSunColor/3.14159*sunlight(P,vec3(0,1,0))*.62),P),1.); }`;
export const skyFrag = `in vec3 P; layout(location=0) out vec4 O; void main(){ vec3 d=normalize(P-uEye); vec3 c=skyTex(d,0.); float m=dot(d,uSun); c+=uSunColor*(smoothstep(.99994,.99997,m)*40.+pow(max(m,0.),900.)*.35); O=vec4(c,1.); }`;
export const skyVert = `in vec3 position; uniform vec2 uJit; out vec3 P; void main(){ P=position*2400.+cameraPosition; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.); gl_Position.z=gl_Position.w*.999999; }`;
export const depthFrag = `layout(location=0) out vec4 O; void main(){ O=vec4(1.); }`;
export const leafDepth = `in vec2 Uv; uniform sampler2D uTex; layout(location=0) out vec4 O; void main(){ if(texture(uTex,Uv).a<.42) discard; O=vec4(1.); }`;
export const quad = `in vec3 position; out vec2 U; void main(){ U=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
export const mixFrag = `precision highp float; in vec2 U; uniform sampler2D a,b; uniform float k; out vec4 O; void main(){ vec3 c=min(texture(a,U).rgb,vec3(60.)); O=vec4(mix(texture(b,U).rgb,c,k),1.); }`;
export const downFrag = `precision highp float; in vec2 U; uniform sampler2D a; uniform vec2 px; uniform float first; out vec4 O; vec3 g(vec2 o){ vec3 c=texture(a,U+o*px).rgb; if(first>.5) c=c/(1.+max(c.r,max(c.g,c.b))*.12); return c; } void main(){ vec3 c=g(vec2(0))*4.+(g(vec2(-1))+g(vec2(1))+g(vec2(1,-1))+g(vec2(-1,1)))*2.+(g(vec2(-2,0))+g(vec2(2,0))+g(vec2(0,2))+g(vec2(0,-2))); O=vec4(c/16.,1.); }`;
export const upFrag = `precision highp float; in vec2 U; uniform sampler2D a,b; uniform vec2 px; out vec4 O; void main(){ vec3 c=texture(a,U).rgb*4.; for(int i=-1;i<2;i+=2) c+=texture(a,U+vec2(i,0)*px).rgb*2.+texture(a,U+vec2(0,i)*px).rgb*2.+texture(a,U+vec2(i,i)*px).rgb+texture(a,U+vec2(i,-i)*px).rgb; O=vec4(texture(b,U).rgb+c/16.*.85,1.); }`;
export const finalFrag = `precision highp float; in vec2 U; uniform sampler2D a,b; uniform float exposure,t,asp; uniform vec2 px; out vec4 O;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 agx(vec3 c){ const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); c=M*c; c=clamp((log2(max(c,1e-10))+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=c*c,x4=x2*x2; return 15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232; }
vec3 agxOut(vec3 c){ const mat3 M=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return M*c; }
void main(){ vec3 c=texture(a,U).rgb; vec3 bl=(texture(a,U+vec2(px.x,0)).rgb+texture(a,U-vec2(px.x,0)).rgb+texture(a,U+vec2(0,px.y)).rgb+texture(a,U-vec2(0,px.y)).rgb)*.25; c=max(c+clamp((c-bl)*.22,-.25*c,.25*c),0.); c=mix(c,texture(b,U).rgb/6.,.045); vec2 v=(U-.5)*vec2(min(asp,1.6),1.); c*=1.-.32*dot(v,v); c*=exposure; c=agx(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(1.03)); c=mix(vec3(l),c,1.2); c=agxOut(c); c=clamp(c,0.,1.); c+=(h(gl_FragCoord.xy+t)-.5)*.012; O=vec4(c,1.); }`;
