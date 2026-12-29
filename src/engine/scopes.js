// Light and colour of a frame as graphs. Everything is counted from a small copy of the picture.

export const SCOPE = { width: 256, height: 128 };
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * `pixels`: RGBA of a small frame. Answers RGBA of 256 × 128 with the graph of `kind`:
 * `wave` (light by position), `parade` (the same for each colour), `histogram` or `vector` (hue and saturation).
 */
export function drawScope(kind, pixels, width, height) {
  const { width: W, height: H } = SCOPE;
  const count = new Float32Array(W * H * 3);
  const put = (x, y, channel, value) => { if (x >= 0 && x < W && y >= 0 && y < H) count[(y * W + x) * 3 + channel] += value; };
  const total = width * height;
  if (kind === 'histogram') {
    const bars = [new Float32Array(W), new Float32Array(W), new Float32Array(W)];
    for (let index = 0; index < total; index += 1) for (let channel = 0; channel < 3; channel += 1) bars[channel][pixels[index * 4 + channel]] += 1;
    // Pure black and white would flatten everything else.
    const top = Math.max(1, ...bars.flatMap(bar => [...bar.slice(2, 254)]));
    bars.forEach((bar, channel) => bar.forEach((value, x) => { const tall = Math.min(H, Math.round(value / top * (H - 4))); for (let y = 0; y < tall; y += 1) count[((H - 1 - y) * W + x) * 3 + channel] = 170; }));
  } else {
    // The same brightness of graph for any size of frame.
    const force = kind === 'vector' ? 90_000 / total : 14_000 / total;
    for (let index = 0; index < total; index += 1) {
      const [r, g, b] = [pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2]];
      const share = (index % width) / width;
      if (kind === 'wave') { const y = H - 1 - Math.round(luma(r, g, b) / 255 * (H - 1)); const x = Math.floor(share * W); put(x, y, 0, force); put(x, y, 1, force); put(x, y, 2, force); }
      else if (kind === 'parade') [r, g, b].forEach((value, channel) => { const x = Math.floor((channel + share * 0.96 + 0.02) / 3 * W); put(x, H - 1 - Math.round(value / 255 * (H - 1)), channel, force * 1.4); });
      else {
        const [u, v] = [-0.1146 * r - 0.3854 * g + 0.5 * b, 0.5 * r - 0.4542 * g - 0.0458 * b];
        const [x, y] = [Math.round(W / 2 + u / 255 * H), Math.round(H / 2 - v / 255 * H)];
        const strong = Math.max(r, g, b, 1); put(x, y, 0, force * (0.25 + r / strong)); put(x, y, 1, force * (0.25 + g / strong)); put(x, y, 2, force * (0.25 + b / strong));
      }
    }
  }
  const out = new Uint8ClampedArray(W * H * 4);
  for (let index = 0; index < W * H; index += 1) { const at = index * 3; for (let channel = 0; channel < 3; channel += 1) out[index * 4 + channel] = kind === 'histogram' ? count[at + channel] : 255 * (1 - Math.exp(-count[at + channel] / 60)); out[index * 4 + 3] = 255; }
  return out;
}

/** Share of the frame without detail, in pure black or pure white. */
export function clipped(pixels) {
  let [dark, bright] = [0, 0]; const total = pixels.length / 4;
  for (let index = 0; index < total; index += 1) { const [r, g, b] = [pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2]]; if (r < 4 && g < 4 && b < 4) dark += 1; else if (r > 251 && g > 251 && b > 251) bright += 1; }
  return { dark: dark / total, bright: bright / total };
}

// --- Same colour in two clips --------------------------------------------------------------

/** Middle and spread of each colour, leaving out what is transparent or burnt. */
export function colorOf(pixels) {
  const lists = [[], [], []]; let strength = 0; let total = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue;
    const color = [pixels[index], pixels[index + 1], pixels[index + 2]];
    if (Math.max(...color) < 6 || Math.min(...color) > 249) continue;
    color.forEach((value, channel) => lists[channel].push(value / 255));
    strength += (Math.max(...color) - Math.min(...color)) / 255; total += 1;
  }
  if (total < 50) return null;
  const mean = lists.map(list => list.reduce((sum, value) => sum + value, 0) / total);
  const spread = lists.map((list, channel) => Math.max(0.02, Math.sqrt(list.reduce((sum, value) => sum + (value - mean[channel]) ** 2, 0) / total)));
  return { mean, spread, strength: strength / total };
}

/** Position of the wheel [x, y, level] that adds these amounts to red, green and blue. */
export function wheelFor(rgb) {
  const level = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const [r, g, b] = rgb.map(value => (value - level) / 0.6);
  const [x, y] = [r, (g - b) / Math.sqrt(3)];
  const size = Math.max(1, Math.hypot(x, y));
  return [x / size, y / size, Math.max(-1, Math.min(1, level))];
}

/** Lights and shadows of the wheels that take one colour to the other. `past`: wheels already on. */
export function matchWheels(from, to, past = null) {
  const straight = [0, 1, 2].map(channel => {
    // out = a × in + b, softened so that very different scenes do not break.
    const a = Math.max(0.5, Math.min(2, to.spread[channel] / from.spread[channel])) ** 0.85;
    const b = to.mean[channel] - a * from.mean[channel];
    const before = past ? past[channel] : { a: 1, b: 0 };
    return { a: before.a * a, b: a * before.b + b };
  });
  // The shader does c + lift × 0.4 × (1 − c) and then multiplies by 1 + gain × 0.8.
  const lift = straight.map(({ a, b }) => Math.max(-1.2, Math.min(1.2, b / Math.max(0.2, a + b) / 0.4)));
  const gain = straight.map(({ a, b }) => Math.max(-1, Math.min(1.5, (a + b - 1) / 0.8)));
  return { straight, wheels: { lift: wheelFor(lift), gain: wheelFor(gain) } };
}
