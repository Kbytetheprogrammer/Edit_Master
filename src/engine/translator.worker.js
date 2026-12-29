// Runs the translator of Firefox (Bergamot, compiled to WebAssembly) away from the interface.
/* global importScripts */
const memory = (module, bytes, align) => { const block = new module.AlignedMemory(bytes.byteLength, align); block.getByteArrayView().set(new Int8Array(bytes)); return block; };
// The program is optimised for few memory: one model of each direction, no cache.
const CONFIG = 'beam-size: 1\nnormalize: 1.0\nword-penalty: 0\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 128\nmax-length-factor: 2.0\nskip-cost: true\ncpu-threads: 0\nquiet: true\nquiet-translation: true\ngemm-precision: int8shiftAlphaAll\nalignment: soft\n';
const FALLBACK = ['int8_prepare_a', 'int8_prepare_b', 'int8_prepare_b_from_transposed', 'int8_prepare_b_from_quantized_transposed', 'int8_prepare_bias', 'int8_multiply_and_add_bias', 'int8_select_columns_of_b'];
const camel = name => `${name.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())}Fallback`;
let module; let service; let models = [];

async function start({ script, wasm, parts }) {
  const program = await (await fetch(wasm)).arrayBuffer();
  module = await new Promise((resolve, reject) => {
    self.Module = {
      instantiateWasm(imports, accept) {
        WebAssembly.instantiate(program, { ...imports, wasm_gemm: Object.fromEntries(FALLBACK.map(name => [name, (...values) => self.Module.asm[camel(name)](...values)])) }).then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized() { resolve(self.Module); },
      onAbort: reject,
    };
    importScripts(script);
  });
  service = new module.BlockingService({ cacheSize: 0 });
  models = parts.map(({ model, lexicalShortlist, vocab }) => {
    const vocabs = new module.AlignedMemoryList(); vocabs.push_back(memory(module, vocab, 64));
    return new module.TranslationModel(CONFIG, memory(module, model, 256), memory(module, lexicalShortlist, 64), vocabs, null);
  });
}

function translate(text) {
  const input = new module.VectorString(); input.push_back(text);
  const options = new module.VectorResponseOptions(); options.push_back({ alignment: false, html: true, qualityScores: false });
  const answers = models.length > 1 ? service.translateViaPivoting(models[0], models[1], input, options) : service.translate(models[0], input, options);
  const result = answers.get(0).getTranslatedText();
  input.delete(); options.delete(); answers.delete();
  return result;
}

self.onmessage = async ({ data }) => {
  try { self.postMessage({ id: data.id, result: data.start ? await start(data.start) : translate(data.text) }); }
  catch (error) { self.postMessage({ id: data.id, error: String(error?.message || error) }); }
};
