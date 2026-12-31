// Random editing: thousands of small sessions on the timeline model, checking after each
// action that the project is still sound. A failure is reduced to the shortest list of
// actions that still causes it, so the bug can be repeated by hand.
import { ANIMATIONS, BLENDS, EFFECTS, FILTERS, LOOPS, MASKS, PARAMS, SPEED_CURVES, TRANSITIONS } from '../core/catalog.js';
import { changeSound, makeMulticam, switchAngle } from '../core/multicam.js';
import { cleanCode } from '../core/codeClip.js';
import * as P from '../core/project.js';
import { audioPlan, sceneAt } from '../core/scene.js';
import { MAX_SPEED, MIN_CLIP, MIN_SPEED, durationOf, endOf, localAt, sourceAt } from '../core/time.js';

/** Repeatable random numbers. */
export function dice(seed) {
  let state = seed >>> 0;
  const next = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ (state >>> 15), 1 | state); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (low, high) => low + Math.floor(next() * (high - low + 1)), real: (low, high) => low + next() * (high - low), pick: list => list[Math.floor(next() * list.length)], chance: share => next() < share };
}

export const FUZZ_MEDIA = [
  { id: 'video-1', name: 'video.mp4', type: 'video', path: 'video.mp4', duration: 12.4, width: 1920, height: 1080, fps: 30, hasAudio: true },
  { id: 'video-2', name: 'vertical.mp4', type: 'video', path: 'vertical.mp4', duration: 3.2, width: 720, height: 1280, fps: 59.94, hasAudio: false },
  { id: 'som-1', name: 'som.mp3', type: 'audio', path: 'som.mp3', duration: 45, hasAudio: true },
  { id: 'foto-1', name: 'foto.png', type: 'image', path: 'foto.png', duration: 0, width: 900, height: 900, hasAudio: false },
];

const numbers = (value, path = '') => {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => numbers(item, `${path}.${key}`));
  return [];
};

