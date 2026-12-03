const NOISE = `
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float v=0.,s=.5;for(int i=0;i<5;i++){v+=s*n(p);p*=2.02;s*=.5;}return v;}
`;

/**
 * Lot artwork: slow warm flow; a ring of light radiates from the bottom on each new bid.
 * Uniforms: uTime, uPulse (0 = just bid … 1 = idle), uA/uB/uC (deep, mid, highlight).
 */
export const FLOW_FRAGMENT = `precision mediump float;
uniform vec2 uResolution;uniform float uTime;uniform float uPulse;uniform vec3 uA;uniform vec3 uB;uniform vec3 uC;
${NOISE}
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;float asp=uResolution.x/uResolution.y;vec2 p=vec2(uv.x*asp,uv.y)*2.4;
 float w=fbm(p+vec2(uTime*.05,-uTime*.035));
 float w2=fbm(p*1.25+w*1.8+vec2(-uTime*.04,uTime*.025));
 vec3 col=mix(uA,uB,smoothstep(.2,.8,w2));
 col=mix(col,uC,smoothstep(.6,.95,w2)*.55);
 vec2 d=vec2((uv.x-.5)*asp,uv.y+.05);float rr=length(d);
 float ring=exp(-pow((rr-uPulse*1.6)*10.,2.))*(1.-uPulse);
 col+=uC*ring*.75;
 col*=mix(.42,1.,smoothstep(0.,.75,uv.y));
 gl_FragColor=vec4(col,1.);
}`;

/**
 * Hall stage: three slow sweeping spotlights in haze. uFocus (0..1) draws the beams onto the
 * clock in the closing seconds; uSold holds them there with a warm wash.
 */
export const SPOTLIGHT_FRAGMENT = `precision mediump float;
uniform vec2 uResolution;uniform float uTime;uniform float uPulse;uniform float uFocus;uniform float uSold;uniform float uStrength;
uniform vec3 uStage;uniform vec3 uHaze;uniform vec3 uBeam;uniform vec3 uAccent;uniform float uFocusX;
${NOISE}
float beam(vec2 p,vec2 s,vec2 target,float w){
 vec2 v=p-s;float len=length(v);vec2 d=normalize(target-s);
 float c=dot(v/max(len,1e-4),d);
 return smoothstep(cos(w),cos(w*.25),c)*exp(-len*.7);
}
float pool(vec2 p,vec2 c,float rx){vec2 q=(p-c)/vec2(rx,rx*.28);return exp(-dot(q,q)*1.6);}
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;float asp=uResolution.x/uResolution.y;vec2 p=vec2(uv.x*asp,uv.y);
 vec3 col=mix(uStage,uHaze,smoothstep(0.,1.,uv.y)*.6);
 float dust=fbm(p*3.+vec2(uTime*.05,-uTime*.08));
 vec2 centre=vec2(asp*uFocusX,.5);
 float f=clamp(max(uFocus,uSold),0.,1.);
 vec2 s1=vec2(asp*.12,1.12);vec2 s2=vec2(asp*.5,1.18);vec2 s3=vec2(asp*.88,1.12);
 vec2 g1=mix(vec2(asp*(.30+.22*sin(uTime*.9)),.05),centre,f);
 vec2 g2=mix(vec2(asp*(.50+.30*sin(uTime*.7+2.1)),.05),centre,f);
 vec2 g3=mix(vec2(asp*(.70+.22*sin(uTime*.8+4.2)),.05),centre,f);
 float w=mix(.16,.09,f);
 float b=(beam(p,s1,g1,w)+beam(p,s2,g2,w*1.1)+beam(p,s3,g3,w))*(.55+.65*dust);
 float pools=(pool(p,vec2(g1.x,.07),.22)+pool(p,vec2(g2.x,.07),.26)+pool(p,vec2(g3.x,.07),.22))*(1.-f);
 float hot=f*exp(-dot((p-centre)/.34,(p-centre)/.34));
 vec3 light=uBeam*(b*.55+pools*.25)+uAccent*hot*.45;
 float rr=length(p-centre);light+=uAccent*exp(-pow((rr-uPulse*1.3)*9.,2.))*(1.-uPulse)*.5;
 light+=uAccent*uSold*.12*(.6+.4*sin(uTime*2.));
 col+=light*uStrength;
 col*=mix(.55,1.,smoothstep(1.25,.35,length((uv-.5)*vec2(1.,.9))));
 col+=(h(gl_FragCoord.xy+uTime)-.5)/255.;
 gl_FragColor=vec4(col,1.);
}`;
