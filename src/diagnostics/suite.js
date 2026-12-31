// Complete diagnostic. Runs only when asked. Each check says what it did, what it expected and
// what came back, so that a failure can be repeated and found in the code.
import { command, desktop, engine, errorText, fileUrl } from '../api.js';
import { ANIMATIONS, BLENDS, CAPTION_STYLES, EFFECTS, FILTERS, FORMATS, LAYOUTS, LOOPS, MASKS, SHAPES, SPEED_CURVES, TEXT_ANIMATIONS, TEXT_STYLES, TRANSITIONS, VOICES } from '../core/catalog.js';
import * as C from '../core/captions.js';
import { LESSONS } from '../core/lessons.js';
import { clean, forgetOwn, registerOwn } from '../core/own.js';
import { ANIMATIONS_IN_CODE } from '../core/animations.js';
import { cleanCode } from '../core/codeClip.js';
import * as P from '../core/project.js';
import { dress, EMPTY_BRAND } from '../core/brand.js';
import { addCovers, coverClips } from '../core/censor.js';
import { suggestCuts } from '../core/highlights.js';
import { lineUp, zoomKeys } from '../core/recording.js';
import { shaped } from '../core/shapes.js';
import { audioPlan } from '../core/scene.js';
import { TEMPLATES, lengthOf } from '../core/templates.js';
import { GIFS } from '../core/gifs.js';
import { MUSIC, SOUNDS } from '../core/sounds.js';
import { durationOf, endOf } from '../core/time.js';
import { findBeats, findSilences, levelsOf } from '../engine/analysis.js';
import { parseCube } from '../engine/color.js';
import { colorOf, matchWheels } from '../engine/scopes.js';
import { FrameMaker, exportSound, exportStill, exportVideo } from '../engine/exporter.js';
import { NO_STEPS, process as treat } from '../engine/processing.js';
import { parseSrt } from '../editing.js';
import { buildDiagnosticReport } from '../diagnosticsScan.js';
import { animationOf } from '../engine/stills.js';
import { join } from '../ui/Sounds.jsx';
import { stickerFile } from '../ui/templates.js';
import { tryShader } from '../ui/ownTest.js';
import { ACTIONS, dice, problemsOf, session } from './fuzz.js';

export const GROUPS = [
  ['install', 'Instalação e computador'], ['project', 'Projeto aberto'], ['engine', 'Motor de vídeo e som'], ['drawing', 'Desenho de cada recurso'], ['mixes', 'Recursos combinados'],
  ['timeline', 'Edição ao acaso na linha do tempo'], ['export', 'Exportação'], ['automation', 'Automações'], ['screens', 'Telas, temas e idiomas'], ['use', 'Uso ao acaso da interface'],
];

class Failure extends Error { constructor(message, steps) { super(message); this.steps = steps; } }
const expect = (condition, message, steps) => { if (!condition) throw new Failure(message, steps); };
const near = (value, wanted, margin, what) => expect(Math.abs(value - wanted) <= margin, `${what}: esperado ${wanted} (±${margin}), veio ${value}.`);
class Skip extends Error {}

// --- Helpers -----------------------------------------------------------------------------

let samples = null; let media = null;
/** Test files made by FFmpeg, described as the library describes them. */
async function material() {
  if (media) return media;
  samples = await engine('samples');
  const list = [['video', 'video', 'video'], ['vertical', 'vertical', 'video'], ['som', 'som', 'audio'], ['foto', 'foto', 'image'], ['vidro', 'vidro', 'image'], ['cenas', 'cenas', 'video']];
  media = await Promise.all(list.map(async ([id, file, type]) => ({ id: `teste-${id}`, name: `${file} de teste`, type, path: samples[file], size: 1, ...await engine('probe', { path: samples[file] }) })));
  return media;
}
const item = id => media.find(entry => entry.id === `teste-${id}`);
const clipOf = (id, fields = {}) => { const clip = P.clipFromMedia(item(id)); return { ...clip, out: item(id).type === 'image' ? 3 : clip.out, ...fields }; };
const projectOf = (clips, canvas = {}) => { let project = { ...P.createProject('Diagnóstico', { height: 360, fps: 30, ...canvas }), magnet: false }; for (const { layer, ...clip } of clips) project = P.addClips(project, [clip], { time: clip.start, trackId: layer ? 'new' : null }); return project; };

/** Draw one frame with the renderer of the export. */
async function draw(project, time, { width = 160, height = 90, list = media } = {}) {
  const maker = new FrameMaker(project, list, width, height);
  try {
    const pixels = await maker.pixels(time);
    const { gl } = maker.renderer;
    expect(!gl.isContextLost(), 'A placa de vídeo parou de responder.');
    const code = gl.getError();
    expect(!code, `A placa de vídeo informou o erro ${code}.`);
    return pixels;
  } finally { maker.close(); }
}
const difference = (a, b) => { let sum = 0; for (let index = 0; index < a.length; index += 1) sum += Math.abs(a[index] - b[index]); return sum / a.length; };
const likeness = (a, b) => { let sum = 0; for (let index = 0; index < a.length; index += 1) sum += (a[index] - b[index]) ** 2; return sum ? 10 * Math.log10(255 * 255 / (sum / a.length)) : 99; };
const blank = pixels => { for (let index = 4; index < pixels.length; index += 4) if (Math.abs(pixels[index] - pixels[0]) + Math.abs(pixels[index + 1] - pixels[1]) + Math.abs(pixels[index + 2] - pixels[2]) > 12) return false; return true; };

/** Opens a sound or video the way the interface plays it. Returns what is wrong, or ''. */
const playable = (tag, path, seconds) => new Promise(resolve => {
  const player = document.createElement(tag); player.preload = 'metadata'; player.muted = true;
  const done = text => { clearTimeout(timer); player.onloadedmetadata = null; player.onerror = null; player.removeAttribute('src'); player.load(); resolve(text); };
  const timer = setTimeout(() => done('não abriu em 15 s'), 15000);
  player.onloadedmetadata = () => done(Math.abs(player.duration - seconds) > Math.max(1.2, seconds * 0.05) ? `dura ${player.duration.toFixed(1)} s, esperado ${seconds} s` : '');
  player.onerror = () => done('não abriu');
  player.src = fileUrl(path);
});
/** Plays a film for real: it must move and show a picture. Knowing the length is not enough, since a player can read the header and refuse the rest. */
/** How long a sound lasts, or 0 when it does not open. */
const soundLength = url => new Promise(resolve => { const sound = new Audio(); const timer = setTimeout(() => resolve(0), 8000); const done = value => { clearTimeout(timer); resolve(value); }; sound.preload = 'metadata'; sound.onloadedmetadata = () => done(sound.duration); sound.onerror = () => done(0); sound.src = url; });
export const plays = (url, seconds) => new Promise(resolve => {
  const player = document.createElement('video'); player.muted = true; player.playsInline = true; player.preload = 'auto';
  Object.assign(player.style, { position: 'fixed', left: '0', bottom: '0', width: '160px', height: '90px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' });
  document.body.append(player);
  const done = text => { clearTimeout(timer); player.onerror = null; player.ontimeupdate = null; player.remove(); player.removeAttribute('src'); player.load(); resolve(text); };
  const timer = setTimeout(() => done(`parou em ${player.currentTime.toFixed(1)} s sem tocar (estado ${player.readyState})`), 15000);
  player.onerror = () => done(`erro ${player.error?.code}: ${player.error?.message || 'sem explicação'}`);
  player.onloadedmetadata = () => { if (Math.abs(player.duration - seconds) > Math.max(1.2, seconds * 0.05)) { done(`dura ${player.duration.toFixed(1)} s, esperado ${seconds} s`); return; } player.currentTime = seconds / 2; player.play().catch(error => done(`não tocou: ${error.message}`)); };
  player.ontimeupdate = () => {
    if (player.currentTime < seconds / 2 + 0.25 || player.readyState < 2) return;
    const canvas = new OffscreenCanvas(160, 90); const context = canvas.getContext('2d'); context.drawImage(player, 0, 0, 160, 90);
    let pixels; try { pixels = context.getImageData(0, 0, 160, 90).data; } catch { done(''); return; }
    done(player.videoWidth > 0 && !blank(pixels) ? '' : 'toca sem imagem');
  };
  player.src = url;
});
async function openAll(tag, files) {
  const wrong = []; const list = [...files];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let file = list.shift(); file; file = list.shift()) { const problem = await playable(tag, ...file); if (problem) wrong.push(`${file[0]}: ${problem}`); } }));
  expect(!wrong.length, wrong.slice(0, 12).join('\n')); return `${files.length} arquivos.`;
}
/** An imported transition and effect, small enough to know the answer. */
const OWN_TRANSITION = { kind: 'transition', name: 'Teste', code: 'uniform float corte; // = 0.5\nvec4 transition(vec2 uv){ return uv.x < progress + corte - 0.5 ? getToColor(uv) : getFromColor(uv); }' };
const OWN_EFFECT = { kind: 'effect', name: 'Teste', code: 'void mainImage(out vec4 cor, in vec2 ponto){ cor = vec4(1.0) - texture(iChannel0, ponto / iResolution.xy); }' };

