// What an assistant reads before writing code for the video.
import { ANIMATIONS_IN_CODE } from './animations.js';

const ANIMATION = `ANIMATION IN CODE (write_animation)
A clip that a JavaScript function draws, over a transparent background. It goes on the timeline like any layer, so position, size, opacity, 3D turn, masks, effects, keyframes, trimming and export work on it.

function draw(ctx, { time, duration, progress, width, height, params }) { ... }

- Called once for each frame. The canvas is clean and ctx is new every time. "time" is in seconds from the start of the clip, "duration" is the length of the clip, "progress" goes from 0 to 1.
- Draw in units of the space given by width and height: the shorter side always has 1080 (16:9 is 1920x1080, 9:16 is 1080x1920). Do not fix positions for one format; use width and height.
- The picture must depend only on time and params. Never add to a variable from one frame to the next: the person jumps on the timeline and the export draws the frames again. Compute lists and constants outside draw.
- ctx has the methods and properties of CanvasRenderingContext2D: paths, Path2D (also with SVG path text), rect, roundRect, arc, ellipse, curves, fill, stroke, clip, text with measureText, letterSpacing, gradients, shadows, filter (blur, brightness...), globalAlpha, globalCompositeOperation, transforms, setLineDash. There is no drawImage of pictures, getImageData or createPattern: pictures and videos are clips of their own.
- createLayer() gives a transparent sheet of the same size: draw on layer.ctx and put it with ctx.drawImage(layer, x, y, w, h). Good for masks and for fading a whole group. At most 8 per frame.
- Ready helpers: clamp(v, low = 0, high = 1), lerp(a, b, share), remap(v, a, b, c, d), ease.linear/in/out/inOut/outBack/outElastic/outBounce (they take 0 to 1 and clamp by themselves), random(number) for a fixed random value from 0 to 1, noise(x, y, z) from -1 to 1, console.log (its lines come back in the answer).
- There is no page, network, file, timer or clock. Date does not exist. A frame that takes too long stops the animation. Aim for under 15 milliseconds.
- Fonts inside the program: Anton, Barlow (400 and 700), Caveat (700), "DM Serif Display". Others only if this computer has them.
- Leave the last half second for the way out when it makes sense: use duration.

Settings that the person can move, with keyframes for the numbers. Declare them in the code:
const PARAMS = {
  size: { label: 'Tamanho', value: 120, min: 20, max: 400, step: 1 },
  color: { label: 'Cor', value: '#ff7a00' },
  title: { label: 'Texto', value: 'Olá' },
  ring: { label: 'Mostrar o anel', value: true },
  side: { label: 'Lado', value: 'left', options: [['left', 'Esquerda'], ['right', 'Direita']] },
};
Every text, colour and measure that the person may want to change should be a setting. Write the labels in the language of the person.
The number "size" can be animated from outside with set_keyframes, param "code.values.size".`;

const SHADERS = `EFFECT AND TRANSITION IN CODE (write_effect)
GLSL ES 3.00 fragment code that changes the picture of a clip. It runs in the graphics card.

Effect, as in Shadertoy, with one image:
void mainImage(out vec4 fragColor, in vec2 fragCoord) { vec2 uv = fragCoord / iResolution.xy; vec3 color = texture(iChannel0, uv).rgb; ... fragColor = vec4(color, 1.0); }
iChannel0 is the picture of the clip, iTime is in seconds, uv.y = 0 is the bottom. The strength slider of the effect mixes the result with the original by itself. A clip of a rectangle shape with an effect that ignores iChannel0 is a background made in code.

Transition, as in gl-transitions:
vec4 transition(vec2 uv) { return mix(getFromColor(uv), getToColor(uv), progress); }
progress goes from 0 to 1 and ratio is width / height. At 0 it must show only the first picture and at 1 only the second.

No other uniforms or images. Constants at the top are welcome. The answer gives the id: use it in change_clips (effects) or set_transition.`;

const WAY = `WAY OF WORKING
1. get_project to know the format, the length and what is on the timeline.
2. Write the code. You may send it as text, or as "file": the full path of a .js or .glsl file of this computer, good for long code that you will keep editing.
3. After writing, look at it with see_frame, using "times" to see several moments in one picture. Correct with change_animation.
4. read_code gives back the code of a clip or effect, also when the person changed it.
The answer brings warnings: blank (nothing was drawn), still (nothing moves), memory (the picture depends on the previous frames and will be different in the export), heavy (it will not play smoothly here).`;

export function codingGuide(topic, example) {
  const sample = ANIMATIONS_IN_CODE.find(item => item[0] === example)?.[2];
  const part = topic === 'animation' ? ANIMATION : topic === 'effect' ? SHADERS : `${ANIMATION}\n\n${SHADERS}`;
  return [WAY, part, `EXAMPLES that come with the program: ${ANIMATIONS_IN_CODE.map(([id, name]) => `${id} (${name})`).join(', ')}. Ask for one with "example".`, sample && `EXAMPLE ${example}\n${sample}`].filter(Boolean).join('\n\n');
}
