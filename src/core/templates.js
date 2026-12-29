// The ready video templates. Each one is a whole montage: pictures in their places, moves on the
// beat of a song that came with the program, texts and sounds. The pictures are slots: example
// drawings that give way to the person's own files, one at a time or all at once.
import { SOUNDS } from './sounds.js';
import { clamp, durationOf, hasCurve, sourceAt } from './time.js';
import { createProject, frameSize, uid } from './project.js';

export const TEMPLATE_GROUPS = [['alta', 'Em alta'], ['vertical', 'Vertical'], ['youtube', 'YouTube'], ['pessoal', 'Pessoal e negócio']];
/** The fonts that come with the program, for any text. */
export const BUNDLED_FONTS = ['Anton', 'Barlow', 'Caveat', 'DM Serif Display'];

// --- Slots -------------------------------------------------------------------------------

const FULL = [0, 0, 1, 1];
const sizeOf = media => ({ width: media?.width > 0 ? media.width : 1600, height: media?.height > 0 ? media.height : 1600 });
const moving = media => media?.type === 'video' || media?.duration > 0;

/**
 * Put a file in a slot: it covers its part of the frame, whatever its shape, keeps the length and
 * the moves of the template, and a video starts where there is something to see.
 */
export function fillSlot(clip, media, frame) {
  const { slot } = clip;
  const [cx, cy, cw, ch] = slot.cell || FULL;
  const { width, height } = sizeOf(media);
  const fit = Math.min(frame.width / width, frame.height / height);
  const [nw, nh] = [width * fit / frame.width, height * fit / frame.height];
  const cover = Math.max(cw / nw, ch / nh);
  const length = durationOf(clip);
  const next = { ...clip, type: moving(media) ? 'video' : 'image', mediaId: media.id, name: media.name, in: 0, out: length, speed: 1, curve: undefined, kf: undefined, original: undefined, freeze: undefined };
  if (moving(media)) {
    const curve = slot.curve?.map(([p, v]) => ({ p, v }));
    const wanted = length / (curve ? durationOf({ in: 0, out: 1, curve }) : 1);
    const span = media.duration > 0 ? Math.min(wanted, Math.max(0.1, media.duration - 0.05)) : wanted;
    // A file that is too short plays slower, so the template never shows a hole.
    const slower = clamp(span / wanted, 0.1, 1);
    next.in = media.duration > 0 ? Math.max(0, (media.duration - span) * (slot.at ?? 0.33)) : 0;
    next.out = next.in + span;
    if (curve) next.curve = curve.map(point => ({ p: point.p, v: clamp(point.v * slower, 0.1, 10) })); else next.speed = slower;
  }
  const at = share => (hasCurve(next) ? sourceAt(next, share * length) : next.in + share * (next.out - next.in));
  const zoom = slot.zoom || [[0, 1]];
  const cut = (k, side) => clamp((1 - (side === 'x' ? cw / nw : ch / nh) / (cover * k)) / 2 * 100, 0, 49);
  const values = { x: (cx + cw / 2 - 0.5) * 100, y: (cy + ch / 2 - 0.5) * 100, scale: cover * zoom[0][1] * 100 };
  const kf = {};
  const move = (name, list, value) => { if (list.length > 1) kf[name] = list.map(([share, v, e]) => ({ t: at(share), v: value(v), e: e || 'inout' })); };
  move('scale', zoom, k => cover * k * 100);
  if (slot.cell) for (const [name, side] of [['cropL', 'x'], ['cropR', 'x'], ['cropT', 'y'], ['cropB', 'y']]) { values[name] = cut(zoom[0][1], side); move(name, zoom, k => cut(k, side)); }
  for (const [name, list] of Object.entries(slot.keys || {})) {
    const base = name === 'x' || name === 'y' ? values[name] : 0;
    if (!name.includes('.')) values[name] = base + list[0][1];
    move(name, list, v => base + v);
  }
  let { mask } = clip;
  if (slot.line && mask) {
    // The border of a linear mask is told in shares of the frame, but masks live inside the picture.
    const { axis, keys = [[0, 0]] } = slot.line; const walk = slot.keys?.[axis];
    const whole = cover * zoom[0][1] * (axis === 'x' ? nw : nh);
    const inside = (keys.length > 1 || !walk ? keys : walk).map(([share, v, e], index) => [share, (keys.length > 1 ? v - (walk ? values[axis] : 0) : keys[0][1] - (walk ? walk[index][1] : 0)) / whole, e]);
    mask = { ...mask, [axis]: inside[0][1] };
    move(`mask.${axis}`, inside, v => v);
  }
  return { ...next, mask, p: { ...clip.p, ...values }, kf: Object.keys(kf).length ? kf : undefined };
}

/** Another file in a slot that is already in a project: every clip of the same slot changes. */
export function swapSlot(project, clipId, media) {
  const chosen = project.clips.find(clip => clip.id === clipId);
  if (!chosen?.slot) return project;
  const frame = frameSize(project.canvas);
  return { ...project, clips: project.clips.map(clip => (clip.slot?.n === chosen.slot.n && clip.slot.set === chosen.slot.set ? { ...fillSlot(clip, media, frame), slot: { ...clip.slot, own: true } } : clip)) };
}

// --- Building blocks ---------------------------------------------------------------------

const shadow = (opacity = 55, blur = 22) => ({ color: '#000000', blur, x: 0, y: 2, opacity });
const IN = [[0, 1.02, 'linear'], [1, 1.12]];
const OUT = [[0, 1.14, 'linear'], [1, 1.03]];
const PUNCH = [[0, 1.3, 'out'], [0.35, 1.05, 'linear'], [1, 1.1]];

