// GLSL of the picture. Textures hold colour multiplied by transparency.

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
in vec2 v; out vec4 o;
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
const float PI=3.14159265;
`;

export const VERTEX = `#version 300 es
in vec2 p; out vec2 v; uniform float up;
void main(){ v=p*.5+.5; if(up>0.) v.y=1.-v.y; gl_Position=vec4(p,0.,1.); }`;

/** A rectangle placed on the frame: `m` takes picture units (-1..1) to the frame. */
export const VERTEX_PLACE = `#version 300 es
in vec2 p; out vec2 v; uniform mat3 m; uniform vec2 grow;
void main(){ vec2 q=p*(1.+grow); v=q*.5+.5; vec3 r=m*vec3(q,1.); gl_Position=vec4(r.xy,0.,r.z); }`;

export const COPY = `${HEAD}uniform sampler2D t; void main(){ o=texture(t,v); }`;

/** Planar video (BT.709, limited range) to colour. */
export const FROM_YUV = `${HEAD}uniform sampler2D ty,tu,tv;
void main(){ float y=(texture(ty,v).r-16./255.)*1.164384; float u=texture(tu,v).r-128./255.; float w=texture(tv,v).r-128./255.;
o=vec4(clamp(vec3(y+1.792741*w, y-.213249*u-.532909*w, y+2.112402*u),0.,1.),1.); }`;

/** Colour to planar video, packed four samples per pixel: Y rows first, then U and V. */
export const TO_YUV = `${HEAD}uniform sampler2D t; uniform vec2 size;
vec3 px(float x,float y){ return texture(t,vec2(x,y)/size).rgb; }
float Y(vec3 c){ return (16.+dot(c,vec3(46.5594,156.6288,15.8118)))/255.; }
void main(){ vec2 at=floor(gl_FragCoord.xy); float n=at.x*4.;
 if(at.y<size.y){ float y=at.y+.5; o=vec4(Y(px(n+.5,y)),Y(px(n+1.5,y)),Y(px(n+2.5,y)),Y(px(n+3.5,y))); return; }
 float quarter=size.x*size.y*.25; float k=(at.y-size.y)*size.x+n; bool second=k>=quarter-.5; if(second) k-=quarter;
 float half_=size.x*.5; vec4 r;
 for(int i=0;i<4;i++){ float s=k+float(i); bool sv=second; if(!sv && s>=quarter-.5){ s-=quarter; sv=true; }
  float row=floor((s+.25)/half_); float col=s-row*half_; vec3 c=px(col*2.+1.,row*2.+1.);
  r[i]=(128.+(sv?dot(c,vec3(112.,-101.7303,-10.2697)):dot(c,vec3(-25.6643,-86.3357,112.))))/255.; }
 o=r; }`;

export const BLUR = `${HEAD}uniform sampler2D t; uniform vec2 step_;
void main(){ vec4 s=texture(t,v)*.1964825501511404; s+=(texture(t,v+step_*1.411764705882353)+texture(t,v-step_*1.411764705882353))*.2969069646728344;
s+=(texture(t,v+step_*3.2941176470588234)+texture(t,v-step_*3.2941176470588234))*.09447039785044732; s+=(texture(t,v+step_*5.176470588235294)+texture(t,v-step_*5.176470588235294))*.010381362401148057; o=s; }`;

/** Colour treatment of one layer. */
export const LOOK = `${HEAD}uniform sampler2D t,curveMap,cutMap; uniform sampler3D lutMap;
uniform vec2 size,source; uniform float seed;
uniform float brightness,contrast,saturation,temperature,tint,highlights,shadows,hue,fade,sharpen,vignette,grain;
uniform vec3 band[8]; uniform float useBands,useCurves,useWheels,lutAmount,useKey,useCut; uniform vec3 lift,gam,gain;
uniform vec3 key; uniform vec3 keyRange;
vec3 toHsl(vec3 c){ float a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b)),l=(a+b)*.5,d=a-b; if(d<1e-5) return vec3(0.,0.,l);
 float s=l>.5?d/(2.-a-b):d/(a+b); float h=a==c.r?(c.g-c.b)/d+(c.g<c.b?6.:0.):a==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.; return vec3(h*60.,s,l); }
