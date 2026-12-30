// Claude edits in the program (only when the person turned it on). The Rust side receives the
// requests (claude.rs); here each one becomes the same edit the person would do, with undo.
import { engine, errorText } from '../api.js';
import { lab } from '../lab.js';
import TOOLS from '../core/claudeTools.json';
import { ANIMATIONS, BLENDS, CAPTION_STYLES, EASINGS, EFFECTS, FILTERS, FORMATS, LOOPS, MASKS, PARAMS, SHAPES, TEXT_ANIMATIONS, TEXT_STYLES, TRANSITIONS } from '../core/catalog.js';
import { Refused, changeClips, checkInput, clipOf, describeClip, describeProject, dress, localFile, setKeyframes } from '../core/claude.js';
import * as P from '../core/project.js';
import { MUSIC, SOUNDS } from '../core/sounds.js';
import { clamp, endOf } from '../core/time.js';
import { addToLine, encoders, getLine } from './exportJobs.js';
import { adjustment, joints, longest, newShape, newSticker, newText } from './payload.js';
import { getSettings, onSettings, setSettings } from './settings.js';
import { soundsOf } from './Sounds.jsx';
import * as S from './store.js';
import * as Tools from './tools.js';
import { getLanguage, t } from './text.js';

const refuse = text => { throw new Refused(text); };
const seconds = value => Math.round(value * 100) / 100;

/** Do the change; if nothing changed, say so instead of pretending. */
function edit(change, options) {
  const before = S.getState().project;
  S.edit(change, options);
  if (S.getState().project === before) refuse('Nothing changed. The track may be locked, or the project was already like that.');
}
const after = ids => ({ result: { clips: ids.map(id => P.clipById(S.getState().project, id)).filter(Boolean).map(clip => describeClip(S.getState().project, clip)) } });
/** Clips that enter and stay selected, so that the person sees where. */
function enter(clip, at, trackId = null) { S.insert([clip], { time: at ?? S.now(), trackId }); return after([clip.id]); }
const layerOf = project => project.tracks.find(track => track.kind === 'visual' && !track.main && !track.locked)?.id || 'new';

const named = list => list.map(([id, name, use]) => ({ id: id || 'none', name: t(name), ...(typeof use === 'string' && { use: t(use) }) }));
const OPTIONS = {
  params: () => [...Object.entries(PARAMS).map(([id, [normal, min, max]]) => ({ id, normal, min, max })), { id: 'fx.<effect id>', normal: 60, min: 0, max: 100 }],
  filters: () => named(FILTERS), effects: () => named(EFFECTS), transitions: () => named(TRANSITIONS.map(([id, name]) => [id, name])), animations: () => named(ANIMATIONS), text_animations: () => named(TEXT_ANIMATIONS), loops: () => named(LOOPS.slice(1)),
  text_styles: () => named(TEXT_STYLES), caption_styles: () => named(CAPTION_STYLES), shapes: () => named(SHAPES), masks: () => named(MASKS), blends: () => named(BLENDS), formats: () => named(FORMATS), easings: () => named(EASINGS),
  music: () => MUSIC.map(([id, group, name, author, length]) => ({ id, group, name, author, seconds: length })),
  sounds: () => SOUNDS.map(([id, group, names, , length]) => ({ id, group, name: names[1], names: names.join(' / '), seconds: length })),
};

/** A place in the Edit Master folder of Videos that no file uses. */
const reserved = new Set();
async function place(name, extension) {
  const { path } = await engine('claude_place', { name, extension, taken: [...reserved] });
  reserved.add(path);
  return path;
}

async function frame(time) {
  const { project, media } = S.getState();
  const end = P.projectEnd(project);
  if (!end) refuse('The timeline is empty.');
  const { FrameMaker } = await import('../engine/exporter.js');
  const cutout = project.clips.some(clip => clip.cutout || clip.inner?.clips.some(inner => inner.cutout)) ? await (await import('../engine/vision.js')).exactCutout() : null;
  const { width, height } = P.frameSize(project.canvas, 540);
  const maker = new FrameMaker(project, media, width, height, { cutout });
  try {
    const moment = clamp(time ?? S.now(), 0, Math.max(0, end - 0.002));
    const pixels = await maker.pixels(moment);
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, width * height * 4), width, height), 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer());
    let text = ''; for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
    return { picture: btoa(text), result: `Frame at ${seconds(moment)} s, ${width}x${height}.` };
  } finally { maker.close(); }
}