/** What a template uses to describe itself. Layer 0 is the main track; bigger numbers go over it. */
function desk(words, options) {
  const clips = []; let sounds = 0;
  const add = (layer, type, start, length, fields) => { clips.push({ id: uid(), type, layer, start, in: 0, out: length, speed: 1, p: {}, ...fields }); };
  /** Values along the clip: [share of the clip, value, way]. */
  const keys = (length, list) => Object.fromEntries(Object.entries(list).map(([name, points]) => [name, points.map(([share, v, e]) => ({ t: share * length, v, e: e || 'inout' }))]));
  return {
    clips, words, options,
    shot(layer, n, start, length, { cell, zoom = IN, at, curve, move, line, sound = false, ...fields } = {}) { add(layer, 'image', start, length, { slot: { n, cell, zoom, at, curve, keys: move, line }, muted: sound ? undefined : true, ...fields }); },
    text(layer, content, start, length, { x = 0, y = 0, anim, end, move, loop, ...style }) {
      add(layer, 'text', start, length, { name: content, p: { x, y }, loop, animIn: anim && { id: anim[0], d: anim[1] }, animOut: end && { id: end[0], d: end[1] }, kf: move && keys(length, move),
        text: { content, font: 'Barlow', size: 5, bold: true, color: '#ffffff', align: 'center', line: 112, spacing: 0, ...style } });
    },
    shape(layer, kind, start, length, { x = 0, y = 0, w, h, color, hollow, stroke, anim, end, move, p, ...fields }) {
      add(layer, 'shape', start, length, { name: kind, p: { x, y, ...p }, animIn: anim && { id: anim[0], d: anim[1] }, animOut: end && { id: end[0], d: end[1] }, kf: move && keys(length, move),
        shape: { kind, color, hollow, stroke: stroke || { color: '#111111', width: 0 }, w, h }, ...fields });
    },
    adjust(layer, start, length, { p = {}, move, ...fields }) { add(layer, 'adjust', start, length, { name: 'Camada de ajuste', p, kf: move && keys(length, move), ...fields }); },
    music(id, from, length, volume = 80) { add('musica', 'audio', 0, length, { file: `musicas/${id}`, in: from, out: from + length, p: { volume }, fadeOut: Math.min(1.5, length / 6) }); },
    fx(id, start, volume = 70) { const length = SOUNDS.find(item => item[0] === id)[4]; sounds += 1; add(`som${sounds % 3}`, 'audio', Math.max(0, start), length, { file: `efeitos/${id}`, p: { volume } }); },
  };
}
const wide = 16 / 9 * 100; const tall = 9 / 16 * 100;

// --- The templates -----------------------------------------------------------------------