/** Everything that must always be true about a project. Returns what is wrong, in words. */
export function problemsOf(project, media = [], { times = [0], inner = false } = {}) {
  const found = [];
  const wrong = text => { if (found.length < 12) found.push(text); };
  const name = clip => `${clip.type} “${String(clip.name || clip.id).slice(0, 24)}”`;
  for (const path of numbers(project)) wrong(`Número inválido em projeto${path}`);
  const mains = project.tracks.filter(track => track.main);
  if (!inner && mains.length !== 1) wrong(`O projeto tem ${mains.length} faixas principais.`);
  if (new Set(project.clips.map(clip => clip.id)).size !== project.clips.length) wrong('Dois clipes com o mesmo identificador.');
  if (new Set(project.tracks.map(track => track.id)).size !== project.tracks.length) wrong('Duas faixas com o mesmo identificador.');
  const known = new Map(media.map(item => [item.id, item]));
  for (const clip of project.clips) {
    const track = P.trackOf(project, clip);
    if (!track) { wrong(`${name(clip)} está em uma faixa que não existe.`); continue; }
    if ((track.kind === 'audio') !== (clip.type === 'audio')) wrong(`${name(clip)} está em uma faixa do tipo errado.`);
    if (clip.start < -P.EPS) wrong(`${name(clip)} começa antes do zero (${clip.start}).`);
    if (!(clip.out > clip.in) && clip.freeze === undefined) wrong(`${name(clip)} tem saída antes da entrada (${clip.in} a ${clip.out}).`);
    if (!(durationOf(clip) >= MIN_CLIP / MAX_SPEED - 1e-6)) wrong(`${name(clip)} dura ${durationOf(clip)} s.`);
    const item = known.get(clip.mediaId);
    if (item && clip.freeze === undefined && (item.type === 'video' || item.type === 'audio') && item.duration > 0 && (clip.in < -0.02 || clip.out > item.duration + 0.05)) wrong(`${name(clip)} usa um trecho fora do arquivo (${clip.in.toFixed(3)} a ${clip.out.toFixed(3)} de ${item.duration}).`);
    for (const [param, frames] of Object.entries(clip.kf || {})) if (frames.some((frame, index) => index && frame.t < frames[index - 1].t)) wrong(`${name(clip)}: quadros-chave de ${param} fora de ordem.`);
    if (clip.transition && !(clip.transition.d > 0)) wrong(`${name(clip)}: transição com duração ${clip.transition.d}.`);
    if (clip.freeze === undefined) {
      const middle = durationOf(clip) / 2; const back = localAt(clip, sourceAt(clip, middle));
      if (Math.abs(back - middle) > 0.02) wrong(`${name(clip)}: a conta de velocidade não volta ao mesmo ponto (${middle.toFixed(3)} virou ${back.toFixed(3)}).`);
    }
    if (clip.inner) for (const problem of problemsOf(clip.inner, media, { inner: true })) wrong(`Dentro de ${name(clip)}: ${problem}`);
  }
  for (const track of project.tracks) {
    const row = P.clipsOn(project, track.id);
    row.forEach((clip, index) => {
      const before = row[index - 1];
      if (before && clip.start < endOf(before) - 0.004) wrong(`${name(clip)} está por cima de ${name(before)} na mesma faixa (${clip.start.toFixed(3)} < ${endOf(before).toFixed(3)}).`);
      if (track.main && project.magnet && !track.locked && Math.abs(clip.start - (before ? endOf(before) : 0)) > 0.004) wrong(`Buraco na faixa principal com o ímã ligado, antes de ${name(clip)}.`);
    });
  }
  const limits = new Map(media.map(item => [item.id, item.duration]));
  for (const time of times) {
    for (const path of numbers(JSON.parse(JSON.stringify(sceneAt(project, time, limits), (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? 'NUMERO-INVALIDO' : key === 'clip' ? undefined : value))))) wrong(`Desenho com número inválido em ${path} no tempo ${time.toFixed(2)}.`);
  }
  for (const segment of audioPlan(project, media)) if (!(segment.duration > 0) || numbers(segment).length || segment.start < -0.02) wrong(`Som com trecho inválido (${segment.start} por ${segment.duration} s).`);
  return found;
}

const any = (project, random, filter = () => true) => { const list = project.clips.filter(filter); return list.length ? random.pick(list) : null; };
const some = (project, random) => project.clips.filter(() => random.chance(0.4)).map(clip => clip.id);
const moment = (project, random) => random.real(0, P.projectEnd(project) + 1);
const value = (name, random) => { const [, low, high] = PARAMS[name]; return random.chance(0.15) ? random.pick([low, high, low - 50, high + 50]) : random.real(low, high); };
const limitOf = (clip, media) => P.sourceLimit(clip, media.find(item => item.id === clip.mediaId));