/** Lists in which every pair of values of two different features appears together at least once. */
export function pairs(factors, random) {
  const names = Object.keys(factors);
  const missing = new Set();
  names.forEach((a, first) => names.slice(first + 1).forEach(b => factors[a].forEach((_, i) => factors[b].forEach((__, j) => missing.add(`${a}|${i}|${b}|${j}`)))));
  const total = missing.size;
  const rows = [];
  while (missing.size) {
    const [a, i, b, j] = random.pick([...missing].slice(0, 40)).split('|');
    const row = { [a]: Number(i), [b]: Number(j) };
    for (const name of names) {
      if (row[name] !== undefined) continue;
      let best = 0; let gain = -1;
      const shift = random.int(0, factors[name].length - 1);
      factors[name].forEach((_, position) => {
        const index = (position + shift) % factors[name].length;
        let count = 0;
        for (const [other, value] of Object.entries(row)) { const [x, y] = names.indexOf(name) < names.indexOf(other) ? [[name, index], [other, value]] : [[other, value], [name, index]]; if (missing.has(`${x[0]}|${x[1]}|${y[0]}|${y[1]}`)) count += 1; }
        if (count > gain) { gain = count; best = index; }
      });
      row[name] = best;
    }
    names.forEach((x, first) => names.slice(first + 1).forEach(y => missing.delete(`${x}|${row[x]}|${y}|${row[y]}`)));
    rows.push(row);
  }
  return { rows, total };
}

// --- Checks, by group --------------------------------------------------------------------