const canvasOf = ({ format, height, fps, background, blur_background: blur }) => Object.fromEntries(Object.entries({ ratio: format, height, fps, background, blurBackground: blur }).filter(([, value]) => value !== undefined));

/** One function for each tool of claudeTools.json. */
const WORK = {
  get_project() {
    const { project, media, selection, tasks, filePath, nest } = S.getState();
    return { result: { ...describeProject(project, media), playhead: seconds(S.now()), selected: selection, saved: !S.isDirty(), file: filePath || undefined, inside_compound_clip: nest.length > 0 || undefined,
      running: tasks.map(task => ({ task: task.label, percent: Math.round(task.share * 100) })), exports: getLine().map(job => ({ name: job.name, path: job.path, state: job.state, percent: Math.round(job.share * 100), problem: job.problem })) } };
  },
  list_options({ kind, search }) {
    const words = (search || '').toLowerCase().split(/\s+/).filter(Boolean);
    return { result: OPTIONS[kind]().filter(item => words.every(word => JSON.stringify(item).toLowerCase().includes(word))) };
  },
  see_frame: ({ time }) => frame(time),
  new_project(input) {
    if (S.isDirty()) refuse('The open project has changes that were not saved. Save it with save_project, or ask the person what to do.');
    S.newProject(canvasOf(input), input.name ? project => ({ ...project, name: input.name.slice(0, 120) }) : null);
    return WORK.get_project();
  },
  set_format(input) {
    if (input.background && !/^#[0-9a-f]{6}$/i.test(input.background)) refuse('background must be a colour like #000000.');
    edit(project => ({ ...project, name: input.name?.slice(0, 120) || project.name, canvas: { ...project.canvas, ...canvasOf(input) } }));
    return { result: { ...S.getState().project.canvas, name: S.getState().project.name } };
  },
  async import_media({ paths }) {
    const wanted = paths.map(localFile);
    const items = await S.importPaths(wanted);
    // What could not be read does not stay in the library of the person.
    const broken = S.getState().media.filter(item => item.problem && wanted.includes(item.path));
    if (broken.length) S.setState(s => ({ media: s.media.filter(item => !broken.includes(item)) }));
    if (!items.length) refuse(`None of the files could be imported. ${broken.map(item => t(item.problem)).join(' ') || 'Check the paths and that they are video, sound or picture files.'}`);
    return { result: { media: items.map(item => ({ id: item.id, name: item.name, type: item.type, seconds: item.duration || undefined, size: item.width ? `${item.width}x${item.height}` : undefined })), ...(items.length < wanted.length && { not_imported: wanted.length - items.length }) } };
  },
  add_media({ media_id: id, at, from, to, layer }) {
    const item = S.mediaOf(id);
    if (!item || item.missing) refuse(`There is no media "${id}". Import it first or call get_project.`);
    let clip = P.clipFromMedia(item);
    if (item.type === 'image' && !(item.duration > 0)) clip.out = to !== undefined ? Math.max(0.1, to - (from || 0)) : getSettings().editor.stillSeconds;
    else {
      const [first, last] = [clamp(from ?? 0, 0, item.duration), clamp(to ?? item.duration, 0, item.duration)];
      if (last - first < 0.04) refuse(`"to" must come after "from"; the file lasts ${seconds(item.duration)} s.`);
      clip = { ...clip, in: first, out: last };
    }
    const { project } = S.getState(); const main = !layer && item.type !== 'audio';
    return enter(clip, at ?? (main ? P.clipsOn(project, P.mainTrack(project).id).reduce((end, other) => Math.max(end, endOf(other)), 0) : undefined), layer && !main && item.type !== 'audio' ? layerOf(project) : null);
  },
  async add_sound({ id, at, volume }) {
    if (!S.getState().sounds) await S.loadSounds();
    const folder = S.getState().sounds?.folder;
    const file = `${id}.ogg`;
    const sound = folder && [...soundsOf('music', folder), ...soundsOf('effects', folder)].find(item => item.path.endsWith(`/${file}`) || item.path.endsWith(`\\${file}`));
    if (!sound) refuse(`There is no sound "${id}". See list_options kind "music" or "sounds".`);
    const item = await S.importSound(sound);
    if (!item) refuse('The sound could not be opened.');
    S.insertMedia([item], { time: at ?? S.now() }, sound.music);
    const [clip] = S.selectedClips();
    if (volume !== undefined) S.edit(project => P.setParams(project, [clip.id], { volume }));
    return after([clip.id]);
  },
  add_text({ content, at, seconds: length, style = 'simples', color, params }) {
    if (!TEXT_STYLES.some(item => item[0] === style)) refuse(`Unknown style "${style}". See list_options kind "text_styles".`);
    const clip = newText(style);
    return enter(dress({ ...clip, name: content, text: { ...clip.text, content } }, { seconds: length, color, params }), at);
  },
  add_element({ kind, value, at, seconds: length, color, params }) {
    if (kind === 'shape' && !SHAPES.some(item => item[0] === value)) refuse(`Unknown shape "${value}". See list_options kind "shapes".`);
    if (kind === 'emoji' && !(value && [...value].length <= 8)) refuse('value must be one emoji.');
    const clip = kind === 'shape' ? newShape(value) : kind === 'emoji' ? newSticker(value) : adjustment();
    return enter(dress(clip, { seconds: length, color, params }), at);
  },
  change_clips(input) { edit(project => changeClips(project, input, S.now())); S.select(input.ids); return after(input.ids); },
  set_keyframes(input) { edit(project => setKeyframes(project, input)); S.select([input.id]); return after([input.id]); },
  split_clip({ time, id }) {
    if (id) clipOf(S.getState().project, id);
    const known = new Set(S.getState().project.clips.map(clip => clip.id));
    edit(project => P.splitAt(project, time, id ? [id] : project.clips.map(clip => clip.id)));
    return after(S.getState().project.clips.filter(clip => !known.has(clip.id) || (time - 0.05 < endOf(clip) && time + 0.05 > endOf(clip))).map(clip => clip.id));
  },
  trim_clip({ id, edge, time }) {
    const clip = clipOf(S.getState().project, id);
    edit(project => P.trimClip(project, id, edge, time, P.sourceLimit(clip, S.mediaOf(clip.mediaId))));
    return after([id]);
  },
  move_clip({ id, start, track_id: track }) {
    const clip = clipOf(S.getState().project, id);
    if (track && !S.getState().project.tracks.some(item => item.id === track)) refuse(`There is no track "${track}".`);
    edit(project => P.moveClips(project, [id], start - clip.start, track || null));
    return after([id]);
  },
  delete_clips({ ids, close_gap: ripple }) {
    ids.forEach(id => clipOf(S.getState().project, id));
    edit(project => P.removeClips(project, ids, { ripple: Boolean(ripple) }), { select: [] });
    return { result: `${ids.length} clip(s) removed. The timeline now has ${seconds(P.projectEnd(S.getState().project))} s.` };
  },
  set_transition({ id, transition, seconds: length, all }) {
    const { project } = S.getState();
    if (transition && !TRANSITIONS.some(item => item[0] === transition)) refuse(`Unknown transition "${transition}". See list_options kind "transitions".`);
    const places = joints(project);
    const targets = all ? places : places.filter(clip => clip.id === id);
    if (!targets.length) refuse(all ? 'There is no cut between two pictures.' : 'Give the id of a picture clip that touches the previous one on the same track.');
    edit(current => targets.reduce((next, clip) => P.updateClips(next, [clip.id], { transition: transition ? { id: transition, d: clamp(length ?? clip.transition?.d ?? getSettings().editor.transitionSeconds, 0.1, longest(next, clip)) } : undefined }), current));
    return after(targets.map(clip => clip.id));
  },
  make_captions({ language = 'auto', style }) {
    if (S.getState().tasks.length) refuse('The program is busy with another task. Wait for it to end (get_project shows it).');
    if (!Tools.whisperPaths().whisper) refuse('Whisper is not installed. The person can install it in Settings, Components.');
    const look = style && CAPTION_STYLES.find(item => item[0] === style);
    if (style && !look) refuse(`Unknown style "${style}". See list_options kind "caption_styles".`);
    if (look) Tools.setCaptionLook(look[2]);
    S.select([]);
    void Tools.autoCaptions(language);
    return { result: 'Started. It takes from seconds to some minutes; get_project shows the task, then the captions.' };
  },
  async cut_silences({ ids, minimum = 0.5, threshold = -38 }) {
    if (S.getState().tasks.length) refuse('The program is busy with another task. Wait for it to end.');
    ids?.forEach(id => clipOf(S.getState().project, id));
    S.select(ids || []);
    const found = await Tools.silences({ minimum, threshold: clamp(threshold, -55, -20) });
    if (!found) refuse('No clip with sound to look at.');
    return { result: `${found.count} silence(s) removed, ${seconds(found.seconds)} s less.` };
  },
  go_to({ time, play, select }) {
    const player = S.getPlayer();
    if (time !== undefined) { player.pause(); player.seek(clamp(time, 0, P.projectEnd(S.getState().project))); }
    if (select) { select.forEach(id => clipOf(S.getState().project, id)); S.select(select); }
    if (play) player.play();
    return { result: `Playhead at ${seconds(S.now())} s.` };
  },
  undo({ steps = 1, redo }) {
    let count = 0;
    for (; count < steps && S.getState()[redo ? 'future' : 'past'].length; count += 1) (redo ? S.redo : S.undo)();
    return { result: `${count} step(s) ${redo ? 'redone' : 'undone'}.` };
  },
  async save_project() {
    const { filePath, project } = S.getState();
    if (!await S.saveProject({ quiet: true, path: filePath || await place(project.name, 'emproj') })) refuse('The project could not be saved. Files may be missing from the library.');
    return { result: { file: S.getState().filePath } };
  },
  async export_video({ name, height, fps }) {
    const { project, media } = S.getState();
    const end = P.projectEnd(project);
    if (!(end > 0.02)) refuse('The timeline is empty.');
    const { video } = getSettings();
    // The card the person chose, if it still works; the processor always does.
    const works = (await encoders().catch(() => [])).some?.(item => item.device === video.device && item.codec === 'h264' && item.works);
    const path = await place(name || project.name, 'mp4');
    addToLine({ kind: 'mp4', path, name: path.split(/[\\/]/).pop(), project, media, from: 0, to: end, at: 0, shorter: height || project.canvas.height, fps: fps || project.canvas.fps, codec: 'h264', device: works ? video.device : 'cpu', quality: video.quality, rate: 0 });
    return { result: { state: 'started', path, seconds: seconds(end) } };
  },
};
const ANYWHERE = new Set(['get_project', 'list_options', 'new_project', 'set_format']);

/** Answer one request: { result, picture } or { error }. */
export async function doForClaude(name, input) {
  const tool = TOOLS.find(item => item.name === name);
  if (!tool || !Object.hasOwn(WORK, name)) return { error: `Unknown tool: ${name}` };
  const wrong = checkInput(tool.inputSchema, input ?? {});
  if (wrong) return { error: wrong };
  const { screen } = S.getState();
  if (screen !== 'editor' && name !== 'list_options' && name !== 'new_project') return name === 'get_project' ? { result: 'No project is open. Start one with new_project, or ask the person to open one.' } : { error: 'No project is open. Start one with new_project, or ask the person to open one.' };
  if (!ANYWHERE.has(name) && !S.getPlayer()) return { error: 'The editor is still opening. Try again in a moment.' };
  try { return await WORK[name](input ?? {}); }
  catch (error) { return { error: errorText(error) }; }
}
export const toolTitle = name => { const title = TOOLS.find(item => item.name === name)?.title; return title ? title[{ en: 1, es: 2 }[getLanguage()] || 0] : name; };

// --- The connection ----------------------------------------------------------------------

let running = false;
const show = values => S.setState(s => ({ claude: { ...s.claude, ...values } }));
async function listen() {
  if (running) return;
  running = true;
  try {
    const about = await engine('claude_start', { language: getLanguage() });
    show({ ready: true, program: about.program, problem: '' });
    // The diagnostic uses the interface by itself: requests wait until it ends.
    while (getSettings().claude.on || lab.on) {
      if (lab.on) { await new Promise(resolve => setTimeout(resolve, 1000)); continue; }
      const asked = await engine('claude_wait');
      if (!asked) continue;
      show({ doing: asked.name, who: asked.who });
      const result = await doForClaude(asked.name, asked.input);
      await engine('claude_answer', { id: asked.id, result });
      show({ doing: '', last: asked.name, count: (S.getState().claude?.count || 0) + 1 });
    }
  } catch (error) {
    show({ ready: false, problem: errorText(error) }); S.fail(t('A integração com os assistentes parou.'), error); setSettings('claude', { on: false });
  }
  await engine('claude_stop').catch(() => {});
  show({ ready: false, doing: '' });
  running = false;
  if (getSettings().claude.on && !lab.on) void listen();
}
/** Follow the switch of the settings. */
export function startClaude() {
  const look = () => { if (getSettings().claude.on && !lab.on) void listen(); else if (running && !lab.on) engine('claude_stop').catch(() => {}); };
  // Turned off: an address left by a program that did not close well must not stay.
  if (!getSettings().claude.on && !lab.on) engine('claude_stop').catch(() => {});
  look();
  return onSettings(look);
}