/** id, moment of its still picture (0–1), group, name, what it does, canvas, scenes of the example, texts [id, label, example], build(desk) → length */
export const TEMPLATES = [
  { id: 'incursao', cover: 0.6, group: 'alta', name: 'Incursão', about: 'A mesma cidade de cabeça para baixo no céu, chegando perto', ratio: '9:16', scenes: ['cidade'],
    hint: 'Fica melhor com um vídeo aberto, feito do alto ou de longe, com céu na parte de cima.',
    words: [['titulo', 'Título', 'INCURSÃO']], options: [['horizonte', 'Altura do horizonte', 0.42, 0.2, 0.75]],
    build(d) {
      const b = 0.4138; const end = b * 40; const h = d.options.horizonte; const [far, near, soft] = [0.25, 0.085, 0.1];
      const k = Math.max(1.06, (0.5 - near) / (1 - h), (far + soft) / h);
      const place = gap => (gap - (h - 0.5) * k) * 100;
      const [a, z] = [place(far), place(near)];
      d.shot(0, 1, 0, end, { zoom: [[0, k]], at: 0.2, move: { y: [[0, a, 'inout'], [1, z]], x: [[0, -1.2, 'linear'], [1, 1.2]] } });
      // The copy only shows above the middle of the frame: its mask walks against its own move.
      d.shot(1, 1, 0, end, { zoom: [[0, k]], at: 0.2, flipV: true, mask: { type: 'linear', x: 0, y: 0, w: 100, h: 50, rotation: 0, feather: 34 }, line: { axis: 'y' },
        move: { y: [[0, -a, 'inout'], [1, -z]], x: [[0, 1.2, 'linear'], [1, -1.2]] } });
      d.adjust(2, 0, end, { filter: { id: 'dourado', amount: 45 }, p: { contrast: 12, vignette: 38 }, fx: [{ id: 'glow', amount: 26 }] });
      d.text(3, d.words.titulo, b * 12, end - b * 14, { size: 2.7, bold: false, spacing: 42, upper: true, shadow: shadow(60, 40), anim: ['blur', 1.4], end: ['fade', 1], move: { scale: [[0, 94, 'linear'], [1, 106]] } });
      d.shape(4, 'rect', 0, 1.4, { w: tall, h: 100, color: '#000000', move: { opacity: [[0, 100, 'linear'], [1, 0]] } });
      d.shape(4, 'rect', end - 1.5, 1.5, { w: tall, h: 100, color: '#000000', move: { opacity: [[0, 0, 'linear'], [1, 100]] } });
      d.music('emotional-blockbuster-2', 41.475, end, 85); d.fx('braam-cinematic', 0, 60); d.fx('low-boom', b * 12, 80); d.fx('whoosh-space', b * 22, 45); return end;
    } },
  { id: 'ritmo', cover: 0.88, group: 'alta', name: 'Rápido e lento no ritmo', about: 'Acelera, segura em câmera lenta e acelera de novo, na batida', ratio: '9:16', scenes: ['estrada', 'noite', 'tenis', 'cidade', 'praia', 'baloes'],
    hint: 'Use vídeos com movimento: esporte, carro, dança.', words: [['titulo', 'Título', 'SEM FREIO']],
    build(d) {
      const b = 0.4615; const bar = b * 4; const end = bar * 7;
      for (let i = 0; i < 6; i += 1) {
        const last = i === 5; const length = last ? bar * 2 : bar;
        d.shot(0, i + 1, i * bar, length, { curve: [[0, 3.4], [0.34, 3], [0.46, 0.45], [0.62, 0.45], [0.74, 3], [1, 3.4]], zoom: [[0, 1.45, 'out'], [0.26, 1.08, 'linear'], [0.78, 1.02, 'in'], [1, last ? 1.06 : 1.4]],
          fx: [{ id: 'rgb', amount: 70 }], move: { rotation: [[0, i % 2 ? 5 : -5, 'out'], [0.28, 0]], 'fx.rgb': [[0, 85, 'out'], [0.3, 0, 'linear'], [0.8, 0, 'in'], [1, last ? 0 : 60]] } });
        if (i) d.fx('whoosh-fast-hard', i * bar - 0.22, 38);
      }
      d.adjust(1, 0, end, { filter: { id: 'teal', amount: 60 }, p: { vignette: 30 } });
      for (let i = 1; i < 6; i += 1) d.shape(2, 'rect', i * bar, 0.16, { w: tall, h: 100, color: '#ffffff', move: { opacity: [[0, 55, 'linear'], [1, 0]] } });
      d.text(3, d.words.titulo, bar * 5, bar * 2, { font: 'Anton', bold: false, size: 11, upper: true, line: 96, anim: ['zoom', 0.25], end: ['fade', 0.4], shadow: shadow(50, 30) });
      d.music('city-on-speed', 50.58, end); d.fx('boom-hit-strong', 0, 60); d.fx('boom-hit-strong', bar * 5, 75); return end;
    } },
  { id: 'album', cover: 0.3, group: 'alta', name: 'Álbum de fotos', about: 'Fotos caindo na mesa, uma a cada batida', ratio: '9:16', background: '#e8e0d2', scenes: ['praia', 'baloes', 'cafe', 'montanha', 'pessoa2', 'estrada', 'floresta', 'cidade', 'pessoa1'],
    hint: 'Feito para fotos. Vídeos também servem.', words: [['titulo', 'Título', 'nossas férias'], ['fim', 'Texto do fim', 'até a próxima!']],
    build(d) {
      const b = 0.46875; const page = b * 8; const end = page * 3;
      const places = [[-9, -21, -7], [10, 3, 5], [-6, 26, -3]];
      for (let p = 0; p < 3; p += 1) for (let i = 0; i < 3; i += 1) {
        const [x, y, turn] = places[i]; const side = p % 2 ? -1 : 1; const start = p * page + i * b * 2; const length = page - i * b * 2; const r = turn * side;
        const settle = Math.min(0.3, 0.26 / length); const [w, h] = [0.68, 0.33];
        const drop = [[0, 1.5, 'out'], [settle, 1, 'linear'], [1, 1]];
        d.shape(i * 2 + 1, 'rect', start, length, { x: x * side, y, w: (w + 0.05) * tall, h: (h + 0.03) * 100, color: '#fffdf8', p: { rotation: r }, move: { scale: drop.map(([s, v, e]) => [s, v * 100, e]), opacity: [[0, 0, 'out'], [settle / 2, 100, 'linear'], [1, 100]] } });
        d.shot(i * 2 + 2, p * 3 + i + 1, start, length, { cell: [0.5 - w / 2, 0.5 - h / 2, w, h], zoom: drop, move: { x: [[0, x * side]], y: [[0, y]], rotation: [[0, r]], opacity: [[0, 0, 'out'], [settle / 2, 100, 'linear'], [1, 100]] } });
        d.fx('mechanical-shutter-heavy', start, 45);
      }
      d.text(8, d.words.titulo, b * 2, page - b * 2, { font: 'Caveat', size: 7.4, color: '#2a2521', y: -42, anim: ['type', 0.7], end: ['fade', 0.2] });
      d.text(8, d.words.fim, page * 2 + b * 4, page - b * 4, { font: 'Caveat', size: 7.4, color: '#2a2521', y: -42, anim: ['type', 0.7] });
      d.music('of-far-different-nature-funky-house', 0.064, end); return end;
    } },
  { id: 'vlog', cover: 0.08, group: 'alta', name: 'Um dia comigo', about: 'Mini vlog com a hora de cada momento', ratio: '9:16', scenes: ['montanha', 'cafe', 'tela', 'tenis', 'estrada', 'noite'],
    words: [['titulo', 'Título', 'um dia comigo'], ['m1', 'Momento 1', 'acordar cedo'], ['m2', 'Momento 2', 'café primeiro'], ['m3', 'Momento 3', 'hora de trabalhar'], ['m4', 'Momento 4', 'treino'], ['m5', 'Momento 5', 'voltar para casa'], ['m6', 'Momento 6', 'fim do dia']],
    build(d) {
      const b = 0.3529; const step = b * 6; const end = step * 6; const hours = ['06:40', '07:15', '09:30', '17:00', '18:20', '22:10'];
      hours.forEach((hour, i) => {
        d.shot(0, i + 1, i * step, step, { zoom: i % 2 ? OUT : IN });
        d.text(2, hour, i * step, step, { font: 'Barlow', size: 2.6, spacing: 12, y: 33, box: { color: '#111111', opacity: 78, pad: 42, radius: 100 }, anim: ['up', 0.2] });
        d.text(3, d.words[`m${i + 1}`], i * step + 0.12, step - 0.12, { font: 'Caveat', size: 6, y: 39.5, shadow: shadow(75, 24), anim: ['type', 0.45] });
        if (i) d.fx('swish-medium', i * step - 0.1, 30);
      });
      d.adjust(1, 0, end, { filter: { id: 'desbotado', amount: 45 }, p: { temperature: 10, grain: 14 } });
      d.text(4, d.words.titulo, 0, step, { font: 'DM Serif Display', bold: false, size: 8, line: 96, width: 80, y: -8, shadow: shadow(45, 40), anim: ['up', 0.4], end: ['fade', 0.2] });
      d.music('city-sunshine', 22.231, end); return end;
    } },

  { id: 'gancho', cover: 0.12, group: 'vertical', name: 'Gancho rápido', about: 'Prende nos primeiros dois segundos e entrega o assunto', ratio: '9:16', scenes: ['pessoa2', 'cafe', 'tela', 'pessoa1'],
    hint: 'O primeiro vídeo é o da sua fala. O som dele fica ligado.', words: [['gancho', 'Gancho', 'Você faz isso errado todo dia'], ['p1', 'Ponto 1', 'Olhe isto aqui'], ['p2', 'Ponto 2', 'É só mudar um detalhe'], ['fim', 'Chamada do fim', 'Salve para não esquecer']],
    build(d) {
      const b = 0.5; const end = b * 24; const label = { font: 'Barlow', size: 4, color: '#111111', width: 82, box: { color: '#ffffff', opacity: 100, pad: 32, radius: 16 } };
      d.shot(0, 1, 0, b * 5, { zoom: PUNCH, sound: true }); d.shot(0, 2, b * 5, b * 6, { zoom: IN, sound: true }); d.shot(0, 3, b * 11, b * 6, { zoom: OUT, sound: true }); d.shot(0, 4, b * 17, b * 7, { zoom: PUNCH, sound: true });
      d.shape(1, 'rect', 0, b * 5, { w: tall, h: 100, color: '#000000', p: { opacity: 34 } });
      d.text(2, d.words.gancho, 0, b * 5, { font: 'Anton', bold: false, size: 8.4, upper: true, line: 106, width: 90, y: 30, color: '#ffffff', mark: { mode: 'box', color: '#e5263b' }, anim: ['pop', 0.25] });
      d.text(2, d.words.p1, b * 5.4, b * 5.6, { ...label, y: -30, anim: ['pop', 0.3] }); d.text(2, d.words.p2, b * 11.4, b * 5.6, { ...label, y: -30, anim: ['pop', 0.3] });
      d.text(2, d.words.fim, b * 17.4, b * 6.6, { ...label, color: '#ffffff', box: { color: '#e5263b', opacity: 100, pad: 32, radius: 16 }, y: 28, anim: ['pop', 0.3], loop: 'pulse' });
      d.shape(3, 'rect', 0, end, { y: -49.4, w: tall, h: 1.2, color: '#e5263b', move: { x: [[0, -100, 'linear'], [1, 0]] } });
      d.music('electrofunk-therapy', 23.995, end, 26); d.fx('boom-hit-medium', 0, 70); [5, 11, 17].forEach(beat => d.fx('pop-up', b * beat + 0.2, 55)); return end;
    } },
  { id: 'dicas', cover: 0.3, group: 'vertical', name: 'Três dicas', about: 'Uma tela por dica, com número grande e explicação', ratio: '9:16', background: '#12355b', scenes: ['pessoa1', 'cafe', 'tela', 'tenis'],
    words: [['titulo', 'Título', '3 dicas que mudam seu dia'], ['d1', 'Dica 1', 'Comece pelo mais difícil'], ['d2', 'Dica 2', 'Desligue as notificações'], ['d3', 'Dica 3', 'Descanse de verdade'], ['fim', 'Chamada do fim', 'Qual delas você já faz?']],
    build(d) {
      const b = 0.5; const colors = ['#12355b', '#c8372d', '#1f6f54', '#e0a526']; const inks = ['#ffffff', '#ffffff', '#ffffff', '#1d1a12'];
      const cell = [0, 0, 1, 0.6]; const end = b * 28;
      const panel = (i, start, length) => { d.shape(1, 'rect', start, length, { y: 30, w: tall + 1, h: 40, color: colors[i], anim: i ? ['up', 0.28] : undefined }); };
      d.shot(2, 1, 0, b * 5, { cell, zoom: PUNCH }); panel(0, 0, b * 5); d.text(3, d.words.titulo, 0, b * 5, { font: 'Anton', bold: false, size: 7.2, upper: true, line: 110, width: 86, y: 30, anim: ['up', 0.35] });
      [1, 2, 3].forEach(i => {
        const start = b * (5 + (i - 1) * 6); const length = b * 6;
        panel(i, start, length); d.shot(2, i + 1, start, length, { cell, zoom: i % 2 ? IN : OUT });
        d.text(4, String(i), start, length, { font: 'Anton', bold: false, size: 17, color: inks[i], y: 10, stroke: { color: colors[i], width: 9 }, anim: ['pop', 0.35] });
        d.text(3, d.words[`d${i}`], start + 0.15, length - 0.15, { size: 4.8, width: 80, color: inks[i], y: 33, anim: ['up', 0.35] }); d.fx('pop-up', start, 60);
      });
      const last = b * 23; panel(0, last, end - last); d.shot(2, 1, last, end - last, { cell, zoom: IN, at: 0.8 }); d.text(3, d.words.fim, last, end - last, { size: 5.2, width: 80, y: 30, anim: ['up', 0.35] });
      d.music('advertime', 32.168, end, 55); return end;
    } },
  { id: 'antes', cover: 0.71, group: 'vertical', name: 'Antes e depois', about: 'Uma linha passa e revela a mudança', ratio: '9:16', scenes: ['antes', 'depois'],
    hint: 'Funciona melhor com as duas imagens feitas do mesmo lugar.', words: [['antes', 'Primeiro rótulo', 'antes'], ['depois', 'Segundo rótulo', 'depois']],
    build(d) {
      const b = 0.4615; const end = b * 24; const label = { font: 'Anton', bold: false, size: 4.6, upper: true, spacing: 4, box: { color: '#111111', opacity: 85, pad: 40, radius: 8 } };
      const from = b * 7; const length = end - from; const at = beat => (beat * b - from) / length;
      // The line: crosses the frame, stays, comes back to the middle to compare, and leaves again.
      const line = [[0, 50, 'inout'], [at(10), -50, 'linear'], [at(14), -50, 'inout'], [at(16), 0, 'linear'], [at(20), 0, 'inout'], [at(22), -50, 'linear'], [1, -50]];
      d.shot(0, 1, 0, end, { zoom: [[0, 1.02]], p: { saturation: -25 }, at: 0.5 });
      d.shot(1, 2, from, length, { zoom: [[0, 1.02]], at: 0.5, mask: { type: 'linear', x: 50, y: 0, w: 100, h: 50, rotation: 90, feather: 0 }, line: { axis: 'x', keys: line } });
      d.shape(2, 'rect', from, length, { w: 0.7, h: 101, color: '#ffffff', move: { x: line } });
      d.text(3, d.words.antes, 0, b * 8, { ...label, y: -36, anim: ['down', 0.3], end: ['fade', 0.2] });
      d.text(3, d.words.depois, b * 9.4, b * 5, { ...label, y: -36, box: { color: '#e0742c', opacity: 100, pad: 40, radius: 8 }, anim: ['pop', 0.3], end: ['fade', 0.2] });
      d.text(3, d.words.antes, b * 16, b * 4.2, { ...label, x: -25, y: -36, anim: ['fade', 0.2], end: ['fade', 0.2] });
      d.text(4, d.words.depois, b * 16, b * 4.2, { ...label, x: 25, y: -36, box: { color: '#e0742c', opacity: 100, pad: 40, radius: 8 }, anim: ['fade', 0.2], end: ['fade', 0.2] });
      d.music('let-the-games-begin', 20.729, end, 75); d.fx('riser-2s-strong', from - 1.9, 45); d.fx('whoosh-big-swipe', from, 70); d.fx('magic-sparkles', b * 10, 35); d.fx('swish-medium', b * 14, 45); d.fx('swish-medium', b * 20, 45); return end;
    } },
  { id: 'podcast', cover: 0.1, group: 'vertical', name: 'Corte de podcast', about: 'Duas pessoas, uma em cima da outra, com a fala no meio', ratio: '9:16', background: '#101114', scenes: ['pessoa1', 'pessoa2'],
    hint: 'O som dos vídeos fica ligado. Depois, use Legendas para trocar o texto do meio pela fala.', words: [['tema', 'Tema', 'O conselho que ninguém dá'], ['n1', 'Nome de cima', 'Rafael'], ['n2', 'Nome de baixo', 'Bianca'], ['f1', 'Fala 1', 'eu demorei anos para entender'], ['f2', 'Fala 2', 'que começar pequeno'], ['f3', 'Fala 3', 'é melhor do que esperar'], ['f4', 'Fala 4', 'a hora perfeita chegar']],
    build(d) {
      const end = 12.8; const said = { font: 'Barlow', size: 4.4, width: 88, line: 106, stroke: { color: '#000000', width: 14 }, mark: { mode: 'color', color: '#ffd23f' } };
      d.shot(1, 1, 0, end, { cell: [0, 0, 1, 0.497], zoom: [[0, 1, 'linear'], [1, 1.08]], sound: true }); d.shot(2, 2, 0, end, { cell: [0, 0.503, 1, 0.497], zoom: [[0, 1.08, 'linear'], [1, 1]], sound: true });
      d.text(3, d.words.tema, 0, end, { size: 2.9, y: -42, width: 84, color: '#111111', box: { color: '#ffd23f', opacity: 100, pad: 40, radius: 14 }, anim: ['down', 0.35] });
      const name = { size: 2.1, box: { color: '#000000', opacity: 60, pad: 45, radius: 8 }, x: -32 };
      d.text(4, d.words.n1, 0.4, 5, { ...name, y: -8.5, anim: ['left', 0.3], end: ['fade', 0.3] }); d.text(5, d.words.n2, 0.4, 5, { ...name, y: 45, anim: ['left', 0.3], end: ['fade', 0.3] });
      [0, 1, 2, 3].forEach(i => d.text(6, d.words[`f${i + 1}`], 0.3 + i * 3.1, 3, { ...said }));
      d.music('natural-vibes', 8.405, end, 12); return end;
    } },

  { id: 'abertura', cover: 0.75, group: 'youtube', name: 'Abertura de canal', about: 'Sete segundos: imagens em colunas e o nome batendo', ratio: '16:9', background: '#0c0d10', scenes: ['estrada', 'montanha', 'noite', 'cidade'],
    words: [['nome', 'Nome do canal', 'NOME DO CANAL'], ['frase', 'Frase', 'vídeo novo toda semana']],
    build(d) {
      const b = 0.3997; const end = b * 18;
      [0, 1, 2].forEach(i => { const start = b * i * 2; d.shot(i + 1, i + 1, start, b * 8 - start, { cell: [i / 3 + 0.002, 0, 1 / 3 - 0.004, 1], zoom: [[0, 1.3, 'out'], [0.3, 1.04, 'linear'], [1, 1.1]], animIn: { id: i % 2 ? 'down' : 'up', d: 0.28 } }); d.fx('whoosh-medium-medium', Math.max(0, start - 0.1), 45); });
      d.shot(4, 4, b * 8, b * 10, { zoom: PUNCH, filter: { id: 'drama', amount: 70 }, p: { brightness: -22, blur: 6 } });
      d.text(6, d.words.nome, b * 8, b * 10, { font: 'Anton', bold: false, size: 23, upper: true, width: 92, line: 100, y: -4, move: { scale: [[0, 170, 'out'], [0.07, 100, 'linear'], [1, 106]], opacity: [[0, 0, 'out'], [0.05, 100]] }, end: ['fade', 0.35] });
      d.shape(5, 'rect', b * 9, b * 9, { y: 14, w: 70, h: 1.1, color: '#ff5a36', anim: ['left', 0.35], end: ['fade', 0.35] });
      d.text(7, d.words.frase, b * 10, b * 8, { size: 4.6, spacing: 14, y: 21, bold: false, anim: ['words', 0.6], end: ['fade', 0.35] });
      d.shape(8, 'rect', b * 8, 0.2, { w: wide, h: 100, color: '#ffffff', move: { opacity: [[0, 80, 'linear'], [1, 0]] } });
      d.music('aerobics-synth-wave', 11.347, end, 85); d.fx('boom-drop-strong', b * 8, 85); return end;
    } },
  { id: 'tutorial', cover: 0.12, group: 'youtube', name: 'Tutorial passo a passo', about: 'A tela em destaque e o passo escrito embaixo', ratio: '16:9', background: '#152238', scenes: ['pessoa1', 'tela', 'tela', 'tela'],
    hint: 'O primeiro é você apresentando; os outros três são gravações de tela.', words: [['titulo', 'Título', 'Como fazer em 3 passos'], ['p1', 'Passo 1', 'Abra o programa'], ['p2', 'Passo 2', 'Escolha o arquivo'], ['p3', 'Passo 3', 'Clique em salvar'], ['fim', 'Texto do fim', 'Pronto! Ficou alguma dúvida?']],
    build(d) {
      const b = 0.5; const end = b * 36;
      d.shot(1, 1, 0, b * 6, { cell: [0.5, 0, 0.5, 1], zoom: IN, sound: true });
      d.shape(2, 'rect', 0, b * 6, { x: -25, w: wide / 2, h: 100, color: '#152238' }); d.shape(3, 'rect', 0, b * 6, { x: -42, y: -22, w: 14, h: 1.2, color: '#ffb02e', anim: ['left', 0.4] });
      d.text(4, d.words.titulo, 0, b * 6, { font: 'DM Serif Display', bold: false, size: 11.5, x: -24, width: 42, line: 108, block: true, align: 'left', anim: ['up', 0.45] });
      [1, 2, 3].forEach(i => {
        const start = b * (6 + (i - 1) * 8); const length = b * 8; const cell = [0.09, 0.055, 0.82, 0.75];
        d.shape(1, 'rect', start, length, { y: -7, w: wide * 0.836, h: 77.8, color: '#ffffff', p: { opacity: 14 }, anim: ['up', 0.35] });
        d.shot(2, i + 1, start, length, { cell, zoom: [[0, 1, 'linear'], [0.3, 1, 'inout'], [0.5, 1.28, 'linear'], [1, 1.3]], animIn: { id: 'up', d: 0.35 }, sound: true, at: 0.2 * i });
        d.shape(3, 'circle', start, length, { x: -37.5, y: 40.5, w: 10, h: 10, color: '#ffb02e', anim: ['pop', 0.35] }); d.text(4, String(i), start, length, { size: 6.4, color: '#152238', x: -37.5, y: 40.5, anim: ['pop', 0.35] });
        d.text(5, d.words[`p${i}`], start + 0.15, length - 0.15, { size: 6, x: 6, y: 40.5, width: 78, block: true, align: 'left', anim: ['words', 0.5] }); d.fx('notification-message-in-clear', start, 40);
      });
      d.shot(1, 1, b * 30, b * 6, { zoom: IN, at: 0.85, sound: true, p: { brightness: -30, blur: 10 } }); d.text(4, d.words.fim, b * 30, b * 6, { font: 'DM Serif Display', bold: false, size: 10, width: 90, y: 30, shadow: shadow(70, 40), anim: ['up', 0.4] });
      d.music('inspiration', 2.323, end, 24); return end;
    } },
  { id: 'gameplay', cover: 0.12, group: 'youtube', name: 'Gameplay com webcam', about: 'O jogo na tela toda, você no canto e as reações na tela', ratio: '16:9', scenes: ['jogo', 'pessoa2', 'jogo', 'jogo'],
    hint: 'O segundo vídeo é a webcam. Os outros são trechos do jogo.', words: [['titulo', 'Título', 'ZERANDO SEM MORRER'], ['cena', 'Reação', 'QUASE!'], ['fim', 'Texto do fim', 'CONSEGUIMOS?']],
    build(d) {
      const b = 0.3529; const end = b * 40; const ink = { font: 'Anton', bold: false, upper: true, stroke: { color: '#160b2c', width: 12 } };
      d.shot(0, 1, 0, b * 16, { zoom: [[0, 1.2, 'out'], [0.12, 1.02, 'linear'], [1, 1.06]], sound: true, at: 0.1 });
      d.shot(0, 3, b * 16, b * 12, { zoom: [[0, 1.05, 'linear'], [0.33, 1.08, 'out'], [0.4, 1.6, 'linear'], [0.72, 1.65, 'inout'], [0.8, 1.05]], sound: true, at: 0.5, transition: { id: 'glitch', d: 0.35 }, move: { y: [[0, 0, 'linear'], [0.33, 0, 'out'], [0.4, -12, 'linear'], [0.72, -12, 'inout'], [0.8, 0]], x: [[0, 0, 'linear'], [0.33, 0, 'out'], [0.4, 14, 'linear'], [0.72, 14, 'inout'], [0.8, 0]] } });
      d.shot(0, 4, b * 28, b * 12, { zoom: IN, sound: true, at: 0.9, transition: { id: 'glitch', d: 0.35 } });
      d.shape(1, 'rect', b * 4, end - b * 4, { x: 36, y: 31, w: 43.6, h: 31.4, color: '#38e0a4', anim: ['right', 0.35] }); d.shot(2, 2, b * 4, end - b * 4, { cell: [0.74, 0.665, 0.24, 0.29], zoom: [[0, 1.05]], sound: true, animIn: { id: 'right', d: 0.35 } });
      d.text(3, d.words.titulo, 0, b * 12, { ...ink, size: 17, width: 92, color: '#ffffff', y: -6, anim: ['zoom', 0.25], end: ['up', 0.25] });
      d.text(3, d.words.cena, b * 20.5, b * 5, { ...ink, size: 15, color: '#ffd23f', x: -20, y: -26, anim: ['pop', 0.25], end: ['fade', 0.2], loop: 'shake' });
      d.text(3, d.words.fim, b * 30, b * 10, { ...ink, size: 14, color: '#38e0a4', x: -14, y: -28, anim: ['bounce', 0.6] });
      d.music('action-techno', 22.915, end, 28); d.fx('digital-glitch-clear', b * 16 - 0.15, 50); d.fx('digital-glitch-clear', b * 28 - 0.15, 50); d.fx('boom-hit-medium', 0, 70); d.fx('level-up', b * 30, 50); return end;
    } },
  { id: 'encerramento', cover: 0.5, group: 'youtube', name: 'Tela final', about: 'Dezesseis segundos com lugar para dois vídeos e a inscrição', ratio: '16:9', background: '#14202b', scenes: ['floresta', 'montanha', 'praia'],
    hint: 'No YouTube, ponha os elementos da tela final em cima destes espaços.', words: [['titulo', 'Título', 'Obrigado por assistir'], ['v1', 'Rótulo 1', 'Próximo vídeo'], ['v2', 'Rótulo 2', 'Recomendado para você'], ['inscreva', 'Inscrição', 'Inscreva-se']],
    build(d) {
      const b = 0.5; const end = b * 32; const cells = [[0.31, 0.34, 0.31, 0.31], [0.65, 0.34, 0.31, 0.31]];
      d.shot(0, 1, 0, end, { zoom: [[0, 1.06, 'linear'], [1, 1.2]], p: { blur: 26, brightness: -26 } });
      d.text(1, d.words.titulo, 0, end, { font: 'DM Serif Display', bold: false, size: 12, y: -31, width: 90, anim: ['up', 0.5] });
      cells.forEach(([x, y, w, h], i) => {
        const start = b * (2 + i * 2); const spot = { x: (x + w / 2 - 0.5) * 100, y: (y + h / 2 - 0.5) * 100 };
        d.shape(2 + i * 3, 'rect', start, end - start, { ...spot, w: (w + 0.012) * wide, h: h * 100 + 2.1, color: '#ffffff', anim: ['up', 0.4] });
        d.shot(3 + i * 3, i + 2, start, end - start, { cell: cells[i], zoom: [[0, 1, 'linear'], [1, 1.12]], animIn: { id: 'up', d: 0.4 } });
        d.text(4 + i * 3, d.words[`v${i + 1}`], start + 0.2, end - start - 0.2, { size: 4.2, width: 31, x: spot.x, y: 21.5, anim: ['fade', 0.4] });
      });
      d.shape(8, 'circle', b, end - b, { x: -34, y: -0.5, w: 34, h: 34, color: '#ffffff', anim: ['pop', 0.45] }); d.shape(9, 'circle', b, end - b, { x: -34, y: -0.5, w: 31, h: 31, color: '#e5263b', anim: ['pop', 0.45] });
      d.text(10, d.words.inscreva, b * 1.5, end - b * 1.5, { size: 4.6, width: 26, x: -34, y: 21.5, anim: ['fade', 0.4] }); d.shape(11, 'triangle', b, end - b, { x: -33.6, y: -0.5, w: 12, h: 12, color: '#ffffff', p: { rotation: 90 }, anim: ['pop', 0.45] });
      d.music('motions', 34.225, end, 70); d.fx('pop-up', b, 45); return end;
    } },

  { id: 'viagem', cover: 0.12, group: 'pessoal', name: 'Viagem no ritmo', about: 'Oito lugares, trocando na batida, com o nome no começo', ratio: '16:9', scenes: ['montanha', 'praia', 'baloes', 'floresta', 'cafe', 'estrada', 'cidade', 'noite'],
    words: [['lugar', 'Lugar', 'Serra e mar'], ['data', 'Data', 'julho de 2026'], ['fim', 'Texto do fim', 'A gente volta.']],
    build(d) {
      const b = 0.5; const end = b * 40; const plan = [[1, 0, 8], [2, 8, 4], [3, 12, 4], [4, 16, 4], [6, 24, 4], [7, 28, 4], [8, 32, 8]];
      const join = ['', 'whipL', 'zoomIn', 'whipR', 'whipL', 'zoomIn', 'fade'];
      plan.forEach(([n, from, beats], i) => { if (n === 6) return; d.shot(0, n, from * b, beats * b, { zoom: i % 2 ? OUT : IN, transition: i ? { id: join[i], d: i === 6 ? 1 : 0.4 } : undefined }); if (i) d.fx('whoosh-slow-medium', from * b - 0.35, 28); });
      d.shot(0, 6, 20 * b, 8 * b, { zoom: IN, transition: { id: 'fade', d: 0.3 } });
      // Three at the same time, one entering at each beat.
      [5, 3, 2].forEach((n, i) => d.shot(1 + i, n, (20 + i) * b, (4 - i) * b, { cell: [i / 3 + 0.0015, 0, 1 / 3 - 0.003, 1], at: 0.8, zoom: PUNCH, animIn: { id: i % 2 ? 'down' : 'up', d: 0.22 } }));
      d.adjust(4, 0, end, { filter: { id: 'verao', amount: 40 }, p: { vignette: 22 } });
      d.text(5, d.words.lugar, b, b * 7, { font: 'DM Serif Display', bold: false, size: 21, width: 94, y: -3, shadow: shadow(35, 40), anim: ['blur', 0.8], end: ['fade', 0.4] });
      d.text(6, d.words.data, b * 2, b * 6, { size: 4.4, bold: false, spacing: 30, y: 14, anim: ['fade', 0.6], end: ['fade', 0.4], shadow: shadow(50, 30) });
      d.text(5, d.words.fim, b * 34, b * 6, { font: 'Caveat', size: 15, shadow: shadow(50, 30), anim: ['type', 0.9], end: ['fade', 0.6] });
      d.music('inspiration', 46.323, end, 85); return end;
    } },
  { id: 'retrospectiva', cover: 0.07, group: 'pessoal', name: 'Retrospectiva do ano', about: 'Oito lembranças com data, devagar, como um filme', ratio: '16:9', background: '#0e0d0c', scenes: ['noite', 'praia', 'pessoa2', 'cafe', 'baloes', 'montanha', 'estrada', 'cidade'],
    words: [['ano', 'Ano', '2026'], ['titulo', 'Título', 'o que ficou'], ['m1', 'Lembrança 1', 'janeiro'], ['m2', 'Lembrança 2', 'março'], ['m3', 'Lembrança 3', 'maio'], ['m4', 'Lembrança 4', 'junho'], ['m5', 'Lembrança 5', 'agosto'], ['m6', 'Lembrança 6', 'outubro'], ['m7', 'Lembrança 7', 'dezembro'], ['fim', 'Texto do fim', 'que venha o próximo']],
    build(d) {
      const b = 0.6; const step = b * 4; const end = step * 9;
      for (let i = 0; i < 8; i += 1) { const length = i === 7 ? step * 2 : step; d.shot(0, i + 1, i * step, length, { zoom: i % 2 ? OUT : IN, transition: i ? { id: i === 7 ? 'black' : 'fade', d: 0.8 } : undefined, p: i ? {} : { brightness: -14 } }); }
      d.adjust(1, 0, end, { filter: { id: 'vintage', amount: 50 }, p: { grain: 22, vignette: 34 } });
      [-1, 1].forEach((side, i) => d.shape(2 + i, 'rect', 0, end, { y: side * 45, w: wide, h: 11, color: '#000000' }));
      d.text(4, d.words.ano, 0.2, step - 0.2, { font: 'DM Serif Display', bold: false, size: 34, y: -4, anim: ['blur', 0.9], end: ['fade', 0.4] }); d.text(5, d.words.titulo, 0.9, step - 0.9, { size: 4.6, bold: false, spacing: 26, y: 20, anim: ['fade', 0.6], end: ['fade', 0.4] });
      for (let i = 1; i < 8; i += 1) d.text(4, d.words[`m${i}`], i * step + 0.3, step - 0.6, { font: 'DM Serif Display', bold: false, size: 7.5, y: 28, shadow: shadow(60, 30), anim: ['up', 0.5], end: ['fade', 0.3] });
      d.text(4, d.words.fim, step * 8, step, { font: 'DM Serif Display', bold: false, size: 14, shadow: shadow(80, 40), anim: ['blur', 0.8], end: ['fade', 0.7] });
      d.shape(6, 'rect', end - 1, 1, { w: wide, h: 100, color: '#000000', move: { opacity: [[0, 0, 'linear'], [1, 100]] } });
      d.music('hopeful', 34.469, end, 85); return end;
    } },
  { id: 'produto', cover: 0.8, group: 'pessoal', name: 'Apresentar um produto', about: 'O produto grande, três qualidades e o preço', ratio: '4:5', background: '#f3e6da', scenes: ['produto', 'cafe', 'produto'],
    words: [['nome', 'Produto', 'Óleo de manhã'], ['q1', 'Qualidade 1', 'Feito à mão'], ['q2', 'Qualidade 2', 'Sem corantes'], ['q3', 'Qualidade 3', 'Entrega em 2 dias'], ['preco', 'Preço', 'R$ 89'], ['chamada', 'Chamada', 'Peça pelo link']],
    build(d) {
      const b = 0.5455; const end = b * 26; const ink = '#3a1f17'; const w = 80;
      d.shot(0, 1, 0, b * 8, { zoom: [[0, 1.3, 'out'], [0.5, 1.04, 'linear'], [1, 1.08]] });
      d.text(3, d.words.nome, b, b * 7, { font: 'DM Serif Display', bold: false, size: 10.5, color: ink, width: 90, y: -39, anim: ['up', 0.5], end: ['fade', 0.2] });
      d.shot(1, 2, b * 8, b * 9, { cell: [0, 0, 0.5, 1], zoom: IN, animIn: { id: 'left', d: 0.35 } }); d.shape(2, 'rect', b * 8, b * 9, { x: 25, w: w / 2 + 0.5, h: 100, color: '#f3e6da', anim: ['right', 0.35] });
      [1, 2, 3].forEach(i => { const start = b * (7 + i * 2); const y = -28 + (i - 1) * 28; d.shape(2 + i * 2, 'rect', start, b * 17 - start, { x: 25, y: y + 9, w: 26, h: 0.35, color: '#c97a5f', anim: ['left', 0.35] }); d.text(3 + i * 2, d.words[`q${i}`], start, b * 17 - start, { font: 'DM Serif Display', bold: false, size: 6.2, color: ink, x: 25, y, width: 40, line: 104, anim: ['up', 0.35] }); d.fx('mouth-pop', start, 40); });
      d.shot(0, 3, b * 8, b * 18, { zoom: [[0, 1.3, 'linear'], [0.5, 1.3, 'out'], [0.62, 1.02, 'linear'], [1, 1.08]], at: 0.8 });
      d.text(10, d.words.preco, b * 18, b * 8, { font: 'Anton', bold: false, size: 15, color: ink, y: -38, anim: ['pop', 0.4] });
      d.text(11, d.words.chamada, b * 19, b * 7, { size: 4.6, color: '#ffffff', y: 41, box: { color: ink, opacity: 100, pad: 55, radius: 100 }, anim: ['up', 0.35], loop: 'pulse' });
      d.music('xenocity-sleight-of-hand', 40.188, end, 70); d.fx('whoosh-medium-medium', b * 8 - 0.2, 40); d.fx('money-register', b * 18, 45); return end;
    } },
  { id: 'promocao', cover: 0.35, group: 'pessoal', name: 'Promoção', about: 'Desconto grande, produto e prazo, para postar no feed', ratio: '1:1', background: '#f6c945', scenes: ['produto', 'produto'],
    words: [['aviso', 'Aviso', 'SÓ HOJE'], ['desconto', 'Desconto', '50% OFF'], ['antes', 'Preço antigo', 'R$ 299'], ['preco', 'Preço novo', 'R$ 149'], ['chamada', 'Chamada', 'Corre no link da bio']],
    build(d) {
      const b = 0.4651; const end = b * 24; const ink = '#171310'; const red = '#d8232f';
      d.shape(1, 'rect', 0, b * 4, { w: 101, h: 101, color: red }); d.text(4, d.words.aviso, 0, b * 4, { font: 'Anton', bold: false, size: 30, width: 96, upper: true, anim: ['zoom', 0.2], loop: 'shake' });
      d.shot(0, 1, 0, b * 14, { zoom: [[0, 1.4, 'linear'], [0.285, 1.4, 'out'], [0.36, 1.02, 'linear'], [1, 1.1]] });
      d.shape(2, 'rect', b * 4, b * 10, { y: -36, w: 101, h: 30, color: ink, anim: ['down', 0.25] }); d.text(5, d.words.desconto, b * 5, b * 9, { font: 'Anton', bold: false, size: 23, color: '#f6c945', width: 98, y: -36, anim: ['pop', 0.3] });
      d.shot(3, 2, b * 14, b * 10, { cell: [0, 0, 0.52, 1], zoom: PUNCH, animIn: { id: 'left', d: 0.25 } }); d.shape(6, 'rect', b * 14, b * 10, { x: 26, w: 48.5, h: 101, color: '#f6c945', anim: ['right', 0.25] });
      d.text(7, d.words.antes, b * 15, b * 9, { size: 7.5, color: ink, x: 26, y: -27, anim: ['fade', 0.2] }); d.shape(8, 'rect', b * 16, b * 8, { x: 26, y: -27, w: 32, h: 1.1, color: red, p: { rotation: -6 }, anim: ['left', 0.25] });
      d.text(9, d.words.preco, b * 17, b * 7, { font: 'Anton', bold: false, size: 18, color: red, x: 26, y: -5, width: 46, anim: ['pop', 0.3], loop: 'pulse' });
      d.text(10, d.words.chamada, b * 18, b * 6, { size: 5, x: 26, y: 28, width: 38, box: { color: ink, opacity: 100, pad: 40, radius: 14 }, anim: ['up', 0.3] });
      d.music('new-factory-129bpm', 44.135, end, 80); d.fx('air-horn', 0, 28); d.fx('boom-hit-strong', b * 4, 75); d.fx('whoosh-big-swipe', b * 14 - 0.15, 45); d.fx('money-register', b * 17, 45); return end;
    } },
];
export const templateOf = id => TEMPLATES.find(item => item.id === id);