/** Yields [name, function]. `context`: { full, seed, saved (state of the editor before the diagnostic) }. */
const checks = {
  async* install() {
    yield ['Programa, armazenamento e ferramentas', async () => {
      const report = await buildDiagnosticReport({ invoke: command });
      const bad = report.checks.filter(check => ['falha', 'não encontrado', 'ausente', 'não verificadas', 'bloqueadas'].includes(check.value) && (desktop || !check.label.startsWith('Recurso')));
      expect(!bad.length, bad.map(check => `${check.label}: ${check.value}. ${check.detail}`).join('\n'));
      return `${report.checks.length} itens conferidos.`;
    }];
    yield ['Placa de vídeo', async () => {
      const gl = new OffscreenCanvas(8, 8).getContext('webgl2');
      expect(gl, 'O WebGL2 não está disponível. O monitor e a exportação dependem dele.');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'não informada';
      const size = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      expect(size >= 4096, `A placa aceita imagens de no máximo ${size} pontos; 4K precisa de 4096.`);
      return `${name}, até ${size} pontos${/swiftshader|basic render/i.test(name) ? '. Desenho pelo processador: a prévia fica lenta' : ''}.`;
    }];
    yield ['Formatos que o monitor toca', async () => {
      const video = document.createElement('video');
      const kinds = [['H.264', 'video/mp4; codecs="avc1.640028"'], ['H.265', 'video/mp4; codecs="hvc1.1.6.L120.90"'], ['AV1', 'video/mp4; codecs="av01.0.05M.08"'], ['VP9', 'video/webm; codecs="vp9"'], ['AAC', 'audio/mp4; codecs="mp4a.40.2"']].map(([name, type]) => [name, video.canPlayType(type)]);
      const line = kinds.map(([name, answer]) => `${name}: ${answer ? 'sim' : 'não (usa proxy)'}`).join(', ');
      expect(!desktop || kinds[0][1], `O WebView não toca H.264, nem as prévias leves. ${line}`);
      return line;
    }];
    yield ['Músicas e efeitos do programa', async () => { const { folder } = await engine('sounds'); return openAll('audio', [...MUSIC.map(([id, , , , length]) => [join(folder, 'sons', 'musicas', `${id}.ogg`), length]), ...SOUNDS.map(([id, , , , length]) => [join(folder, 'sons', 'efeitos', `${id}.ogg`), length])]); }];
    yield ['Figurinhas animadas', async () => {
      const { folder } = await engine('sounds'); const wrong = [];
      for (const [id] of GIFS) { const { duration: length } = await animationOf(stickerFile(folder, id)); if (!(length > 0.3)) wrong.push(`${id}: ${length ? `${length} s` : 'não abriu'}`); }
      expect(!wrong.length, wrong.join('\n')); return `${GIFS.length} figurinhas, todas com movimento.`;
    }];
    yield ['Modelos de vídeo', async () => {
      const { folder } = await engine('sounds'); const wrong = [];
      for (const template of TEMPLATES) { const problem = await plays(fileUrl(join(folder, 'modelos', `${template.id}.mp4`)), lengthOf(template)); if (problem) wrong.push(`${template.id}: ${problem}`); }
      expect(!wrong.length, wrong.join('\n')); return `${TEMPLATES.length} prévias tocaram, com a imagem conferida.`;
    }];
    yield ['Componentes', async () => { const list = await engine('components'); expect(list.length === 4, `Vieram ${list.length} componentes.`); return list.map(entry => `${entry.id}: ${entry.installed ? 'instalado' : 'não instalado'}`).join(', '); }];
    yield ['Aulas em vídeo', async () => {
      const files = await engine('lessons'); const here = LESSONS.filter(lesson => files[`${lesson.id}.mp4`]);
      if (!here.length) throw new Skip('As aulas não foram instaladas. Dá para instalar na Ajuda.');
      expect(here.length === LESSONS.length, `Só ${here.length} de ${LESSONS.length} aulas estão no computador.`);
      const wrong = [];
      for (const lesson of here) { const problem = await plays(fileUrl(files[`${lesson.id}.mp4`]), lesson.length); if (problem) wrong.push(`${lesson.id}: ${problem}`); }
      for (const lesson of here) for (const language of ['en', 'es']) { const path = files[`${lesson.id}.${language}.ogg`]; const length = path ? await soundLength(fileUrl(path)) : 0; if (Math.abs(length - lesson.length) > 1.2) wrong.push(`${lesson.id}, narração em ${language}: ${length.toFixed(1)} s, devia ter ${lesson.length} s.`); }
      expect(!wrong.length, wrong.join('\n')); return `${here.length} aulas tocaram, com a imagem conferida e a narração em três idiomas.`;
    }];
    yield ['Aula pelo segundo caminho', async () => {
      const files = await engine('lessons'); const lesson = LESSONS.find(entry => files[`${entry.id}.mp4`]); if (!lesson) throw new Skip('As aulas não foram instaladas.');
      const url = URL.createObjectURL(new Blob([await engine('lesson_bytes', { name: `${lesson.id}.mp4` })], { type: 'video/mp4' }));
      try { const problem = await plays(url, lesson.length); expect(!problem, problem); } finally { URL.revokeObjectURL(url); }
    }];
    yield ['Placas do computador', async () => { const known = await engine('graphics'); return known.cards.length ? `${known.cards.map(card => `${card.name}${card.dedicated ? ' (dedicada)' : ''}`).join(', ')}; escolha: ${known.choice}.` : 'O Windows não listou nenhuma placa.'; }];
    yield ['Conversão pela placa de vídeo', async () => { const list = await engine('encoders'); return list.map(entry => `${entry.codec} ${entry.device}: ${entry.works ? 'funciona' : `${entry.problem} (${entry.detail})`}`).join('; '); }];
  },

  async* project({ saved }) {
    if (!saved?.project?.clips.length) { yield ['Projeto aberto', async () => { throw new Skip('Nenhum projeto com clipes estava aberto.'); }]; return; }
    const { project, media: files } = saved;
    const end = P.projectEnd(project);
    yield ['Estrutura do projeto', async () => { const found = problemsOf(project, files, { times: Array.from({ length: 60 }, (_, index) => end * index / 60) }); expect(!found.length, found.join('\n')); return `${project.clips.length} clipes, ${project.tracks.length} faixas, ${end.toFixed(1)} s.`; }];
    yield ['Salvar e abrir', async () => { const again = P.migrateProject(JSON.parse(JSON.stringify({ name: project.name, timeline: project }))); const [a, b] = [project, again].map(value => JSON.stringify(value.clips)); expect(a === b, 'Os clipes mudam ao salvar e abrir.'); }];
    for (const [number, file] of files.filter(entry => P.usedMedia(project).has(entry.id)).entries()) yield [`Arquivo ${number + 1} (${file.type})`, async () => {
      expect(!file.missing, 'O arquivo não está mais no lugar.');
      const info = await engine('probe', { path: file.path });
      if (file.type !== 'image') near(info.duration, file.duration, 0.2, 'Duração');
      if (file.type !== 'audio') expect(info.width === file.width && info.height === file.height, `Tamanho mudou de ${file.width}×${file.height} para ${info.width}×${info.height}.`);
      return [info.codec, info.width && `${info.width}×${info.height}`, info.fps && `${info.fps} qps`, `${(info.duration || 0).toFixed(1)} s`].filter(Boolean).join(', ');
    }];
    const { width, height } = P.frameSize(project.canvas, 240);
    for (let index = 0; index < 12; index += 1) { const time = end * (index + 0.5) / 12; yield [`Quadro em ${time.toFixed(2)} s`, async () => { await draw(project, time, { width, height, list: files }); }]; }
    yield ['Plano de som', async () => `${audioPlan(project, files).length} trechos de som.`];
  },

  async* engine() {
    yield ['Criar os arquivos de teste', async () => { media = null; const list = await material(); return list.map(entry => entry.name).join(', '); }];
    yield ['Ler informações', async () => { const video = item('video'); expect(video.width === 640 && video.height === 360 && video.hasAudio, `Veio ${JSON.stringify(video)}`); near(video.duration, 3, 0.1, 'Duração'); near(video.fps, 30, 0.1, 'Quadros por segundo'); expect(item('vidro').alpha, 'A transparência da imagem não foi percebida.'); expect(!item('vertical').hasAudio, 'Disse que há som em um vídeo mudo.'); }];
    yield ['Ondas sonoras', async () => { const levels = await levelsOf(item('video').path); near(levels.length / 100, 3, 0.2, 'Duração lida'); expect(levels.some(value => value > 100), 'O som veio mudo.'); }];
    for (const [name, alpha] of [['Quadros em sequência', false], ['Quadros com transparência', true]]) yield [name, async () => {
      const source = item(alpha ? 'vidro' : 'video');
      const id = await engine('decoder_open', { path: source.path, width: 160, height: 90, start: alpha ? 0 : 1, fps: 30, alpha });
      try { const sizes = []; for (const index of alpha ? [0] : [0, 1, 5, 30]) sizes.push(new Uint8Array(await engine('decoder_frame', { id, index })).length); const wanted = 160 * 90 * (alpha ? 4 : 1.5); expect(sizes.every(size => size === wanted), `Esperado ${wanted} bytes por quadro, veio ${sizes.join(', ')}.`); } finally { await engine('decoder_close', { id }); }
    }];
    yield ['Arquivo que não existe', async () => { let answer = ''; try { await engine('probe', { path: `${samples.folder}/nao-existe.mp4` }); } catch (error) { answer = errorText(error); } expect(answer.length > 5, 'O motor não avisou que o arquivo não existe.'); return answer; }];
    const video = () => ({ ...P.clipFromMedia(item('video')), in: 0.5, out: 2 });
    const steps = [['Reverso', { reverse: true }], ['Estabilizar', { stabilize: 45 }], ['Câmera lenta suave', { smooth: 60 }], ['Reduzir ruído', { denoise: true }], ['Reduzir ruído da imagem', { clean: 50 }], ['Igualar volume', { normalize: true }], ...VOICES.slice(1).map(([id, name]) => [`Voz ${name}`, { voice: id }]), ['Todos os tratamentos juntos', { reverse: true, stabilize: 20, smooth: 60, denoise: true, normalize: true, voice: 'eco' }]];
    for (const [name, change] of steps) yield [`Tratamento: ${name}`, async () => {
      const { media: made, change: apply } = await treat(video(), media, { ...NO_STEPS, ...change });
      near(made.duration, 1.5, 0.25, 'Duração'); expect(made.hasAudio, 'O som sumiu.');
      const clip = apply(video()); const found = problemsOf({ ...P.createProject(), clips: [{ ...clip, track: P.createProject().tracks[0].id }] }, []).filter(text => !/faixa|principa/.test(text)); expect(!found.length, found.join('\n'));
    }];
    yield ['Tratar só o som', async () => { const { media: made } = await treat({ ...P.clipFromMedia(item('som')), out: 2 }, media, { ...NO_STEPS, denoise: true, reverse: true }); near(made.duration, 2, 0.2, 'Duração'); }];
    yield ['Proxy', async () => { const made = await engine('proxy', { path: item('video').path, start: 0, duration: 3, job: 'diagnostico' }); near(made.duration, 3, 0.15, 'Duração'); }];
    yield ['Gravador de tela', async () => { const state = await engine('components'); const wanted = state.find?.(part => part.id === 'gravador'); if (wanted && !wanted.installed) throw new Skip('O gravador está desligado neste computador.'); const found = await engine('recorder_sources'); expect(found.screens?.length > 0, `Nenhuma tela foi encontrada: ${JSON.stringify(found).slice(0, 300)}`); return `${found.screens.length} tela(s), ${found.windows?.length || 0} janela(s).`; }];
    yield ['Conexão para o Claude', async () => {
      const { default: list } = await import('../core/claudeTools.json'); const { server, tools: count } = await engine('claude_check');
      expect(server?.name === 'edit-master', `Quem respondeu foi ${JSON.stringify(server)}.`); expect(count === list.length, `${count} comandos anunciados; o programa tem ${list.length}.`);
      const { path } = await engine('claude_extension', { language: 0 }); expect(/\.mcpb$/.test(path), `Extensão criada em ${path}.`); return `${count} comandos.`;
    }];
    yield ['Fontes do computador', async () => { const list = await engine('fonts'); expect(list.length > 3, `Só ${list.length} fontes encontradas.`); return `${list.length} famílias.`; }];
    yield ['Guardar e apagar cópias', async () => {
      const text = `{"acento":"ação ${Date.now()}"}`;
      await engine('store_write', { bucket: 'diagnostico', name: 'teste', text, keep: 2 });
      expect(await engine('store_read', { bucket: 'diagnostico', name: 'teste' }) === text, 'A cópia lida é diferente da gravada.');
      expect((await engine('store_list', { bucket: 'diagnostico' })).length === 1, 'A cópia não aparece na lista.');
      await engine('store_delete', { bucket: 'diagnostico', name: 'teste' });
      expect(await engine('store_read', { bucket: 'diagnostico', name: 'teste' }) === null, 'A cópia não foi apagada.');
    }];
  },

  async* drawing({ full }) {
    await material();
    const base = projectOf([clipOf('foto')]);
    const plain = await draw(base, 1);
    const single = (name, fields, { changes = true, time = 1, clip = 'foto' } = {}) => [name, async () => {
      const pixels = await draw(projectOf([clipOf(clip, fields)]), time);
      if (changes) expect(difference(pixels, plain) > 0.15, `O recurso não mudou nada na imagem (diferença ${difference(pixels, plain).toFixed(3)}).`);
    }];
    for (const [id, name] of FILTERS) yield single(`Filtro ${name}`, { filter: { id, amount: 100 } });
    for (const [id, name] of EFFECTS) yield single(`Efeito ${name}`, { fx: [{ id, amount: 80 }] }, { time: 1.13 });
    for (const [id, name] of ANIMATIONS) { yield single(`Entrada ${name}`, { animIn: { id, d: 1 } }, { time: 0.3 }); yield single(`Saída ${name}`, { animOut: { id, d: 1 } }, { time: 2.7 }); }
    for (const [id, name] of LOOPS.slice(1)) yield [`Movimento ${name}`, async () => { const project = projectOf([clipOf('foto', { loop: id })]); const frames = [await draw(project, 0.37), await draw(project, 0.81), await draw(project, 1.55)]; expect(difference(frames[0], frames[1]) + difference(frames[1], frames[2]) > 0.1, 'O clipe ficou parado.'); }];
    for (const [id, name] of MASKS) yield single(`Máscara ${name}`, { mask: { type: id, x: 0, y: 0, w: 50, h: 50, rotation: 20, feather: 10, invert: false } });
    for (const [id, name] of Object.entries({ brightness: 'Brilho', contrast: 'Contraste', saturation: 'Saturação', temperature: 'Temperatura', tint: 'Tonalidade', highlights: 'Realces', shadows: 'Sombras', hue: 'Matiz', fade: 'Desbotar', sharpen: 'Nitidez', blur: 'Desfoque', vignette: 'Vinheta', grain: 'Granulado', cropL: 'Recorte', x: 'Posição', scale: 'Tamanho', rotation: 'Giro', pitch: 'Inclinar', yaw: 'Virar' })) yield single(`Ajuste ${name}`, { p: { [id]: 45 } });
    yield single('Opacidade', { p: { opacity: 40 } });
    yield ['Quadros-chave em texto, máscara e efeito', async () => {
      const move = (from, to) => [{ t: 0, v: from, e: 'linear' }, { t: 3, v: to, e: 'linear' }];
      for (const [name, clip] of [['texto', { ...P.textClip('Olá, mundo!'), out: 3, kf: { 'text.size': move(4, 30) } }], ['máscara', clipOf('foto', { mask: { type: 'circle', x: 0, y: 0, w: 50, h: 50, rotation: 0, feather: 0, invert: false }, kf: { 'mask.x': move(-60, 60) } })], ['efeito', clipOf('foto', { fx: [{ id: 'pixel', amount: 0 }], kf: { 'fx.pixel': move(0, 100) } })], ['giro 3D', clipOf('foto', { kf: { yaw: move(0, 80) } })]]) {
        const project = projectOf([clip]);
        expect(difference(await draw(project, 0.2), await draw(project, 2.8)) > 0.5, `O quadro-chave de ${name} não mexeu na imagem.`);
      }
    }];
    yield ['Giro 3D: de frente é igual, uma volta completa também', async () => {
      const turned = await draw(projectOf([clipOf('foto', { p: { yaw: 360 } })]), 1);
      expect(likeness(turned, plain) > 30, `Uma volta completa devia dar a mesma imagem (${likeness(turned, plain).toFixed(1)} dB).`);
    }];
    yield single('Curvas', { curves: { all: [[0, 0], [0.3, 0.1], [1, 1]] } }); yield single('HSL', { hsl: { 0: [40, 50, 0], 3: [0, -80, 0] } }); yield single('Rodas de cor', { wheels: { lift: [0.4, 0, 0], gamma: [0, 0.3, 0], gain: [0, 0, 0.3] } });
    yield single('Fundo verde', { chroma: { on: true, color: '#00ff00', similarity: 40, smooth: 10, spill: 60 } }); yield single('Espelhar', { flipH: true });
    yield ['LUT', async () => { const size = 2; const lines = []; for (let b = 0; b < 2; b += 1) for (let g = 0; g < 2; g += 1) for (let r = 0; r < 2; r += 1) lines.push(`${1 - r} ${1 - g} ${1 - b}`); const lut = parseCube(`TITLE "Negativo"\nLUT_3D_SIZE ${size}\n${lines.join('\n')}`); const project = { ...projectOf([clipOf('foto', { lut: { id: 'n', amount: 100 } })]), luts: { n: lut } }; expect(difference(await draw(project, 1), plain) > 10, 'A LUT não mudou a imagem.'); }];
    const over = (name, fields) => [name, async () => { const project = projectOf([clipOf('foto'), { ...clipOf('vertical', fields), layer: true }]); await draw(project, 1); }];
    for (const [id, name] of BLENDS) yield over(`Mesclagem ${name}`, { blend: id, p: { opacity: 80 } });
    for (const [id, name] of TRANSITIONS) yield [`Transição ${name}`, async () => {
      const project = projectOf([clipOf('foto', { start: 0, out: 2 }), clipOf('vidro', { start: 2, out: 2, transition: { id, d: 1 } })]);
      const shots = []; for (const time of [1.2, 2, 2.4]) shots.push(await draw(project, time));
      expect(difference(shots[0], shots[1]) > 0.1 || difference(shots[1], shots[2]) > 0.1, 'A imagem não muda durante a transição.');
    }];
    yield ['Transição e efeito importados', async () => {
      const [change, look] = [registerOwn(OWN_TRANSITION, { visiting: true }), registerOwn(OWN_EFFECT, { visiting: true })];
      try {
        tryShader(change); tryShader(look);
        const project = projectOf([clipOf('foto', { start: 0, out: 2 }), clipOf('vidro', { start: 2, out: 2, transition: { id: change.id, d: 1 } })]);
        const shots = []; for (const time of [1.6, 2, 2.4]) shots.push(await draw(project, time));
        expect(difference(shots[0], shots[2]) > 1, 'A transição importada não mudou a imagem.');
        expect(difference(await draw(projectOf([clipOf('foto', { fx: [{ id: look.id, amount: 100 }] })]), 1), plain) > 5, 'O efeito importado não mudou a imagem.');
      } finally { forgetOwn(change.id); forgetOwn(look.id); }
    }];
    yield ['Arquivo importado com defeito é recusado', async () => {
      const broken = clean({ ...OWN_EFFECT, code: 'void mainImage(out vec4 cor, in vec2 ponto){ cor = nada; }' }); let refused = '';
      try { tryShader(broken); } catch (error) { refused = errorText(error); }
      expect(/tem um erro/.test(refused), `Um código com erro devia ser recusado. Veio: ${refused || 'aceito'}`);
      const hostile = clean({ kind: 'text', name: 'x', text: { size: 1e9, color: 'url(https://exemplo)', script: 'alert(1)' } });
      expect(hostile.text.size === 40 && !hostile.text.color && !hostile.text.script, 'Valores perigosos passaram pela limpeza.');
    }];
    yield ['Foto no meio de uma transição entre vídeos inteiros', async () => {
      const project = projectOf([clipOf('video', { start: 0 }), clipOf('cenas', { start: item('video').duration, transition: { id: 'fade', d: 1 } })]);
      const end = item('video').duration; for (const time of [end - 0.4, end + 0.1, end + 0.4]) await draw(project, time);
    }];
    const text = (name, style, fields = {}) => [name, async () => { const project = projectOf([{ ...P.textClip('Olá, mundo! Ação 123', style), out: 3, ...fields }]); expect(!blank(await draw(project, 1, { width: 320, height: 180 })), 'O texto não apareceu.'); }];
    for (const style of TEXT_STYLES) yield text(`Modelo de texto ${style[1]}`, style);
    for (const style of CAPTION_STYLES) yield text(`Estilo de legenda ${style[1]}`, style, { caption: true });
    for (const [id, name] of TEXT_ANIMATIONS) yield text(`Texto ${name}`, TEXT_STYLES[0], { animIn: { id, d: 1.5 } });
    for (const [kind, name] of SHAPES) yield [`Forma ${name}`, async () => { const project = projectOf([P.newClip('shape', { shape: { kind, color: '#ffd60a', stroke: { color: '#111111', width: 4 }, w: 50, h: 40 }, out: 3 })]); expect(!blank(await draw(project, 1)), 'A forma não apareceu.'); }];
    for (const [id, name, src, seconds] of ANIMATIONS_IN_CODE) yield [`Animação ${name}`, async () => {
      const { code, warnings } = await (await import('../ui/codeLab.js')).tryCode(src, { seconds }); const project = projectOf([P.newClip('code', { code, out: seconds })]);
      const [first, , again] = [await draw(project, seconds / 2), await draw(project, seconds * 0.2), await draw(project, seconds / 2)];
      expect(!blank(first), `${id} não apareceu.`); expect(first.every((value, index) => value === again[index]), 'O mesmo momento saiu diferente.'); expect(!warnings.some(item => item !== 'heavy'), warnings.join(', ')); return warnings.includes('heavy') ? 'Pesada para tocar neste computador.' : '';
    }];
    yield ['Figurinha', async () => { expect(!blank(await draw(projectOf([P.newClip('sticker', { symbol: '🔥', out: 3 })]), 1)), 'O emoji não apareceu.'); }];
    yield ['Camada de ajuste', async () => { const project = projectOf([clipOf('foto'), { ...P.newClip('adjust', { out: 3, filter: { id: FILTERS[5][0], amount: 100 } }), layer: true }]); expect(difference(await draw(project, 1), plain) > 0.5, 'A camada de ajuste não mudou o que está embaixo.'); }];
    yield ['Clipe composto', async () => { const project = projectOf([clipOf('foto'), { ...clipOf('vidro'), layer: true }]); const joined = P.makeCompound(project, project.clips.map(clip => clip.id), 'Composto').project; const same = likeness(await draw(project, 1), await draw(joined, 1)); expect(same > 32, `O clipe composto não fica igual às partes (${same.toFixed(1)} dB).`); }];
    yield ['Fundo desfocado', async () => { const wide = canvas => projectOf([clipOf('vertical')], canvas); expect(difference(await draw(wide({}), 1), await draw(wide({ blurBackground: true }), 1)) > 1, 'As sobras continuam vazias.'); }];
    for (const [ratio, name] of FORMATS) yield [`Formato ${name}`, async () => { for (const height of full ? [240, 480, 720, 1080, 1440, 2160] : [240, 1080]) { const project = projectOf([clipOf('foto')], { ratio, height }); const frame = P.frameSize(project.canvas); expect(frame.width % 4 === 0 && frame.height % 4 === 0, `Tamanho ${frame.width}×${frame.height} não serve para exportar.`); await draw(project, 1, frame); } }];
    for (const [id, name, cells] of LAYOUTS) yield [`Tela dividida ${name}`, async () => { expect(cells.every(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= 1.001 && y + h <= 1.001), `O desenho ${id} passa da borda.`); }];
  },

  async* mixes({ full, seed }) {
    await material();
    const none = undefined;
    const thin = list => (full ? list : list.filter((_, index) => index % 3 === 0));
    const factors = {
      conteúdo: ['foto', 'vidro', 'video', 'texto', 'forma', 'figurinha', 'código', 'composto'], formato: ['16:9', '9:16', '1:1'],
      filtro: [none, ...thin(FILTERS).map(entry => ({ id: entry[0], amount: 90 }))], efeito: [none, ...thin(EFFECTS).map(entry => [{ id: entry[0], amount: 70 }])], transição: [none, ...thin(TRANSITIONS).map(entry => ({ id: entry[0], d: 0.8 }))],
      mesclagem: [none, ...thin(BLENDS).map(entry => entry[0])], máscara: [none, ...MASKS.map(entry => ({ type: entry[0], x: 5, y: -5, w: 70, h: 60, rotation: 15, feather: 20, invert: entry[0] === 'heart' }))],
      entrada: [none, ...ANIMATIONS.map(entry => ({ id: entry[0], d: 0.6 }))], saída: [none, ...thin(ANIMATIONS).map(entry => ({ id: entry[0], d: 0.6 }))], movimento: [none, ...LOOPS.slice(1).map(entry => entry[0])],
      velocidade: [none, ...SPEED_CURVES.map(entry => entry[2].map(([p, v]) => ({ p, v })))], ajuste: [{}, { blur: 60 }, { cropL: 30, cropT: 20 }, { scale: 180, rotation: 33 }, { scale: 5 }, { opacity: 0 }, { sharpen: 100, grain: 100, vignette: 100 }],
      cor: [{}, { curves: { r: [[0, 0.2], [1, 0.8]] } }, { hsl: { 5: [60, 40, -20] } }, { wheels: { lift: [0, 0, 0.3], gamma: [0, 0, 0], gain: [0.2, 0, 0] } }, { chroma: { on: true, color: '#00ff00', similarity: 50, smooth: 20, spill: 100 } }],
      espelho: [{}, { flipH: true }, { flipV: true }], camada: ['nenhuma', 'ajuste', 'por cima'], fundo: [false, true], chaves: [none, { x: [{ t: 0, v: -40, e: 'inout' }, { t: 1, v: 40, e: 'out' }], opacity: [{ t: 0.2, v: 10, e: 'linear' }, { t: 0.9, v: 100, e: 'hold' }] }],
    };
    const { rows, total } = pairs(factors, dice(seed));
    const names = Object.keys(factors);
    const tell = row => names.map(name => `${name}: ${JSON.stringify(factors[name][row[name]]) ?? 'nenhum'}`);
    const build = row => {
      const get = name => factors[name][row[name]];
      const kind = get('conteúdo');
      const start = kind === 'texto' ? { ...P.textClip('Texto'), out: 2 } : kind === 'forma' ? P.newClip('shape', { shape: { kind: 'star', color: '#ff7900', stroke: { color: '#ffffff', width: 6 }, w: 60, h: 60 }, out: 2 }) : kind === 'figurinha' ? P.newClip('sticker', { symbol: '🎬', out: 2 }) : kind === 'código' ? P.newClip('code', { code: cleanCode({ src: ANIMATIONS_IN_CODE[2][2], params: { ate: { value: 100 }, de: 0, antes: '', depois: '%', parte: 100, anel: true, cor: '#ff7a00', texto: '#ffffff', tamanho: { value: 300, min: 100, max: 500 } } }), out: 2 }) : clipOf(kind === 'composto' ? 'foto' : kind, { out: 2 });
      let clip = { ...start, filter: get('filtro'), fx: get('efeito'), blend: get('mesclagem'), mask: get('máscara'), animIn: get('entrada'), animOut: get('saída'), loop: get('movimento'), p: get('ajuste'), kf: get('chaves'), ...get('cor'), ...get('espelho') };
      if (kind === 'video') clip.curve = get('velocidade');
      if (kind === 'composto') { const inner = projectOf([clipOf('foto', { out: 2 }), { ...clipOf('vidro', { out: 2 }), layer: true }]); clip = { ...clip, ...{ type: 'compound', mediaId: undefined, inner: { tracks: inner.tracks, clips: inner.clips }, in: 0, out: 2, curve: get('velocidade') } }; }
      const onMain = P.PICTURE.has(clip.type);
      let project = projectOf([clipOf('foto', { start: 0, out: 1.5 })], { ratio: get('formato'), blurBackground: get('fundo') });
      project = P.addClips(project, [clip], { time: onMain ? 1.5 : 0.8 });
      if (onMain && get('transição')) project = P.tidy(null, P.updateClips(project, [clip.id], { transition: get('transição') }));
      if (get('camada') !== 'nenhuma') project = P.addClips(project, [get('camada') === 'ajuste' ? P.newClip('adjust', { out: 3, fx: [{ id: 'glow', amount: 40 }], filter: { id: FILTERS[2][0], amount: 60 } }) : { ...clipOf('vidro', { out: 3 }), blend: 'screen' }], { time: 0.4, trackId: 'new' });
      return project;
    };
    const size = 24; let covered = 0;
    for (let at = 0; at < rows.length; at += size) {
      const part = rows.slice(at, at + size); covered += part.length;
      yield [`Combinações ${at + 1} a ${at + part.length} de ${rows.length}`, async () => {
        for (const [index, row] of part.entries()) {
          const steps = [`combinação ${at + index + 1}, semente ${seed}`, ...tell(row)];
          try {
            const project = build(row);
            const found = problemsOf(project, media, { times: [0.9, 1.5, 1.9] });
            if (found.length) throw new Error(found.join('\n'));
            const frame = P.frameSize(project.canvas, 96);
            const time = index % 2 ? 1.45 : 1.75;
            const first = await draw(project, time, frame);
            // The same project must always give the same picture: the export depends on it.
            if (index % 6 === 0) { const again = await draw(project, time, frame); if (difference(first, again) > 0.02) throw new Error(`O mesmo quadro saiu diferente na segunda vez (${difference(first, again).toFixed(3)}).`); }
          } catch (error) { const failure = new Failure(errorText(error), steps); failure.stack = error.stack; throw failure; }
        }
        return covered >= rows.length ? `${total} pares de recursos cobertos em ${rows.length} montagens.` : `${part.length} montagens.`;
      }];
    }
  },

  async* timeline({ full, seed }) {
    const block = 50; const count = full ? 80 : 8;
    for (let part = 0; part < count; part += 1) yield [`Sessões ${part * block + 1} a ${(part + 1) * block} (40 ações cada)`, async () => {
      for (let index = 0; index < block; index += 1) {
        const result = session(seed + part * block + index);
        if (result) { const failure = new Failure(result.problems.join('\n'), [`semente ${result.seed}`, ...result.log]); if (result.stack) failure.stack = result.stack; throw failure; }
        if (index % 5 === 4) await new Promise(resolve => setTimeout(resolve, 0));
      }
      return `${block * 42} ações, ${Object.keys(ACTIONS).length} tipos.`;
    }];
  },

  async* export({ full }) {
    await material();
    const montage = (canvas = {}) => projectOf([clipOf('video', { start: 0, out: 1 }), clipOf('foto', { start: 1, out: 1, transition: { id: TRANSITIONS[3][0], d: 0.4 } }), { ...P.textClip('Teste', TEXT_STYLES[1]), start: 0.2, out: 1.4 }, { ...clipOf('som', { out: 1.8, fadeIn: 0.3 }) }], canvas);
    const file = name => `${samples.folder}/${name}`;
    const verify = async (path, { length, width, height, fps, sound }) => {
      const info = await engine('probe', { path });
      near(info.duration, length, 0.18, 'Duração do arquivo');
      if (width) expect(info.width === width && info.height === height, `Tamanho esperado ${width}×${height}, veio ${info.width}×${info.height}.`);
      if (fps) near(info.fps, fps, 0.6, 'Quadros por segundo');
      if (sound !== undefined) expect(Boolean(info.hasAudio) === sound, sound ? 'O arquivo saiu sem som.' : 'O arquivo tem som e não deveria.');
      return `${info.codec || ''} ${info.width || ''}×${info.height || ''}, ${info.duration.toFixed(2)} s`;
    };
    const cards = await engine('encoders').catch(() => []);
    const devices = codec => ['cpu', ...cards.filter(entry => entry.codec === codec && entry.works).map(entry => entry.device)];
    for (const format of ['mp4', 'mov']) for (const codec of ['h264', 'h265']) for (const device of devices(codec)) yield [`${format.toUpperCase()} ${codec} (${device})`, async () => {
      const project = montage(); const path = file(`saida-${codec}-${device}.${format}`);
      await exportVideo(project, media, { path, format, codec, device, quality: 22, shorter: 240, fps: 30 });
      return verify(path, { length: 2, ...P.frameSize(project.canvas, 240), fps: 30, sound: true });
    }];
    yield ['MOV ProRes', async () => { const project = montage(); const path = file('saida-prores.mov'); await exportVideo(project, media, { path, format: 'mov', codec: 'prores', shorter: 240, fps: 30 }); return verify(path, { length: 2, ...P.frameSize(project.canvas, 240), fps: 30, sound: true }); }];
    yield ['Taxa de bits', async () => {
      const project = projectOf([clipOf('video')]); const sizes = [];
      for (const rate of [1, 6]) { const path = file(`taxa-${rate}.mp4`); const result = await exportVideo(project, media, { path, format: 'mp4', codec: 'h264', device: 'cpu', rate, shorter: 360, fps: 30 }); await verify(path, { length: 3, sound: true }); sizes.push(result.bytes * 8 / 3 / 1e6); }
      expect(sizes[1] > sizes[0] * 1.8, `As duas taxas deram arquivos parecidos: ${sizes.map(value => value.toFixed(2)).join(' e ')} Mbps.`); expect(sizes[0] < 2.2, `Pedidos 1 Mbps, vieram ${sizes[0].toFixed(2)}.`);
      return `Pedidos 1 e 6 Mbps, vieram ${sizes.map(value => value.toFixed(2)).join(' e ')}.`;
    }];
    yield ['GIF', async () => { const project = montage(); const path = file('saida.gif'); await exportVideo(project, media, { path, format: 'gif', shorter: 240, fps: 10 }); return verify(path, { length: 2, ...P.frameSize(project.canvas, 240) }); }];
    for (const format of ['mp3', 'wav', 'flac', 'm4a', 'ogg']) yield [`Som ${format.toUpperCase()}`, async () => { const path = file(`saida.${format}`); await exportSound(montage(), media, { path }); return verify(path, { length: 2, sound: true }); }];
    yield ['Volume que muda o tempo todo', async () => {
      const kf = { volume: Array.from({ length: 31 }, (_, index) => ({ t: index * 0.2, v: index % 2 ? 100 : 0, e: 'linear' })) }; const path = file('volume.wav');
      const long = projectOf([0, 6, 12].map(start => clipOf('som', { start, out: 6, fadeOut: 0.5, kf }))); const points = audioPlan(long, media).reduce((sum, part) => sum + part.volume.length, 0);
      await exportSound(long, media, { path }); await verify(path, { length: 18, sound: true }); return `${points} pontos de volume.`;
    }];
    yield ['Foto do quadro', async () => { const project = montage(); const path = file('saida.png'); await exportStill(project, media, path, 0.5, 360, {}); const info = await engine('probe', { path }); const frame = P.frameSize(project.canvas, 360); expect(info.width === frame.width && info.height === frame.height, `Tamanho ${info.width}×${info.height}.`); }];
    yield ['Exportar só um trecho', async () => { const path = file('trecho.mp4'); await exportVideo(montage(), media, { path, format: 'mp4', shorter: 240, fps: 30, from: 0.5, to: 1.5 }); return verify(path, { length: 1, sound: true }); }];
    yield ['Exportar sem som', async () => { const path = file('mudo.mp4'); await exportVideo(projectOf([clipOf('foto', { out: 1 })]), media, { path, format: 'mp4', shorter: 240, fps: 24 }); return verify(path, { length: 1, fps: 24, sound: false }); }];
    for (const [ratio] of full ? FORMATS : FORMATS.slice(1, 3)) for (const fps of full ? [24, 25, 30, 50, 60] : [60]) yield [`${ratio} a ${fps} quadros`, async () => { const project = montage({ ratio, fps }); const path = file('formato.mp4'); await exportVideo(project, media, { path, format: 'mp4', shorter: 240, fps, to: 1 }); return verify(path, { length: 1, ...P.frameSize(project.canvas, 240), fps }); }];
    yield ['O arquivo é igual ao monitor', async () => {
      const project = montage(); const path = file('igual.mp4'); const frame = P.frameSize(project.canvas, 360);
      await exportVideo(project, media, { path, format: 'mp4', quality: 14, shorter: 360, fps: 30 });
      const made = { id: 'saida', name: 'saída', type: 'video', path, ...await engine('probe', { path }) };
      const result = []; const copy = projectOf([P.clipFromMedia(made)]);
      for (const time of [0.35, 0.9, 1.5]) result.push(likeness(await draw(project, time, frame), await draw(copy, time, { ...frame, list: [made] })));
      expect(result.every(value => value > 24), `Diferença grande entre monitor e arquivo: ${result.map(value => `${value.toFixed(1)} dB`).join(', ')}. O normal é acima de 24 dB.`);
      return result.map(value => `${value.toFixed(1)} dB`).join(', ');
    }];
    yield ['Cancelar no meio', async () => {
      const stop = new AbortController(); let answer = '';
      try { await exportVideo(montage(), media, { path: file('cancelado.mp4'), format: 'mp4', shorter: 240, fps: 30 }, ({ stage, share }) => { if (stage === 'video' && share > 0.1) stop.abort(); }, stop.signal); } catch (error) { answer = errorText(error); }
      expect(answer.includes('CANCELADO'), `O cancelamento respondeu “${answer}”.`);
      let left = true; try { await engine('probe', { path: file('cancelado.mp4') }); } catch { left = false; } expect(!left, 'Sobrou um arquivo pela metade.');
    }];
  },

  async* automation({ tools }) {
    await material();
    yield ['Achar silêncios', async () => { const found = findSilences(await levelsOf(item('video').path), 0, 3); expect(found.length === 1, `Esperado 1 silêncio, veio ${found.length}.`); near(found[0][0], 1.22, 0.15, 'Início'); near(found[0][1], 1.88, 0.15, 'Fim'); }];
    yield ['Achar batidas', async () => { const beats = findBeats(await levelsOf(item('som').path), 0, 6); const steps = beats.slice(1).map((beat, index) => beat - beats[index]).sort((a, b) => a - b); expect(beats.length >= 8, `Só ${beats.length} batidas.`); near(steps[Math.floor(steps.length / 2)], 0.5, 0.04, 'Intervalo'); return `${beats.length} batidas.`; }];
    yield ['Achar trocas de cena', async () => { const found = await engine('scenes', { path: item('cenas').path, start: 0, duration: 2 }); const times = found.map(entry => entry.time ?? entry); expect(times.some(time => Math.abs(time - 1) < 0.1), `A troca em 1 s não foi achada (${JSON.stringify(found)}).`); }];
    yield ['Legendas em SRT', async () => {
      const cues = [{ start: 0.2, end: 1, text: 'Olá, ação!' }, { start: 1.2, end: 2.4, text: 'Segunda linha\ncom quebra' }];
      const read = parseSrt(C.makeSrt(cues), 'x'); expect(read.length === 2 && Math.abs(read[1].end - 2.4) < 0.01, `Voltou ${JSON.stringify(read)}`);
      let project = projectOf([clipOf('video', { speed: 2 })]);
      project = C.replaceCaptions(project, C.placeCues(project, 'teste-video', read, CAPTION_STYLES[0][2])); const made = C.captionsOf(project);
      expect(made.length === 2, `${made.length} legendas na linha do tempo.`); near(made[1].start, 0.6, 0.02, 'Legenda em clipe acelerado'); near(endOf(made[1]) - made[1].start, durationOf(made[1]), 0.001, 'Duração');
    }];
    yield ['Legendas de narração com música', async () => {
      const found = { 'teste-som': ['Olá', 'pessoal,', 'tudo', 'bem?'].map((w, index) => ({ w, s: index * 0.4, e: index * 0.4 + 0.3 })), 'teste-video': [] };
      const both = projectOf([clipOf('som', { out: 3 }), clipOf('video')]);
      for (const order of [['teste-som', 'teste-video'], ['teste-video', 'teste-som']]) { const made = C.captionFiles(both, Object.fromEntries(order.map(id => [id, found[id]])), CAPTION_STYLES[0][2]); expect(made.count === 1 && C.captionsOf(made.project).length === 1, `${C.captionsOf(made.project).length} legendas na linha do tempo.`); }
    }];
    yield ['Seguir objeto', async () => { const { trackBox } = await import('../engine/vision.js'); const result = await trackBox(item('video'), { x: 0.3, y: 0.3, w: 0.2, h: 0.2 }, 0.5, 0, 1, null, null); expect(result.points.length > 0 && result.points.every(point => Number.isFinite(point.x) && point.x >= 0 && point.x <= 1), 'O rastreamento devolveu posições inválidas.'); return `${result.points.length} posições${result.lost ? ', perdeu o objeto' : ''}.`; }];
    yield ['Achar rostos', async () => { const { followFaces } = await import('../engine/vision.js'); const found = await followFaces(item('video'), 0, 1, null, null); expect(Array.isArray(found) && !found.length, `Achou ${found.length} rosto(s) em barras coloridas.`); return 'O detector abriu e não viu rosto onde não há.'; }];
    yield ['Camada que esconde e acompanha', async () => {
      for (const look of ['blur', 'pixel']) {
        const plain = projectOf([clipOf('foto')]); const clip = plain.clips[0]; const points = [0, 1, 2].map(time => ({ time, x: 0.25 + time * 0.25, y: 0.5, w: 0.2, h: 0.4 }));
        const covered = addCovers(plain, clip.id, coverClips(plain, clip, item('foto'), [{ points }], { look, amount: 100, shape: 'rect' }));
        const changed = async (time, from, to) => { const [a, b] = [await draw(plain, time), await draw(covered, time)]; let [sum, count] = [0, 0]; for (let y = 38; y < 52; y += 1) for (let x = Math.round(from * 160); x < to * 160; x += 1) for (let c = 0; c < 3; c += 1) { sum += Math.abs(a[(y * 160 + x) * 4 + c] - b[(y * 160 + x) * 4 + c]); count += 1; } return sum / count; };
        const [under, away, later] = [await changed(0.02, 0.17, 0.33), await changed(0.02, 0.6, 0.95), await changed(1.98, 0.67, 0.83)];
        expect(under > 0.2 && later > 0.2, `${look}: a área não mudou (${under.toFixed(2)} no começo, ${later.toFixed(2)} no fim).`); expect(away < 1, `${look}: mudou fora da área (${away.toFixed(2)}).`);
      }
    }];
    yield ['Cortes curtos', async () => {
      const words = []; let time = 0; for (let line = 0; line < 14; line += 1) { for (const w of (line === 6 ? 'Você sabia que o maior erro é esse?' : 'hoje a gente fala mais um pouco sobre isso aqui.').split(' ')) { words.push({ w, s: time, e: time + 0.3 }); time += 0.36; } time += 0.5; }
      const list = suggestCuts(words, { range: [10, 30] }); expect(list.length > 0 && list[0].title.startsWith('Você sabia'), `Primeira sugestão: ${list[0]?.title}`);
      const part = P.excerpt(projectOf([clipOf('video'), { ...P.textClip('oi'), start: 0.5, out: 2 }]), 1, 2); expect(!problemsOf(part, media).length, problemsOf(part, media).join('\n')); near(P.projectEnd(part), 1, 0.01, 'Duração do trecho');
    }];
    yield ['Minha marca', async () => {
      const brand = { ...EMPTY_BRAND, colors: ['#22b455', '#1f8fff'], font: 'Arial' }; const files = { logo: item('vidro'), opening: item('cenas'), closing: item('foto') }; const all = { logo: true, ends: true, texts: true };
      const once = dress({ ...projectOf([clipOf('video'), { ...P.textClip('oi'), start: 1, out: 1 }]), magnet: true }, brand, files, all); const twice = dress(once, brand, files, all);
      for (const project of [once, twice]) { const wrong = problemsOf(project, media); expect(!wrong.length, wrong.join('\n')); expect(project.clips.filter(clip => clip.brand).length === 3, `${project.clips.filter(clip => clip.brand).length} partes da marca, esperado 3.`); }
      const time = item('cenas').duration + 1; expect(difference(await draw(once, time), await draw({ ...once, clips: once.clips.filter(clip => clip.brand !== 'logo') }, time)) > 0.05, 'A logo não apareceu.');
    }];
    yield ['O mesmo vídeo em outros formatos', async () => {
      for (const ratio of ['9:16', '1:1', '4:5']) for (const fit of ['fill', 'blur']) { const project = shaped(projectOf([clipOf('foto')]), media, ratio, fit); const { width, height } = P.frameSize(project.canvas, 90); const pixels = await draw(project, 1, { width, height }); const corner = [0, 1, 2].reduce((sum, c) => sum + pixels[(2 * width + 2) * 4 + c], 0); expect(!blank(pixels) && corner > 6, `${ratio}, ${fit}: sobrou borda preta.`); }
    }];
    yield ['Zoom nos cliques e peças da gravação', async () => {
      const parts = lineUp([{ began: 1000, duration: 5 }, { began: 1200, duration: 5 }]); near(parts[0].in, 0.2, 1e-6, 'Começo da tela'); near(parts[1].in, 0, 1e-6, 'Começo da webcam');
      const kf = zoomKeys([[1.5, 0.9, 0.1]], { from: 0, to: 3, media: item('foto'), canvas: P.createProject().canvas }); expect(kf && difference(await draw(projectOf([clipOf('foto')]), 1.8), await draw(projectOf([clipOf('foto', { kf })]), 1.8)) > 0.3, 'O zoom não mudou a imagem.');
    }];
    yield ['Miniatura', async () => {
      const { RECIPES, SHAPES_OF_COVER, pack, paintCover } = await import('../ui/thumbnail.js'); const pixels = await draw(projectOf([clipOf('foto')]), 1, { width: 640, height: 360 }); const picture = new OffscreenCanvas(640, 360); picture.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), 640, 360), 0, 0);
      let biggest = 0;
      for (const [, , width, height] of SHAPES_OF_COVER) for (const [id, , look, words] of RECIPES) {
        const canvas = new OffscreenCanvas(width, height); const boxes = paintCover(canvas.getContext('2d'), { picture, cut: null, look: { rim: 0, ...look }, items: [{ id: 't', ...words, text: { ...words.text, content: 'Título de teste' } }] });
        expect(boxes[0].w > 20 && boxes[0].w < width * 1.3, `${id} em ${width}×${height}: título com ${Math.round(boxes[0].w)} px.`); const file = await pack(canvas, 'jpg'); biggest = Math.max(biggest, file.size); expect(file.size < 2e6, `${id}: ${file.size} bytes, acima do limite do YouTube.`);
      }
      return `Até ${Math.round(biggest / 1000)} KB.`;
    }];
    yield ['Recorte de pessoas', async () => { const { exactCutout } = await import('../engine/vision.js'); const cutout = await exactCutout(); const project = projectOf([clipOf('foto', { cutout: true })]); const maker = new FrameMaker(project, media, 160, 90, { cutout }); try { await maker.pixels(1); expect(!maker.renderer.gl.getError(), 'Erro da placa de vídeo no recorte.'); } finally { maker.close(); } }];
    yield ['Reenquadrar', async () => { const { followSubject } = await import('../engine/vision.js'); const result = await followSubject(item('video'), 0, 1, null, null); expect(result.points.length >= 4 && result.points.every(point => point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1), `Pontos: ${JSON.stringify(result.points.slice(0, 3))}`); }];
    yield ['Igualar a cor', async () => {
      const seen = projectOf([clipOf('foto')]); const other = projectOf([clipOf('foto', { p: { temperature: 60, brightness: 15 } })]);
      const [goal, now] = [colorOf(await draw(seen, 1)), colorOf(await draw(other, 1))]; const { wheels } = matchWheels(now, goal);
      const after = colorOf(await draw(projectOf([clipOf('foto', { p: { temperature: 60, brightness: 15 }, wheels })]), 1)); const far = value => value.mean.reduce((sum, part, index) => sum + Math.abs(part - goal.mean[index]), 0);
      expect(far(after) < far(now) * 0.5, `A cor quase não se aproximou: ${far(now).toFixed(3)} antes, ${far(after).toFixed(3)} depois.`); return `Distância de ${far(now).toFixed(3)} para ${far(after).toFixed(3)}.`;
    }];
    yield ['Separar voz e música', async () => {
      if (!(await engine('models')).separation?.here) throw new Skip('O modelo é baixado no primeiro uso.');
      const { separateSound } = await import('../engine/separate.js'); const began = performance.now();
      const made = await separateSound({ path: item('video').path, start: 0, duration: 3 }); near(made.voice.duration, 3, 0.1, 'Duração da voz'); near(made.music.duration, 3, 0.1, 'Duração da música');
      return `3 s de som em ${((performance.now() - began) / 1000).toFixed(1)} s.`;
    }];
    let spoken = null;
    yield ['Texto para fala', async () => { const voices = await engine('voices'); if (!voices.length) throw new Skip('O Windows não tem vozes instaladas.'); const voice = voices.find(entry => entry.language.startsWith('pt')) || voices[0]; spoken = { ...await engine('speak', { text: voice.language.startsWith('pt') ? 'Um, dois, três, testando o editor.' : 'One, two, three, testing the editor.', voice: voice.name, rate: 0 }), language: voice.language.slice(0, 2) }; expect(spoken.duration > 0.8, `A fala durou ${spoken.duration} s.`); return `${voice.name}, ${spoken.duration.toFixed(1)} s.`; }];
    yield ['Legendas automáticas (Whisper)', async () => {
      if (!tools?.whisperExecutable || !tools?.whisperModelPath) throw new Skip('O Whisper não está instalado.');
      if (!spoken) throw new Skip('Precisa de uma voz do Windows para criar a fala de teste.');
      const srt = await engine('words', { path: spoken.path, start: 0, duration: spoken.duration, whisper: tools.whisperExecutable, model: tools.whisperModelPath, language: spoken.language, job: 'diagnostico-fala' });
      const words = C.wordsFromSrt(parseSrt(srt, 'x')); expect(words.length >= 3, `O Whisper devolveu ${words.length} palavras: ${srt.slice(0, 200)}`); return words.map(word => word.w).join(' ');
    }];
    yield ['Legendar narração junto de música do programa (Whisper)', async () => {
      if (!tools?.whisperExecutable || !tools?.whisperModelPath || !spoken) throw new Skip('Precisa do Whisper e de uma voz do Windows.');
      const { folder } = await engine('sounds'); const list = [{ id: 'fala', path: spoken.path, duration: spoken.duration }, { id: 'musica', path: join(folder, 'sons', 'musicas', 'inspiration.ogg'), duration: 20 }];
      const project = projectOf(list.map(entry => ({ ...P.clipFromMedia({ ...entry, name: entry.id, type: 'audio', hasAudio: true }), start: 0, layer: true }))); const found = {};
      for (const { id, path, duration } of list) found[id] = C.onlySpeech(C.wordsFromSrt(parseSrt(await engine('words', { path, start: 0, duration, whisper: tools.whisperExecutable, model: tools.whisperModelPath, language: spoken.language, job: 'diagnostico-musica' }), id)));
      const made = C.captionsOf(C.captionFiles(project, found, CAPTION_STYLES[0][2]).project).map(clip => clip.text.content); const said = found.fala.map(word => word.w);
      expect(said.length >= 3 && said.every(word => made.join(' ').includes(word)), `Foi dito “${said.join(' ')}”, e as legendas ficaram “${made.join(' / ')}”.`);
      return `Legendas: ${made.join(' / ')}. Palavras achadas na música: ${found.musica.length}.`;
    }];
  },

  async* screens(context) { yield* (await import('./screens.jsx')).screenChecks(context, { expect, material, item, draw, likeness, projectOf, clipOf, Failure, Skip }); },
  async* use(context) { yield* (await import('./screens.jsx')).useChecks(context, { expect, material, item, projectOf, clipOf, Failure }); },
};

