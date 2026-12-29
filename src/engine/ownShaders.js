// Transitions written for gl-transitions and effects written for Shadertoy, adapted to this program.
import { ownItem } from '../core/own.js';

const HEAD = `#version 300 es
precision highp float; precision highp int;
in vec2 v; out vec4 em_o;
#define texture2D texture
`;
/** Uniforms with their value in a comment, as in gl-transitions, become constants. */
export function settle(code) {
  return code.replace(/\r\n?/g, '\n').replace(/^\s*#\s*(version|extension|pragma|line)[^\n]*$/gm, '').replace(/^\s*precision\s+\w+\s+\w+\s*;/gm, '')
    .replace(/^([ \t]*)uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+([^;]+);([^\n]*)$/gm, (line, space, type, names, note) => {
      if (/^sampler/.test(type)) throw new Error('Este arquivo precisa de imagens extras, que não vêm dentro dele.');
      const inside = /^([^/]*?)\s*\/\*\s*=\s*([^*]+?)\s*\*\/\s*$/.exec(names);
      const list = (inside ? inside[1] : names).split(',').map(name => name.trim()).filter(Boolean);
      const value = inside?.[2] || /=\s*([^;]+?)\s*;?\s*(?:\*\/.*)?$/.exec(note.replace(/^\s*\/[/*]/, ''))?.[1];
      const known = new Set(['progress', 'ratio', 'iTime', 'iResolution', 'iTimeDelta', 'iFrame', 'iMouse', 'iDate']);
      return list.filter(name => !known.has(name)).map(name => `${space}const ${type} ${name} = ${type}(${value || (/^b/.test(type) ? 'false' : '0')});`).join(' ');
    });
}

const transition = code => `${HEAD}uniform sampler2D ta,tb; uniform vec2 size; uniform float p; float progress; float ratio;
vec4 getFromColor(vec2 q){ return texture(ta,vec2(q.x,1.-q.y)); }
vec4 getToColor(vec2 q){ return texture(tb,vec2(q.x,1.-q.y)); }
#line 1
${code}
void main(){ progress=p; ratio=size.x/size.y; vec4 em_c=clamp(transition(vec2(v.x,1.-v.y)),0.,1.); em_o=vec4(min(em_c.rgb,vec3(em_c.a)),em_c.a); }`;

const effect = code => `${HEAD}uniform sampler2D t; uniform sampler2D iChannel0; uniform vec2 size; uniform float a,time; vec3 iResolution; float iTime; float iTimeDelta; int iFrame; vec4 iMouse; vec4 iDate;
#line 1
${code}
void main(){ iResolution=vec3(size,1.); iTime=time; iTimeDelta=1./30.; iFrame=int(time*30.); iMouse=vec4(0.); iDate=vec4(2026.,1.,1.,time);
vec4 em_c=vec4(0.,0.,0.,1.); mainImage(em_c,vec2(v.x,1.-v.y)*size); vec4 em_s=texture(t,v); em_o=vec4(mix(em_s.rgb,clamp(em_c.rgb,0.,1.)*em_s.a,a),em_s.a); }`;

export function ownShader(id) {
  const { kind, code } = ownItem(id);
  return kind === 'transition' ? transition(settle(code)) : effect(settle(code));
}

/** What a .glsl file is, by the function it has. */
export function kindOfCode(code) {
  if (/\bvec4\s+transition\s*\(/.test(code)) return 'transition';
  if (/\bvoid\s+mainImage\s*\(/.test(code)) {
    if (/\biChannel[1-3]\b/.test(code)) throw new Error('Este efeito usa mais de uma imagem e não funciona sozinho.');
    return 'effect';
  }
  throw new Error('Este arquivo não é uma transição do gl-transitions nem um efeito do Shadertoy.');
}
