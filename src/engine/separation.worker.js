// The heavy part of telling voice from music, away from the interface.
import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { separateVoice } from './separation.js';

let voice; let music;
const heard = async (session, sound) => (await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', sound, [2, 1, 512, 1024]) }))[session.outputNames[0]].data;
self.onmessage = async ({ data }) => {
  try {
    if (data.start) {
      // One thread: several would need a page header that the program does not send, and the rest of the PC stays free.
      ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href };
      [voice, music] = [await ort.InferenceSession.create(new Uint8Array(data.start.voice)), await ort.InferenceSession.create(new Uint8Array(data.start.music))];
      self.postMessage({ id: data.id, result: true });
      return;
    }
    const pairs = new Int16Array(data.sound); const count = pairs.length / 2;
    const [left, right] = [new Float32Array(count), new Float32Array(count)];
    for (let index = 0; index < count; index += 1) { left[index] = pairs[index * 2] / 32768; right[index] = pairs[index * 2 + 1] / 32768; }
    const [l, r] = await separateVoice(left, right, async sound => ({ voice: await heard(voice, sound), music: await heard(music, sound) }), share => self.postMessage({ id: data.id, share }));
    const spoken = new Int16Array((data.to - data.from) * 2); const rest = new Int16Array(spoken.length);
    const whole = value => Math.max(-32768, Math.min(32767, Math.round(value * 32768)));
    for (let index = data.from; index < data.to; index += 1) for (const [side, part] of [[0, l], [1, r]]) {
      const place = (index - data.from) * 2 + side;
      spoken[place] = whole(part[index]);
      rest[place] = Math.max(-32768, Math.min(32767, pairs[index * 2 + side] - spoken[place]));
    }
    self.postMessage({ id: data.id, result: { voice: spoken.buffer, music: rest.buffer } }, [spoken.buffer, rest.buffer]);
  } catch (error) { self.postMessage({ id: data.id, error: String(error?.message || error) }); }
};