// --- Running -----------------------------------------------------------------------------

const LIMIT = 120_000;
const limited = work => { let timer; return Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Não terminou em ${LIMIT / 1000} segundos (travou).`)), LIMIT); })]).finally(() => clearTimeout(timer)); };

/**
 * Run the chosen groups. `onResult` receives { group, name, state: ok|failed|skipped, detail, steps, stack, ms }.
 * Nothing here touches the person's files: the material is created and deleted by the diagnostic.
 */
export async function runSuite({ groups, full = false, seed = 1, saved = null, tools = {}, only = null, signal }, onResult, onStart) {
  const results = [];
  const context = { full, seed, saved, tools };
  const push = result => { results.push(result); onResult?.(result); };
  try {
    for (const [group] of GROUPS.filter(entry => groups.includes(entry[0]))) {
      const queue = checks[group](context);
      while (!signal?.aborted) {
        let next;
        const began = performance.now();
        try { next = await limited(queue.next()); } catch (error) { push({ group, name: 'Preparação', state: 'failed', detail: errorText(error), stack: error.stack, ms: 0 }); break; }
        if (next.done) break;
        const [name, work] = next.value;
        if (only && !only.has(`${group}/${name}`) && name !== 'Criar os arquivos de teste') continue;
        onStart?.({ group, name });
        try { const detail = await limited(work()); push({ group, name, state: 'ok', detail: typeof detail === 'string' ? detail : '', ms: performance.now() - began }); }
        catch (error) { push(error instanceof Skip ? { group, name, state: 'skipped', detail: error.message, ms: 0 } : { group, name, state: 'failed', detail: errorText(error), steps: error.steps, stack: error.stack, ms: performance.now() - began }); }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  } finally { await engine('samples', { clear: true }).catch(() => {}); media = null; samples = null; }
  return results;
}

const hide = text => String(text ?? '').replace(/([A-Z]:\\Users\\)[^\\\s"]+/gi, '$1[USUARIO]').replace(/(\/(?:home|Users)\/)[^/\s"]+/g, '$1[USUARIO]').replace(/https?:\/\/[^\s)]*?\/(assets|src)\//g, '$1/');

/** What the diagnostic does not see. Said in every report, so nobody trusts it too much. */
export const LIMITS = [
  'Combina os recursos dois a dois. Um defeito que só aparece com três ou mais recursos juntos pode escapar; as sessões ao acaso acham parte deles.',
  'Usa arquivos de teste curtos, feitos pelo próprio programa. Um arquivo seu com formato raro só é testado se estiver no projeto aberto.',
  'Confere se algo quebra, some, trava ou sai com medida errada. Não julga se o resultado ficou bonito.',
  'Não usa AI Hub, Media Hub, YouTube, microfone, webcam, instalador nem desinstalador. A gravação de tela só é listada, nunca iniciada.',
  'Não tem rostos de verdade para testar: confere se o detector abre, não se ele acha todo mundo.',
];

/** Text to hand over to whoever is going to fix the program. */
export function writeReport(results, { version, full, seed, seconds, groups, errors = [] }) {
  const failed = results.filter(result => result.state === 'failed');
  const count = state => results.filter(result => result.state === state).length;
  const lines = ['EDIT MASTER: DIAGNÓSTICO COMPLETO', `Versão ${version} · ${new Date().toISOString()} · ${full ? 'completo' : 'rápido'} · semente ${seed} · ${Math.round(seconds)} s`, `Sistema: ${navigator.userAgent}`, `Processador: ${navigator.hardwareConcurrency} núcleos · tela ${screen.width}×${screen.height} · escala ${devicePixelRatio}`, '',
    `RESULTADO: ${count('ok')} passaram, ${failed.length} falharam, ${count('skipped')} não se aplicam.`, '', 'POR GRUPO'];
  for (const [id, name] of GROUPS.filter(entry => groups.includes(entry[0]))) { const own = results.filter(result => result.group === id); lines.push(`- ${name}: ${own.filter(result => result.state === 'ok').length} de ${own.filter(result => result.state !== 'skipped').length}`); }
  if (failed.length) lines.push('', 'FALHAS');
  failed.forEach((result, index) => {
    lines.push('', `[${index + 1}] ${GROUPS.find(entry => entry[0] === result.group)[1]} › ${result.name}`, `O que aconteceu: ${hide(result.detail)}`);
    if (result.steps?.length) lines.push('Como repetir:', ...result.steps.map((step, position) => `  ${position + 1}. ${hide(step)}`));
    const place = hide(result.stack).split('\n').filter(line => /^\s*at |@/.test(line)).slice(0, 8);
    if (place.length) lines.push('Onde no código:', ...place.map(line => `  ${line.trim()}`));
  });
  lines.push('', 'DETALHES DO COMPUTADOR', ...results.filter(result => result.group === 'install' && result.detail).map(result => `- ${result.name}: ${hide(result.detail)}`));
  const skipped = results.filter(result => result.state === 'skipped');
  if (skipped.length) lines.push('', 'NÃO SE APLICAM', ...skipped.map(result => `- ${result.name}: ${hide(result.detail)}`));
  lines.push('', 'ERROS REGISTRADOS NO USO NORMAL', errors.length ? errors.map(entry => hide(entry.report)).join('\n---\n') : 'Nenhum.', '', 'O QUE ESTE DIAGNÓSTICO NÃO VÊ', ...LIMITS.map(line => `- ${line}`));
  return lines.join('\n');
}
