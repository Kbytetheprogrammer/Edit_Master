// Voice and music apart: the arithmetic around the Spleeter network (Deezer, MIT). The network
// only sees how loud each frequency is; its two answers become a mask over the original sound.

export const RATE = 44_100;
const SIZE = 4096;
const HOP = 1024;
const BINS = 1024;
const FRAMES = 512;
/** Frames on each side that only give context, so that the joins between pieces are not heard. */
const EDGE = 24;

const REVERSED = (() => { const table = new Uint16Array(SIZE); for (let index = 0; index < SIZE; index += 1) { let value = 0; for (let bit = 0; bit < 12; bit += 1) if (index & (1 << bit)) value |= 1 << (11 - bit); table[index] = value; } return table; })();
const COS = Float32Array.from({ length: SIZE / 2 }, (_, index) => Math.cos(2 * Math.PI * index / SIZE));
const SIN = Float32Array.from({ length: SIZE / 2 }, (_, index) => -Math.sin(2 * Math.PI * index / SIZE));
const WINDOW = Float32Array.from({ length: SIZE }, (_, index) => 0.5 - 0.5 * Math.cos(2 * Math.PI * index / SIZE));

/** Fourier transform in place. The two channels travel together, one as the real part. */
export function transform(re, im) {
  for (let index = 0; index < SIZE; index += 1) { const other = REVERSED[index]; if (other > index) { [re[index], re[other]] = [re[other], re[index]]; [im[index], im[other]] = [im[other], im[index]]; } }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / 2 / half;
    for (let start = 0; start < SIZE; start += half * 2) {
      for (let offset = 0, turn = 0; offset < half; offset += 1, turn += step) {
        const a = start + offset; const b = a + half;
        const x = re[b] * COS[turn] - im[b] * SIN[turn]; const y = re[b] * SIN[turn] + im[b] * COS[turn];
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}

/**
 * `left` and `right`: samples at 44.1 kHz. `network(magnitudes)` answers { voice, music }, both with
 * 2 × 1 × 512 × 1024 values. Returns the voice; what is left of the original is the music.
 */
export async function separateVoice(left, right, network, report = () => {}, signal = null) {
  const { length } = left;
  const voice = [new Float32Array(length), new Float32Array(length)];
  // Four windows overlap at each moment; squared, they add up to 1.5.
  const scale = 1 / (1.5 * SIZE);
  const total = Math.ceil(length / HOP) + 3;
  const stride = FRAMES - EDGE * 2;
  const spectrum = { re: new Float32Array(FRAMES * SIZE), im: new Float32Array(FRAMES * SIZE) };
  const magnitudes = new Float32Array(2 * FRAMES * BINS);
  for (let first = 0; first < total; first += stride) {
    if (signal?.aborted) throw new Error('CANCELADO');
    magnitudes.fill(0);
    for (let row = 0; row < FRAMES; row += 1) {
      const at = (first + row - EDGE - 3) * HOP;
      const re = spectrum.re.subarray(row * SIZE, (row + 1) * SIZE); const im = spectrum.im.subarray(row * SIZE, (row + 1) * SIZE);
      re.fill(0); im.fill(0);
      if (at + SIZE <= 0 || at >= length) continue;
      for (let index = Math.max(0, -at); index < SIZE && at + index < length; index += 1) { re[index] = left[at + index] * WINDOW[index]; im[index] = right[at + index] * WINDOW[index]; }
      transform(re, im);
      for (let bin = 0; bin < BINS; bin += 1) {
        const mirror = (SIZE - bin) % SIZE;
        magnitudes[row * BINS + bin] = Math.hypot(re[bin] + re[mirror], im[bin] - im[mirror]) / 2;
        magnitudes[(FRAMES + row) * BINS + bin] = Math.hypot(im[bin] + im[mirror], re[mirror] - re[bin]) / 2;
      }
    }
    const answer = await network(magnitudes);
    for (let row = EDGE; row < FRAMES - EDGE; row += 1) {
      const at = (first + row - EDGE - 3) * HOP;
      if (at + SIZE <= 0 || at >= length) continue;
      const re = spectrum.re.subarray(row * SIZE, (row + 1) * SIZE); const im = spectrum.im.subarray(row * SIZE, (row + 1) * SIZE);
      let top = 0;
      const [mr, mi] = [new Float32Array(SIZE), new Float32Array(SIZE)];
      for (let bin = 0; bin <= SIZE / 2; bin += 1) {
        const mirror = (SIZE - bin) % SIZE;
        const share = [0, 1].map(channel => {
          // Above 11 kHz the network says nothing: the highest part it knows stands for the rest.
          if (bin >= BINS) return top;
          const place = (channel * FRAMES + row) * BINS + bin;
          const [v, m] = [answer.voice[place], answer.music[place]];
          return (v * v + 1e-10) / (v * v + m * m + 2e-10);
        });
        if (bin >= BINS - 128 && bin < BINS) top += (share[0] + share[1]) / 256;
        const [lr, li] = [(re[bin] + re[mirror]) / 2 * share[0], (im[bin] - im[mirror]) / 2 * share[0]];
        const [rr, ri] = [(im[bin] + im[mirror]) / 2 * share[1], (re[mirror] - re[bin]) / 2 * share[1]];
        mr[bin] = lr - ri; mi[bin] = li + rr;
        mr[mirror] = lr + ri; mi[mirror] = rr - li;
      }
      // Backwards is the same transform with the parts exchanged.
      transform(mi, mr);
      for (let index = Math.max(0, -at); index < SIZE && at + index < length; index += 1) { voice[0][at + index] += mr[index] * WINDOW[index] * scale; voice[1][at + index] += mi[index] * WINDOW[index] * scale; }
    }
    report(Math.min(1, (first + stride) / total));
  }
  return voice;
}