/** id: [name for the report, action(project, random, media) → [project, details]] */
export const ACTIONS = {
  add: ['colocar mídia', (project, random, media) => { const item = random.pick(media); const time = moment(project, random); const track = random.pick([null, null, 'new', random.pick(project.tracks).id]); return [P.addClips(project, [P.clipFromMedia(item)], { time, trackId: track }), `${item.name} em ${time.toFixed(2)} s, faixa ${track === null ? 'automática' : track === 'new' ? 'nova' : project.tracks.findIndex(row => row.id === track)}`]; }],
  text: ['colocar texto', (project, random) => { const time = moment(project, random); return [P.addClips(project, [{ ...P.textClip('Olá'), out: random.real(0.1, 6) }], { time }), `em ${time.toFixed(2)} s`]; }],
  code: ['colocar animação em código', (project, random) => { const time = moment(project, random); return [P.addClips(project, [P.newClip('code', { out: random.real(0.2, 6), name: 'Código', code: cleanCode({ src: 'function draw(ctx, f) { ctx.fillRect(f.progress * f.width, 0, f.params.n, 90); }', params: { n: { value: 50, min: 1, max: 300 } } }) })], { time }), `em ${time.toFixed(2)} s`]; }],
  adjust: ['camada de ajuste', (project, random) => { const time = moment(project, random); return [P.addClips(project, [P.newClip('adjust', { out: 3, name: 'Ajuste' })], { time }), `em ${time.toFixed(2)} s`]; }],
  split: ['dividir', (project, random) => { const time = moment(project, random); return [P.splitAt(project, time, random.chance(0.5) ? null : some(project, random)), `em ${time.toFixed(2)} s`]; }],
  trim: ['aparar', (project, random, media) => { const clip = any(project, random); if (!clip) return [project]; const edge = random.pick(['start', 'end']); const time = moment(project, random); return [P.trimClip(project, clip.id, edge, time, limitOf(clip, media)), `${clip.name} (${edge === 'start' ? 'início' : 'fim'}) até ${time.toFixed(2)} s`]; }],
  move: ['mover', (project, random) => { const ids = P.withGroups(project, some(project, random)); if (!ids.length) return [project]; const first = Math.min(...ids.map(id => P.clipById(project, id).start)); const delta = Math.max(-first, random.real(-8, 8)); const track = random.chance(0.4) ? random.pick(project.tracks).id : null; return [P.moveClips(project, ids, delta, track), `${ids.length} clipe(s) por ${delta.toFixed(2)} s${track ? `, para a faixa ${project.tracks.findIndex(row => row.id === track)}` : ''}`]; }],
  layer: ['mandar para camada nova', (project, random) => { const clip = any(project, random); if (!clip) return [project]; const time = moment(project, random); return [P.moveToNewTrack(project, clip.id, time), `${clip.name} em ${time.toFixed(2)} s`]; }],
  remove: ['excluir', (project, random) => { const clip = any(project, random); const ripple = random.chance(0.5); return clip && project.clips.length > 2 ? [P.removeClips(project, [clip.id], { ripple }), `${clip.name}${ripple ? ' fechando o espaço' : ''}`] : [project]; }],
  paste: ['copiar e colar', (project, random) => { const ids = some(project, random).slice(0, 3); const time = moment(project, random); return [P.pasteClips(project, structuredClone(project.clips.filter(clip => ids.includes(clip.id))), time).project, `${ids.length} clipe(s) em ${time.toFixed(2)} s`]; }],
  speed: ['mudar velocidade', (project, random) => { const clip = any(project, random, item => P.TIMED.has(item.type) && item.freeze === undefined); if (!clip) return [project]; const speed = random.pick([MIN_SPEED, 0.5, 1, 2, MAX_SPEED, random.real(MIN_SPEED, MAX_SPEED)]); return [P.tidy(project, P.updateClips(project, [clip.id], { speed, curve: undefined }), [clip.id]), `${clip.name} em ${speed.toFixed(2)}×`]; }],
  curve: ['curva de velocidade', (project, random) => { const clip = any(project, random, item => P.TIMED.has(item.type) && item.freeze === undefined); if (!clip) return [project]; const preset = random.pick(SPEED_CURVES); return [P.tidy(project, P.updateClips(project, [clip.id], { speed: 1, curve: preset[2].map(([p, v]) => ({ p, v })) }), [clip.id]), `${clip.name}, curva ${preset[1]}`]; }],
  param: ['mudar ajuste', (project, random) => { const clip = any(project, random); if (!clip) return [project]; const name = random.pick(Object.keys(PARAMS)); const amount = value(name, random); return [P.setParams(project, [clip.id], { [name]: amount }, clip.start + durationOf(clip) / 2), `${clip.name}: ${name} = ${amount.toFixed(2)}`]; }],
  key: ['quadro-chave', (project, random) => { const clip = any(project, random); if (!clip) return [project]; const name = random.pick(Object.keys(PARAMS)); const time = clip.start + random.real(0, durationOf(clip)); return [P.toggleKey(project, clip.id, [name], time), `${clip.name}: ${name} em ${time.toFixed(2)} s`]; }],
  look: ['aparência', (project, random) => { const clip = any(project, random, item => item.type !== 'audio'); if (!clip) return [project]; const change = random.pick([{ filter: { id: random.pick(FILTERS)[0], amount: random.int(0, 100) } }, { fx: [{ id: random.pick(EFFECTS)[0], amount: random.int(0, 100) }] }, { blend: random.pick(BLENDS)[0] }, { mask: { type: random.pick(MASKS)[0], x: 0, y: 0, w: 60, h: 60, rotation: 0, feather: 8, invert: false } }, { flipH: true }, { loop: random.pick(LOOPS)[0] }]); return [P.updateClips(project, [clip.id], change), `${clip.name}: ${JSON.stringify(change)}`]; }],
  anim: ['animação', (project, random) => { const clip = any(project, random, item => item.type !== 'audio'); if (!clip) return [project]; const change = { [random.pick(['animIn', 'animOut'])]: { id: random.pick(ANIMATIONS)[0], d: random.real(0.1, 5) } }; return [P.updateClips(project, [clip.id], change), `${clip.name}: ${JSON.stringify(change)}`]; }],
  transition: ['transição', (project, random) => { const clip = any(project, random, item => P.PICTURE.has(item.type) && P.previousNeighbour(project, item)); if (!clip) return [project]; const transition = { id: random.pick(TRANSITIONS)[0], d: random.real(0.1, 4) }; return [P.tidy(null, P.updateClips(project, [clip.id], { transition })), `${clip.name}: ${transition.id} de ${transition.d.toFixed(2)} s`]; }],
  compound: ['clipe composto', (project, random) => { const ids = some(project, random); return ids.length ? [P.makeCompound(project, ids, 'Composto').project, `${ids.length} clipe(s)`] : [project]; }],
  uncompound: ['desfazer composto', (project, random) => { const clip = any(project, random, item => item.type === 'compound'); return clip ? [P.breakCompound(project, clip.id), clip.name] : [project]; }],
  silence: ['cortar trechos da fala', (project, random) => { const clip = any(project, random, item => (item.type === 'video' || item.type === 'audio') && item.freeze === undefined); if (!clip) return [project]; const from = random.real(clip.in, clip.out); const ranges = [[from, Math.min(clip.out, from + random.real(0.1, 2))]]; return [P.removeSourceRanges(project, clip.id, ranges), `${clip.name}: ${ranges[0].map(at => at.toFixed(2)).join(' a ')}`]; }],
  slip: ['deslizar o conteúdo', (project, random, media) => { const clip = any(project, random, item => P.TIMED.has(item.type)); if (!clip) return [project]; const delta = random.real(-3, 3); return [P.slipClip(project, clip.id, delta, limitOf(clip, media)), `${clip.name} ${delta.toFixed(2)} s`]; }],
  graph: ['gráfico de animação', (project, random) => { const clip = any(project, random, item => item.kf && Object.keys(item.kf).length); if (!clip) return [project]; const name = random.pick(Object.keys(clip.kf)); const index = random.int(0, clip.kf[name].length - 1); return random.chance(0.5) ? [P.moveKey(project, clip.id, name, index, { t: random.real(clip.in, clip.out), v: random.real(-400, 400) }), `${name} ponto ${index}`] : [P.easeKey(project, clip.id, name, index, [random.next(), random.real(-0.5, 1.5), random.next(), random.real(-0.5, 1.5)]), `curva de ${name}`]; }],
  inside: ['editar dentro do composto', (project, random, media) => { const clip = any(project, random, item => item.type === 'compound'); if (!clip) return [project]; const [name, action] = ACTIONS[random.pick(['add', 'split', 'trim', 'move', 'remove', 'text', 'speed'])]; const [inner] = action(P.innerProject(project, clip.id), random, media); return [P.foldInner(project, clip.id, inner), name]; }],
  cameras: ['trocar de câmera', (project, random, media) => {
    const clip = any(project, random, item => item.multi);
    if (clip) { const index = random.int(0, clip.multi.angles.length - 1); if (random.chance(0.2)) return [changeSound(project, clip.multi.id, index), `som da câmera ${index + 1}`]; const time = clip.start + random.real(0, durationOf(clip)); return [switchAngle(project, clip.id, time, index), `câmera ${index + 1} em ${time.toFixed(2)} s`]; }
    const videos = [media.find(item => item.type === 'video'), media.find((item, index) => item.type === 'video' && index > 0)];
    const seen = videos.map(item => ({ ...P.clipFromMedia(item) })); const time = P.projectEnd(project); const next = P.addClips(project, seen, { time });
    if (P.trackOf(next, P.clipById(next, seen[0].id))?.locked) return [project];
    return [makeMulticam(next, seen.map(item => item.id), videos.map((item, index) => ({ mediaId: item.id, name: item.name, offset: index * 0.4, duration: item.duration })), 0).project, 'juntar duas'];
  }],
  magnet: ['ligar ou desligar o ímã', project => [P.tidy(null, { ...project, magnet: !project.magnet }), '']],
  track: ['travar, ocultar ou silenciar faixa', (project, random) => { const row = random.pick(project.tracks); const field = random.pick(['locked', 'hidden', 'muted']); return [{ ...project, tracks: project.tracks.map(item => (item.id === row.id ? { ...item, [field]: !item[field] } : item)) }, `${field} na faixa ${project.tracks.indexOf(row)}`]; }],
  group: ['agrupar', (project, random) => { const ids = some(project, random); return [P.updateClips(project, ids, { group: `grupo-${random.int(1, 1e6)}` }), `${ids.length} clipe(s)`]; }],
  reopen: ['salvar e abrir', project => [P.migrateProject(JSON.parse(JSON.stringify({ name: project.name, timeline: project }))), '']],
};

