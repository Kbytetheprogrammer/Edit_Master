// Desenha as cenas de exemplo e grava a prévia em movimento de cada modelo, com o próprio motor do programa.
//   cargo run --example bridge -- 1430 /tmp/ponte      (em src-tauri)
//   npm run dev
//   node tools/modelos/gerar.cjs [cenas] [modelo …]
const { chromium } = require('playwright'); const { execFileSync } = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path');
const root = path.resolve(__dirname, '../..'); const out = path.join(root, 'src-tauri/modelos'); const lab = process.env.LAB || '/tmp/modelos';
const wanted = process.argv.slice(2);
(async () => {
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(lab, { recursive: true });
  const browser = await chromium.launch(); const page = await browser.newPage(); page.on('pageerror', error => console.log('ERRO', error.message));
  await page.goto(process.env.PAGINA || 'http://localhost:1420/');
  if (!wanted.length || wanted.includes('cenas')) {
    const code = fs.readFileSync(path.join(__dirname, 'cenas.js'), 'utf8');
    for (const name of await page.evaluate(async text => { window.cenas = await import(URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))); return Object.keys(window.cenas.SCENES); }, code)) {
      fs.writeFileSync(path.join(out, `${name}.jpg`), Buffer.from((await page.evaluate(scene => window.cenas.draw(scene), name)).split(',')[1], 'base64'));
    }
  }
  const only = wanted.filter(name => name !== 'cenas');
  if (wanted.length && !only.length) { await browser.close(); return; }
  const ids = await page.evaluate(async () => (window.T = await import('/src/core/templates.js')).TEMPLATES.map(item => item.id));
  for (const id of only.length ? only : ids) {
    const target = path.join(lab, `${id}.mp4`); const began = Date.now();
    const [length, cover] = await page.evaluate(async ({ id, target, root }) => {
      const { exportVideo } = await import('/src/engine/exporter.js'); const template = window.T.templateOf(id);
      const media = template.scenes.map((scene, index) => ({ id: `s${index + 1}`, name: scene, type: 'image', path: `${root}/src-tauri/modelos/${scene}.jpg`, width: 1600, height: 1600, duration: 0 }));
      const sounds = Object.fromEntries(window.T.soundsOf(template).map(file => [file, { id: file, name: file, type: 'audio', path: `${root}/src-tauri/sons/${file}.ogg`, duration: 600, hasAudio: true }]));
      const project = window.T.assemble(template, { name: id, pictures: Object.fromEntries(media.map((item, index) => [index + 1, item])), sounds });
      await exportVideo(project, [...media, ...Object.values(sounds)], { path: target, format: 'mp4', codec: 'h264', device: 'cpu', quality: 20, shorter: 480, fps: 24 });
      return [window.T.lengthOf(template), template.cover];
    }, { id, target, root });
    // The card plays without sound, so the preview has none.
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', target, '-an', '-vf', "scale='if(gt(iw,ih),426,-2)':'if(gt(iw,ih),-2,426)'", '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '29', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, `${id}.mp4`)]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(length * cover), '-i', target, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),426,-2)':'if(gt(iw,ih),-2,426)'", '-q:v', '4', path.join(out, `${id}-capa.jpg`)]);
    console.log(id, `${length.toFixed(1)} s`, `${Math.round(fs.statSync(path.join(out, `${id}.mp4`)).size / 1024)} KB`, `${Date.now() - began} ms`);
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