/** How many files a template takes and how long each one shows, in seconds. */
export function slotsOf(template) {
  const found = new Map();
  for (const { slot, out } of draft(template).clips.filter(clip => clip.slot)) {
    const span = slot.curve ? out / durationOf({ in: 0, out: 1, curve: slot.curve.map(([p, v]) => ({ p, v })) }) : out;
    found.set(slot.n, Math.max(found.get(slot.n) || 0, span));
  }
  return template.scenes.map((scene, index) => ({ n: index + 1, scene, seconds: found.get(index + 1) || 0 }));
}
/** Song and sounds of a template, by their file in the library. */
export const soundsOf = template => [...new Set(draft(template).clips.map(clip => clip.file).filter(Boolean))];
export const lengthOf = template => draft(template).end;

function draft(template, words = {}, options = {}) {
  const board = desk(Object.fromEntries(template.words.map(([id, , example]) => [id, words[id] ?? example])), Object.fromEntries((template.options || []).map(([id, , value]) => [id, options[id] ?? value])));
  const end = template.build(board);
  // A sound that is longer than what is left ends with the picture.
  const clips = board.clips.map(clip => (clip.type === 'audio' && clip.start + clip.out - clip.in > end + 0.01 ? { ...clip, out: clip.in + end - clip.start, fadeOut: 0.3 } : clip));
  return { clips, end };
}