float ch(float p,float q,float t){ t=fract(t); return t<1./6.?p+(q-p)*6.*t:t<.5?q:t<2./3.?p+(q-p)*(2./3.-t)*6.:p; }
vec3 toRgb(vec3 c){ if(c.y<1e-5) return vec3(c.z); float q=c.z<.5?c.z*(1.+c.y):c.z+c.y-c.z*c.y,p=2.*c.z-q,h=c.x/360.; return vec3(ch(p,q,h+1./3.),ch(p,q,h),ch(p,q,h-1./3.)); }
vec2 chroma(vec3 c){ return vec2(dot(c,vec3(-.1146,-.3854,.5)),dot(c,vec3(.5,-.4542,-.0458))); }
vec3 bands(float h){ float c[9]=float[9](0.,30.,60.,120.,180.,240.,280.,320.,360.); for(int i=0;i<8;i++){ if(h<=c[i+1]){ float k=smoothstep(0.,1.,(h-c[i])/(c[i+1]-c[i])); return mix(band[i],band[i==7?0:i+1],k); } } return band[0]; }
void main(){ vec4 s=texture(t,v); float a=s.a; vec3 c=a>0.?s.rgb/a:vec3(0.);
 if(sharpen>0.){ vec2 d=1./source; vec4 n=texture(t,v+vec2(d.x,0.))+texture(t,v-vec2(d.x,0.))+texture(t,v+vec2(0.,d.y))+texture(t,v-vec2(0.,d.y)); if(a>.99) c=clamp(c+(c-n.rgb*.25)*sharpen*2.5,0.,1.); }
 if(useKey>0.){ vec2 k=chroma(key),q=chroma(c); float d=distance(k,q); a*=smoothstep(keyRange.x,keyRange.x+keyRange.y+.001,d);
  vec2 kn=normalize(k+1e-5); float spill=max(0.,dot(q,kn))*keyRange.z*smoothstep(.5,0.,d-keyRange.x); vec2 u=-kn*spill; c=clamp(c+vec3(1.5748*u.y,-.1873*u.x-.4681*u.y,1.8556*u.x),0.,1.); }
 if(useCut>0.){ float m=texture(cutMap,v).r; a*=smoothstep(.3,.7,m); }
 c*=1.+vec3(.22,.02,-.22)*temperature+vec3(.12,-.12,.12)*tint;
 c*=pow(2.,brightness*1.1);
 float l=clamp(luma(c),0.,1.); c+=c*shadows*.9*pow(1.-l,3.)+vec3(shadows*.12*pow(1.-l,4.)); c+=(highlights>0.?(1.-c):c)*highlights*.6*l*l;
 c=(c-.5)*(contrast>0.?1.+contrast*1.2:1.+contrast*.8)+.5; c=clamp(c,0.,1.);
 l=luma(c); c=mix(vec3(l),c,1.+saturation*(saturation>0.?1.2:1.)); c=clamp(c,0.,1.);
 if(hue!=0.||useBands>0.){ vec3 h=toHsl(c); if(useBands>0.){ vec3 b=bands(h.x)*smoothstep(0.,.12,h.y); h.x+=b.x*40.; h.y=clamp(h.y*(1.+b.y),0.,1.); h.z=clamp(h.z*(1.+b.z*.7),0.,1.); } h.x=mod(h.x+hue+720.,360.); c=toRgb(h); }
 if(useWheels>0.){ c=c+lift*.4*(1.-c); c=c*(1.+gain*.8); c=pow(clamp(c,0.,1.),1./(1.+clamp(gam,-.9,4.)*.8)); }
 if(useCurves>0.){ c=vec3(texture(curveMap,vec2((c.r*255.+.5)/256.,.5)).r,texture(curveMap,vec2((c.g*255.+.5)/256.,.5)).g,texture(curveMap,vec2((c.b*255.+.5)/256.,.5)).b); }
 if(lutAmount>0.){ float n=float(textureSize(lutMap,0).x); c=mix(c,texture(lutMap,(clamp(c,0.,1.)*(n-1.)+.5)/n).rgb,lutAmount); }
 if(fade>0.) c=mix(c,vec3(.16)+c*.76,fade);
 if(vignette>0.){ vec2 q=(v-.5)*vec2(min(size.x/size.y,1.4),1.); c*=1.-vignette*smoothstep(.25,.95,length(q)*1.25); }
 if(grain>0.) c+=(h2(floor(v*size*.7)+seed)-.5)*grain*.35;
 c=clamp(c,0.,1.); o=vec4(c*a,a); }`;

const FX_HEAD = `${HEAD}uniform sampler2D t,b; uniform vec2 size; uniform float a,time;
vec4 un(vec4 s){ return s.a>0.?vec4(s.rgb/s.a,s.a):vec4(0.); }
vec4 get(vec2 p){ return un(texture(t,clamp(p,0.,1.))); }
vec2 around(vec2 p,float k){ return (p-.5)*k+.5; }
`;
/** Each effect receives the position and returns the colour. `a` = amount, `time` = seconds. */
const FX = {
  glitch: `float k=floor(time*12.); float n=h2(vec2(floor(v.y*(6.+22.*h1(k))),k)); float on=step(1.-.45*a,n); float d=on*(h2(vec2(n,k+3.))-.5)*.3*a; float s=.012*a*step(.4,h1(k+7.)); vec4 c=get(v+vec2(d,0.)); return vec4(get(v+vec2(d+s,0.)).r,c.g,get(v+vec2(d-s,0.)).b,c.a);`,
  rgb: `vec2 d=(v-.5)*.06*a+vec2(.006*a,0.); vec4 c=get(v); return vec4(get(v+d).r,c.g,get(v-d).b,c.a);`,
  vhs: `float k=floor(time*24.); vec2 p=v; p.x+=(sin(v.y*30.+time*5.)*.0015+(h2(vec2(floor(v.y*240.),k))-.5)*.004)*a; float roll=fract(v.y+time*.12); p.x+=smoothstep(.06,0.,abs(roll-.5))*.03*a*(h2(vec2(floor(v.y*90.),k))-.3); vec4 c=get(p); float s=.007*a; vec3 r=vec3(get(p+vec2(s,0.)).r,c.g,get(p-vec2(s,0.)).b); r=mix(r,vec3(luma(r)),.25*a); r=mix(r,r*vec3(1.05,.98,.92)+.04,a); r+=(h2(floor(v*size*.5)+k)-.5)*.16*a; r*=1.-.12*a*step(.5,fract(v.y*size.y*.25)); return vec4(clamp(r,0.,1.),c.a);`,
  scan: `vec4 c=get(v); float s=.5+.5*sin(v.y*min(size.y*.25,200.)*2.*PI+time*8.); c.rgb*=1.-.5*a*s; c.rgb*=1.+.12*a; return c;`,
  shake: `float k=time*14.; vec2 d=vec2(sin(k*1.3)+sin(k*2.9),cos(k*1.7)+sin(k*2.3))*.018*a; return get(around(v,1.-.075*a)+d);`,
  pulse: `float k=fract(time*2.); return get(around(v,1.-.22*a*exp(-5.*k)));`,
  pixel: `float n=mix(160.,14.,sqrt(a)); vec2 g=vec2(n*size.x/size.y,n); return get((floor(v*g)+.5)/g);`,
  mirror: `vec4 c=get(v); vec4 m=get(vec2(v.x>.5?1.-v.x:v.x,v.y)); return mix(c,m,a);`,
  kaleido: `vec2 p=(v-.5)*vec2(size.x/size.y,1.); float r=length(p),g=atan(p.y,p.x)+time*.2,s=PI/3.; g=abs(mod(g,s)-s*.5); vec2 q=vec2(cos(g),sin(g))*r; return mix(get(v),get(abs(fract((q/vec2(size.x/size.y,1.)+.5)*.5)*2.-1.)),a);`,
  film: `float k=floor(time*14.); vec4 c=get(v+vec2(0.,(h1(k)-.5)*.006*a)); vec3 s=vec3(dot(c.rgb,vec3(.393,.769,.189)),dot(c.rgb,vec3(.349,.686,.168)),dot(c.rgb,vec3(.272,.534,.131)))*.92; c.rgb=mix(c.rgb,s,a*.85); c.rgb*=1.-.16*a*h1(k+2.); float line=step(.997,h2(vec2(floor(v.x*size.x*.4),k))); c.rgb+=line*.3*a; c.rgb+=(h2(floor(v*size*.6)+k)-.5)*.2*a; c.rgb*=1.-a*.8*smoothstep(.35,.85,length(v-.5)); return vec4(clamp(c.rgb,0.,1.),c.a);`,
  glow: `vec4 c=get(v); vec3 g=un(texture(b,v)).rgb; g*=smoothstep(.25,.85,luma(g)); c.rgb=1.-(1.-c.rgb)*(1.-g*a*1.1); return c;`,
  poster: `vec4 c=get(v); float n=mix(14.,3.,a); c.rgb=floor(c.rgb*n+.5)/n; return c;`,
  negative: `vec4 c=get(v); c.rgb=mix(c.rgb,1.-c.rgb,a); return c;`,
  sepia: `vec4 c=get(v); vec3 s=vec3(dot(c.rgb,vec3(.393,.769,.189)),dot(c.rgb,vec3(.349,.686,.168)),dot(c.rgb,vec3(.272,.534,.131))); c.rgb=mix(c.rgb,min(s,1.),a); return c;`,
  duotone: `vec4 c=get(v); float l=luma(c.rgb); vec3 d=mix(vec3(.13,.04,.38),vec3(1.,.72,.24),smoothstep(0.,1.,l)); c.rgb=mix(c.rgb,d,a); return c;`,
  edges: `vec2 d=1.5/size; float x=luma(get(v+vec2(d.x,0.)).rgb)-luma(get(v-vec2(d.x,0.)).rgb),y=luma(get(v+vec2(0.,d.y)).rgb)-luma(get(v-vec2(0.,d.y)).rgb); float e=smoothstep(.04,.3,length(vec2(x,y))); vec4 c=get(v); vec3 n=.5+.5*cos(6.283*(v.x+v.y+time*.15)+vec3(0.,2.1,4.2)); c.rgb=mix(c.rgb,c.rgb*.18+n*e,a); return c;`,
  halftone: `float n=mix(110.,40.,a); vec2 p=(v*vec2(size.x/size.y,1.))*n; p=mat2(.866,.5,-.5,.866)*p; vec2 g=fract(p)-.5; vec4 c=get(v); float r=sqrt(1.-luma(c.rgb))*.72; float k=smoothstep(r-.08,r+.08,length(g)); c.rgb=mix(c.rgb,mix(c.rgb*.25,min(c.rgb*1.5+.15,1.),k),a); return c;`,
  wave: `vec2 p=around(v,1.-.06*a); p.x+=sin(v.y*18.+time*4.)*.025*a; p.y+=cos(v.x*14.+time*3.)*.02*a; return get(p);`,
  strobe: `vec4 c=get(v); float k=fract(time*2.5); c.rgb=mix(c.rgb,vec3(1.),a*exp(-9.*k)); return c;`,
  night: `vec4 c=get(v); float l=pow(luma(c.rgb),.7)*1.3; vec3 n=vec3(.1,1.,.25)*l; n+=(h2(floor(v*size*.5)+floor(time*24.))-.5)*.22; n*=1.-.9*smoothstep(.3,.75,length((v-.5)*vec2(min(size.x/size.y,1.3),1.))); c.rgb=mix(c.rgb,clamp(n,0.,1.),a); return c;`,
  leak: `vec4 c=get(v); float x=v.x+.25*sin(time*.7)+.12*sin(v.y*3.+time); vec3 w=vec3(1.,.45,.12)*smoothstep(.75,0.,abs(x-.1))+vec3(1.,.2,.35)*smoothstep(.45,0.,abs(x-.95)); c.rgb=1.-(1.-c.rgb)*(1.-clamp(w*a*.7,0.,1.)); return c;`,
  fisheye: `vec2 p=(v-.5)*2.; float r=dot(p,p); return get(p*(1.-a*.32*(1.-r*.5))*.5+.5);`,
  tilt: `vec4 c=get(v); vec4 s=un(texture(b,v)); c.rgb=mix(c.rgb,s.rgb,smoothstep(.08,.32,abs(v.y-.52))*min(1.,a*1.6)); c.rgb=mix(vec3(luma(c.rgb)),c.rgb,1.+.35*a); return vec4(clamp(c.rgb,0.,1.),c.a);`,
  swirl: `vec2 p=(v-.5)*vec2(size.x/size.y,1.); float r=length(p); float g=a*3.*exp(-r*r*7.); p=mat2(cos(g),sin(g),-sin(g),cos(g))*p; return get(p/vec2(size.x/size.y,1.)+.5);`,
};
export const effectShader = id => `${FX_HEAD}vec4 fx(){ ${FX[id]} }\nvoid main(){ vec4 c=fx(); o=vec4(c.rgb*c.a,c.a); }`;
/** Effects that also read a blurred copy (texture `b`). */
export const NEEDS_BLUR = new Set(['glow', 'tilt']);

const TR_HEAD = `${HEAD}uniform sampler2D ta,tb; uniform vec2 size; uniform float p,e;
bool out_(vec2 q){ return q.x<0.||q.y<0.||q.x>1.||q.y>1.; }
vec4 A(vec2 q){ return out_(q)?vec4(0.):texture(ta,q); }
vec4 B(vec2 q){ return out_(q)?vec4(0.):texture(tb,q); }
vec4 over(vec4 top,vec4 low){ return top+low*(1.-top.a); }
vec2 around(vec2 q,float k){ return (q-.5)*k+.5; }
vec4 cut(float d,float soft){ return mix(texture(ta,v),texture(tb,v),smoothstep(-soft,soft,d)); }
vec4 both(vec2 q){ return mix(A(q),B(q),smoothstep(.4,.6,p)); }
float heart(vec2 q){ q.y+=.35; q.x=abs(q.x); if(q.y+q.x>1.) return sqrt(dot(q-vec2(.25,.75),q-vec2(.25,.75)))-.35355; vec2 w=q-vec2(0.,1.); float m=.5*max(q.x+q.y,0.); vec2 z=q-m; return sqrt(min(dot(w,w),dot(z,z)))*sign(q.x-q.y); }
`;
const push = (x, y) => `return over(B(v-vec2(${x},${y})*(1.-e)),A(v+vec2(${x},${y})*e));`;
const slide = (x, y) => `return over(B(v-vec2(${x},${y})*(1.-e)),texture(ta,v));`;
const whip = sign => `float w=sin(p*PI)*.12; vec4 s=vec4(0.); for(int i=0;i<16;i++){ float k=(float(i)/15.-.5)*w; vec2 q=vec2(v.x+k,v.y); s+=over(B(q-vec2(${sign}*(1.-e),0.)),A(q+vec2(${sign}*e,0.))); } return s/16.;`;
const TR = {
  fade: 'return mix(texture(ta,v),texture(tb,v),p);',
  black: 'vec4 c=p<.5?texture(ta,v):texture(tb,v); return vec4(c.rgb*abs(1.-2.*p),c.a);',
  white: 'vec4 c=p<.5?texture(ta,v):texture(tb,v); return vec4(mix(vec3(c.a),c.rgb,abs(1.-2.*p)),c.a);',
  slideL: slide('1.', '0.'), slideR: slide('-1.', '0.'), slideU: slide('0.', '1.'), slideD: slide('0.', '-1.'),
  pushL: push('1.', '0.'), pushR: push('-1.', '0.'), pushU: push('0.', '1.'), pushD: push('0.', '-1.'),
  wipeL: 'return cut(e*1.04-.02-(1.-v.x),.02);', wipeR: 'return cut(e*1.04-.02-v.x,.02);', wipeU: 'return cut(e*1.04-.02-(1.-v.y),.02);', wipeD: 'return cut(e*1.04-.02-v.y,.02);',
  diag: 'return cut(e*1.1-.05-(v.x+v.y)*.5,.03);',
  circle: 'vec2 q=(v-.5)*vec2(size.x/size.y,1.); float m=length(vec2(size.x/size.y,1.))*.5; return cut(e*(m+.04)-.02-length(q),.01);',
  circleIn: 'vec2 q=(v-.5)*vec2(size.x/size.y,1.); float m=length(vec2(size.x/size.y,1.))*.5; return cut(length(q)-(1.-e)*(m+.04)+.02,.01);',
  rect: 'vec2 q=abs(v-.5)*2.; return cut(e*1.04-.02-max(q.x,q.y),.01);',
  clock: 'vec2 q=(v-.5)*vec2(size.x/size.y,1.); float g=atan(q.x,-q.y)/(2.*PI); return cut(e*1.02-.01-fract(g+1.),.005);',
  blindsH: 'return cut(e*1.1-.05-fract(v.y*8.),.05);', blindsV: 'return cut(e*1.1-.05-fract(v.x*10.),.05);',
  checker: 'vec2 g=floor(v*vec2(8.*size.x/size.y,8.)); float k=mod(g.x+g.y,2.)*.5; return cut(clamp((e*1.02-k)*2.,0.,1.)*1.1-.05-fract(v.x*8.*size.x/size.y),.05);',
  pixel: 'float k=1.-abs(2.*p-1.); float n=mix(400.,12.,sqrt(k)); vec2 g=vec2(n*size.x/size.y,n); vec2 q=k<.02?v:(floor(v*g)+.5)/g; return mix(texture(ta,q),texture(tb,q),step(.5,p));',
  zoomIn: 'return mix(A(around(v,1.-.75*e)),B(around(v,1.+.5*(1.-e))),smoothstep(.25,.75,p));',
  zoomOut: 'return mix(A(around(v,1.+.6*e)),B(around(v,1.-.6*(1.-e))),smoothstep(.25,.75,p));',
  blur: 'float r=sin(p*PI)*.05; vec4 s=vec4(0.); for(int i=0;i<24;i++){ float k=float(i)+.5; float g=k*2.39996; vec2 q=clamp(v+vec2(cos(g),sin(g)*size.x/size.y)*sqrt(k/24.)*r,0.,1.); s+=mix(texture(ta,q),texture(tb,q),smoothstep(.3,.7,p)); } return s/24.;',
  spin: 'float g=(p<.5?e:e-1.)*PI; vec2 r=vec2(size.x/size.y,1.); vec2 q=(v-.5)*r; q=mat2(cos(g),sin(g),-sin(g),cos(g))*q*(1.+sin(p*PI)*.7); return both(q/r+.5);',
  glitch: 'float k=floor(p*14.); float s=1.-abs(2.*p-1.); float d=(h2(vec2(floor(v.y*18.),k))-.5)*.35*s*step(.45,h2(vec2(floor(v.y*18.),k+5.))); vec2 q=v+vec2(d,0.); float w=step(.5,p+(h1(k)-.5)*.3); vec4 c=mix(texture(ta,q),texture(tb,q),w); vec2 z=vec2(.02*s,0.); return vec4(mix(texture(ta,q+z),texture(tb,q+z),w).r,c.g,mix(texture(ta,q-z),texture(tb,q-z),w).b,c.a);',
  whipL: whip('1.'), whipR: whip('-1.'),
  ripple: 'vec2 q=v-.5; float l=length(q)+1e-4; float w=sin(l*40.-p*22.)*.035*sin(p*PI); q=v+q/l*w; return mix(texture(ta,q),texture(tb,q),smoothstep(.2,.8,p));',
  noise: 'float n=h2(floor(v*size/3.)); return cut(p*1.1-.05-n,.05);',
  splitH: 'return cut(e*.52-.01-abs(v.x-.5),.008);', splitV: 'return cut(e*.52-.01-abs(v.y-.5),.008);',
  heart: 'vec2 q=(v-.5)*vec2(size.x/size.y,-1.); float s=e*4.2+.001; return cut(-heart(q/s*1.2)*s,.008);',
  leak: 'vec4 c=mix(texture(ta,v),texture(tb,v),smoothstep(.35,.65,p)); float x=v.x-(p*2.4-.7); vec3 w=(vec3(1.,.55,.15)*smoothstep(.55,0.,abs(x))+vec3(1.,.95,.8)*smoothstep(.22,0.,abs(x)))*sin(p*PI); return vec4(c.a-(c.a-c.rgb)*(1.-clamp(w,0.,1.)),c.a);',
  squeeze: 'float k=abs(1.-2.*p); vec2 q=vec2((v.x-.5)/max(k,.001)+.5,v.y); return p<.5?A(q):B(q);',
};
export const transitionShader = id => `${TR_HEAD}vec4 tr(){ ${TR[id]} }\nvoid main(){ o=tr(); }`;
export const KNOWN_EFFECTS = Object.keys(FX);
export const KNOWN_TRANSITIONS = Object.keys(TR);

/** Mode numbers follow the BLENDS list. The backdrop is `back`; the first five modes GL can do alone are not here. */
const BLEND = `
uniform sampler2D back; uniform int mode;
vec3 sl(vec3 c,float l){ float d=l-luma(c); c+=d; float x=luma(c),n=min(c.r,min(c.g,c.b)),m=max(c.r,max(c.g,c.b)); if(n<0.) c=x+(c-x)*x/(x-n); if(m>1.) c=x+(c-x)*(1.-x)/(m-x); return c; }
vec3 mixer(vec3 b,vec3 s){
 if(mode==1) return b*s; if(mode==2) return 1.-(1.-b)*(1.-s); if(mode==3) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));
 if(mode==4) return min(b,s); if(mode==5) return max(b,s); if(mode==6) return min(b+s,1.); if(mode==7) return abs(b-s); if(mode==8) return b+s-2.*b*s;
 if(mode==9) return mix(b-(1.-2.*s)*b*(1.-b),b+(2.*s-1.)*(sqrt(b)-b),step(.5,s)); if(mode==10) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
 if(mode==11) return min(b/max(1.-s,.001),1.); if(mode==12) return 1.-min((1.-b)/max(s,.001),1.); if(mode==13) return sl(s,luma(b)); if(mode==14) return sl(b,luma(s)); return s; }
