// How long the graphics card takes for work like that of the monitor: receive a picture,
// blur it and mix it. Used only to compare the two cards of a laptop.
const SHADER = `#version 300 es
precision highp float; uniform sampler2D image; uniform float turn; out vec4 color;
void main(){ vec2 uv = gl_FragCoord.xy / vec2(1280., 720.); vec4 sum = vec4(0.); for (int i = 0; i < 24; i++) { float a = float(i) * 0.2618 + turn; sum += texture(image, uv + vec2(cos(a), sin(a)) * float(i) * 0.0006); } color = sum / 24.; }`;

/** Milliseconds per frame, or 0 when it could not be measured. */
export async function measureCard(frames = 40) {
  const canvas = new OffscreenCanvas(1280, 720);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return 0;
  const picture = new OffscreenCanvas(1280, 720); const paint = picture.getContext('2d');
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(vec2[3](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.))[gl_VertexID], 0., 1.); }'], [gl.FRAGMENT_SHADER, SHADER]]) {
    const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const pixel = new Uint8Array(4); const turn = gl.getUniformLocation(program, 'turn'); const times = [];
  for (let frame = 0; frame < frames; frame += 1) {
    paint.fillStyle = `hsl(${frame * 9} 70% 50%)`; paint.fillRect(frame * 20, 0, 400, 720);
    const start = performance.now();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.uniform1f(turn, frame); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits for the card
    times.push(performance.now() - start);
    if (performance.now() - start > 400) break; // too slow to insist
    await new Promise(resolve => { setTimeout(resolve, 4); });
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  // The first ones compile and warm the card up.
  const settled = times.slice(Math.min(8, times.length - 1)).sort((a, b) => a - b);
  return settled[settled.length >> 1];
}