/**
 * The project of a template. `pictures[n]` is the file of each slot and `sounds[file]` the ones of
 * the library; a sound that is not there is left out.
 */
export function assemble(template, { name, words, options, pictures, sounds = {}, own = [], canvas = {} }) {
  const project = createProject(name, { ...canvas, ratio: template.ratio, background: template.background || '#000000' });
  const frame = frameSize(project.canvas); const set = uid();
  const drafted = draft(template, words, options).clips.filter(clip => !clip.file || sounds[clip.file]);
  const [main] = project.tracks;
  const track = (kind, extra) => ({ id: uid(), kind, locked: false, hidden: false, muted: false, ...extra });
  const layers = [...new Set(drafted.map(clip => clip.layer))];
  const visual = layers.filter(layer => typeof layer === 'number' && layer > 0).sort((a, b) => a - b).map(layer => [layer, track('visual')]);
  const audio = layers.filter(layer => typeof layer === 'string').sort().map(layer => [layer, track('audio')]);
  const place = new Map([[0, main], ...visual, ...audio]);
  const clips = drafted.map(({ layer, file, ...clip }) => {
    const ready = { ...clip, track: place.get(layer).id };
    if (file) return { ...ready, mediaId: sounds[file].id, name: sounds[file].name };
    if (!clip.slot) return ready;
    return fillSlot({ ...ready, slot: { ...clip.slot, set, own: own.includes(clip.slot.n) || undefined } }, pictures[clip.slot.n], frame);
  });
  return { ...project, tracks: [main, ...[...visual, ...audio].map(([, item]) => item)], clips };
}