vec4 blend(vec4 s,vec2 at){ vec4 b=texture(back,at); vec3 bc=b.a>0.?b.rgb/b.a:vec3(0.); vec3 sc=s.a>0.?s.rgb/s.a:vec3(0.); vec3 m=mixer(bc,sc); return vec4(s.rgb*(1.-b.a)+m*s.a*b.a+b.rgb*(1.-s.a),s.a+b.a*(1.-s.a)); }
`;

/** Puts a treated picture on the frame, with crop, mask, opacity and blend mode. */
export const placeShader = blended => `${HEAD}uniform sampler2D t; uniform vec2 px,frame,flip; uniform vec4 crop; uniform float opacity,deep;
uniform int mask; uniform vec4 box; uniform vec3 shape; uniform vec2 pic; ${blended ? BLEND : ''}
float star(vec2 q){ float g=atan(q.x,-q.y),s=2.*PI/5.; g=mod(g+s*.5,s)-s*.5; vec2 r=length(q)*vec2(cos(g),abs(sin(g))); vec2 k1=vec2(1.,0.),k2=vec2(cos(PI/5.),sin(PI/5.))*.42; vec2 d=k2-k1,n=normalize(vec2(-d.y,d.x)); return dot(r-k1,-n); }
float heart(vec2 q){ q=vec2(abs(q.x),-q.y)*.62; q.y+=.42; if(q.y+q.x>1.) return (length(q-vec2(.25,.75))-.35355)/.62; vec2 w=q-vec2(0.,1.); vec2 z=q-.5*max(q.x+q.y,0.); return sqrt(min(dot(w,w),dot(z,z)))*sign(q.x-q.y)/.62; }
float maskAt(){ vec2 q=(v-.5-box.xy)*pic; float c=cos(shape.x),s=sin(shape.x); q=mat2(c,-s,s,c)*q; vec2 h=max(box.zw*pic*.5,vec2(1.)); float d;
 if(mask==1){ vec2 w=abs(q)-h; d=length(max(w,0.))+min(max(w.x,w.y),0.); } else if(mask==2) d=(length(q/h)-1.)*min(h.x,h.y); else if(mask==3) d=q.y; else if(mask==4) d=abs(q.y)-h.y;
 else if(mask==5) d=heart(q/h)*min(h.x,h.y); else d=star(q/h)*min(h.x,h.y);
 float f=max(shape.y,.75); float m=1.-smoothstep(-f,f,d); return shape.z>0.?1.-m:m; }
void main(){ vec2 size=deep>0.?1./max(fwidth(v),vec2(1e-5)):px; vec2 lo=(v-crop.xz)*size,hi=(1.-crop.yw-v)*size; vec2 e=clamp(min(lo,hi)+.5,0.,1.); float edge=e.x*e.y; if(edge<=0.) discard;
 vec2 q=clamp(v,0.,1.); q=mix(q,1.-q,flip); vec4 c=texture(t,q)*edge*opacity; if(mask>0) c*=maskAt();
 ${blended ? 'o=blend(c,gl_FragCoord.xy/frame);' : 'o=c;'} }`;
