// Development only: runs the interface in an ordinary browser, talking to
// `cargo run --example bridge`. Never part of the installed program.
const port = new URLSearchParams(window.location.search).get('ponte') || '1430';
window.__PONTE__ = `http://127.0.0.1:${port}`;

export async function engine(operation, input, body) {
  const answer = await fetch(`${window.__PONTE__}/engine/${operation}`, { method: 'POST', headers: { 'x-input': encodeURIComponent(JSON.stringify(input)) }, body });
  if (!answer.ok) throw new Error(await answer.text());
  return answer.headers.get('content-type').startsWith('application/json') ? answer.json() : answer.arrayBuffer();
}

const kinds = { mp4: 'video', mov: 'video', mkv: 'video', webm: 'video', avi: 'video', png: 'image', jpg: 'image', gif: 'image', webp: 'image', mp3: 'audio', wav: 'audio', ogg: 'audio' };
const known = {
  register_media_paths: ({ paths }) => paths.map(path => ({ path, name: path.split('/').pop(), mediaType: kinds[path.split('.').pop()], type: kinds[path.split('.').pop()], sizeBytes: 1 })),
  copy_media_to_folder: ({ paths }) => known.register_media_paths({ paths }).map(item => ({ ...item, sourcePath: item.path })),
  get_app_version: () => '1.0.2',
  open_page: ({ address }) => { console.info(`página: ${address}`); },
  open_lesson: () => { throw new Error('Só no programa instalado.'); },
  write_runtime_diagnostic: ({ message }) => { console.info(message); },
  close_program: ({ request }) => { console.info(`fechar: ${request.background}`); },
  allow_font: ({ path }) => path,
  set_window_mode: () => null,
  dev_request: () => window.__PEDIDO__ || null,
  dev_stage: ({ width, height }) => window.__PALCO__?.(width, height),
  dev_shot: ({ name }) => window.__PRINT__(name),
  dev_finish: ({ problems }) => { console.info(`prints: ${problems.join(' | ') || 'ok'}`); },
  window_action: ({ action }) => { console.info(`janela: ${action}`); },
  save_project_bundle: ({ filePath, project }) => { localStorage.setItem(`arquivo:${filePath}`, JSON.stringify(project)); return { mediaPaths: project.media.map(item => ({ id: item.id, path: item.sourcePath })), projectPath: filePath }; },
  load_project_bundle: ({ filePath }) => JSON.parse(localStorage.getItem(`arquivo:${filePath}`)),
};
export async function command(name, args) {
  if (!known[name]) throw new Error(`Indisponível fora do programa instalado: ${name}`);
  return known[name](args);
}