/** Run a list of [action, seed]. Stops at the first problem. */
export function replay(steps, media = FUZZ_MEDIA) {
  let project = P.createProject('Teste');
  const log = [];
  for (const [index, [id, seed]] of steps.entries()) {
    const [name, action] = ACTIONS[id];
    const random = dice(seed);
    try {
      const before = JSON.stringify(project);
      const [next, details] = action(project, random, media);
      log.push(`${name}${details ? `: ${details}` : ''}`);
      if (JSON.stringify(project) !== before) return { project, log, problems: ['A ação mudou o projeto anterior: o desfazer ficaria errado.'], at: index };
      const problems = problemsOf(next, media, { times: [random.real(0, P.projectEnd(next) || 1)] });
      if (problems.length) return { project: next, log, problems, at: index };
      project = next;
    } catch (error) { return { project, log: log.length > index ? log : [...log, name], problems: [`Erro: ${error.message}`], stack: error.stack, at: index }; }
  }
  return { project, log, problems: [] };
}

/** Take away every action that is not needed for the failure. */
export function shorten(steps, media, kind = problem => problem.replace(/[\d.]+|“[^”]*”/g, '')) {
  const failure = kind(replay(steps, media).problems[0] || '');
  let list = steps;
  for (let size = Math.ceil(list.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = 0; at < list.length;) {
      const shorter = [...list.slice(0, at), ...list.slice(at + size)];
      const result = replay(shorter, media);
      if (result.problems.length && kind(result.problems[0]) === failure) list = shorter.slice(0, result.at + 1); else at += size;
    }
  }
  return list;
}

/** One random session. Returns null when nothing broke. */
export function session(seed, length = 40, media = FUZZ_MEDIA) {
  const random = dice(seed);
  const names = Object.keys(ACTIONS);
  const steps = [['add', random.int(0, 1e9)], ['add', random.int(0, 1e9)], ...Array.from({ length }, () => [random.pick(names), random.int(0, 1e9)])];
  const result = replay(steps, media);
  if (!result.problems.length) return null;
  const short = shorten(steps.slice(0, result.at + 1), media);
  const final = replay(short, media);
  return { seed, steps: short, ...(final.problems.length ? final : result) };
}
