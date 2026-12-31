// Records the video lessons of the Help, one film for each language, and writes src/core/lessons.js.
// Needs: the page (a copy of the project that nobody edits meanwhile, npx vite --port 5199), the bridge
// (cargo run --example bridge; for `gravar` on a screen of its own, see below), ffmpeg and playwright.
// The voices come first, from falas.cjs: see voz.py. Change what is said there; `cue()` waits for the next part of a line.
//   IDIOMA=en node tools/aulas/gravar.cjs <folder of the scenes> <folder of the voices> [lesson …]
//   node tools/aulas/gravar.cjs --livro    puts everything filmed so far in src/core/lessons.js
// The scenes are slow movements over montanha, estrada and cidade of src-tauri/modelos, 6 seconds each, in <folder>/<language>.
// `exportar` shows where the file went: VIDEOS=/Videos gives it a tidy folder.
// `gravar` records a screen that shows cidade.jpg: Xvfb :99 -screen 0 1280x720x24 -noreset, display -window root, and the bridge with DISPLAY=:99.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const assert = require('node:assert/strict');
const { film } = require('./filmar.cjs'); const { FALAS } = require('./falas.cjs');

const LANGUAGES = ['pt', 'en', 'es'];
const language = process.env.IDIOMA || 'pt'; const tongue = LANGUAGES.indexOf(language);
const [media, spoken, ...only] = process.argv.slice(2);
const root = path.resolve(__dirname, '../..'); const out = path.join(root, 'src-tauri/aulas'); const lab = path.join(os.tmpdir(), 'aulas', language);
/** What is written on the screen, in the language of this film. */
const words = new Map(); const t = text => (tongue === 0 ? text : words.get(text)?.[tongue] ?? text);
/** What the person in the film writes. */
const own = (...texts) => texts[tongue];
const SCENES = { serra: own('serra', 'mountains', 'sierra'), sol: own('por-do-sol', 'sunset', 'atardecer'), cidade: own('cidade', 'city', 'ciudad') };
const named = name => `${SCENES[name]}.mp4`;
const clip = (page, name, index = 0) => page.locator('.clip', { hasText: named(name) }).nth(index);
const step = ({ page }, name) => page.locator('.steps').getByRole('tab', { name: t(name), exact: true });
/** A project with the three scenes. */
const begin = ({ mode = 'beginner', names = ['serra', 'sol', 'cidade'], then } = {}) => async kit => {
  await kit.page.evaluate(async ({ paths, mode: chosen, title }) => {
    cfg.setSettings('editor', { mode: chosen }); S.newProject({ ratio: '16:9' }); S.updateProject({ name: title }, 'nome'); for (let turn = 0; turn < 80 && !S.getPlayer(); turn += 1) await new Promise(done => { setTimeout(done, 100); });
    const items = await S.importPaths(paths); pay.insertPayload({ kind: 'media', ids: items.map(item => item.id) }); S.select([]); S.getPlayer().seek(0);
  }, { paths: names.map(name => kit.media(named(name))), mode, title: own('Viagem para a serra', 'Trip to the mountains', 'Viaje a la sierra') });
  await kit.page.waitForTimeout(2500); await then?.(kit);
};
const ruler = async ({ page }, seconds) => { const box = await page.locator('.ruler').boundingBox(); const zoom = await page.evaluate(() => S.getState().zoom); return [box.x + seconds * zoom, box.y + box.height * 0.6]; };
const seekTo = async (kit, seconds) => { const spot = await ruler(kit, seconds); await kit.drag(spot, [spot[0] + 1, spot[1]]); };
const play = kit => kit.click('.transport .play');

const LESSONS = [
  { id: 'primeiro', name: ['Seu primeiro vídeo', 'Your first video', 'Tu primer vídeo'], about: ['Do menu principal até o vídeo montado', 'From the main menu to the finished sequence', 'Del menú principal al vídeo montado'], prepare: async ({ page, wait }) => { for (let turn = 0; turn < 12; turn += 1) { await wait(0.4); await page.evaluate(() => { if (S.getState().recovery) S.discardRecovery(); if (S.getState().recents.length) S.setState({ recents: [] }); }); } },
    async act(kit) {
      const { page, say, cue, click, choose, wait } = kit;
      await say('No menu principal, clique em Iniciar projeto.', 'In the main menu, click Start project.', 'En el menú principal, haz clic en Iniciar proyecto.');
      await cue(); await kit.over(page.locator('.start').getByRole('button', { name: t('Iniciar projeto') })); await wait(0.9); await click(page.locator('.start').getByRole('button', { name: t('Iniciar projeto') }));
      await say('Escolha o formato. Horizontal serve para o YouTube, Vertical para o TikTok e o Reels.', 'Choose the format. Horizontal suits YouTube, Vertical suits TikTok and Reels.', 'Elige el formato. Horizontal sirve para YouTube, Vertical para TikTok y Reels.');
      await cue(); await kit.over(page.locator('.new-formats button').nth(1)); await cue(); await kit.over(page.locator('.new-formats button').nth(0)); await wait(1); await click(page.locator('.new-formats button').nth(0)); await page.waitForSelector('.timeline'); await wait(0.8);
      await say('Clique em Importar e escolha seus vídeos, fotos e músicas.', 'Click Import and choose your videos, photos and music.', 'Haz clic en Importar y elige tus vídeos, fotos y músicas.');
      await choose(['serra', 'sol', 'cidade'].map(name => kit.media(named(name)))); await kit.over(kit.button('Importar')); await cue(); await click(kit.button('Importar')); await page.locator('.media-card').nth(2).waitFor(); await wait(1.2);
      await say('O + coloca o arquivo na linha do tempo. Também dá para arrastar.', 'The + puts the file on the timeline. You can also drag it.', 'El + pone el archivo en la línea de tiempo. También se puede arrastrar.');
      const card = page.locator('.media-card', { hasText: named('serra') }); await kit.over(card); await wait(0.6); await click(card.locator('.add')); await cue();
      const other = await kit.middle(page.locator('.media-card', { hasText: named('sol') })); const lane = await clip(page, 'serra').boundingBox();
      await kit.drag(other, [lane.x + lane.width + 40, lane.y + lane.height / 2]); await wait(0.8);
      await say('Aperte Espaço ou o triângulo para assistir.', 'Press Space or the triangle to watch.', 'Pulsa Espacio o el triángulo para ver.');
      await wait(1.2); await play(kit); await wait(4.5); await play(kit);
      await say('Siga as abas de cima, da esquerda para a direita, até Exportar.', 'Follow the tabs at the top, from left to right, up to Export.', 'Sigue las pestañas de arriba, de izquierda a derecha, hasta Exportar.');
      await cue(); for (const name of ['Cortar', 'Texto', 'Áudio', 'Efeitos']) { await click(step(kit, name)); } await cue(); await click(step(kit, 'Exportar'));
    } },
  { id: 'cortar', name: ['Cortar e organizar', 'Cut and arrange', 'Cortar y organizar'], about: ['Dividir, excluir, aparar e trocar a ordem', 'Split, delete, trim and reorder', 'Dividir, eliminar, recortar y cambiar el orden'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Arraste o cursor vermelho até o ponto do corte.', 'Drag the red cursor to the point of the cut.', 'Arrastra el cursor rojo hasta el punto del corte.');
      await cue(); await kit.drag(await ruler(kit, 0), await ruler(kit, 3.6));
      await say('Na aba Cortar, clique em Dividir. O clipe vira dois.', 'In the Cut tab, click Split. The clip becomes two.', 'En la pestaña Cortar, haz clic en Dividir. El clip se convierte en dos.');
      await click(step(kit, 'Cortar')); await kit.over(page.locator('.cuts button').nth(0)); await wait(0.5); await click(page.locator('.cuts button').nth(0)); await wait(0.6);
      await say('Selecione a parte que não quer e clique em Excluir. O resto encosta sozinho.', 'Select the part you do not want and click Delete. The rest closes the gap by itself.', 'Selecciona la parte que no quieres y haz clic en Eliminar. El resto se junta solo.');
      await click(clip(page, 'serra', 1), [0.5, 0.7]); await wait(0.8); await kit.over(page.locator('.cuts button').nth(3)); await cue(-0.4); await click(page.locator('.cuts button').nth(3)); await wait(0.8);
      await say('Para encurtar sem dividir, puxe a borda do clipe.', 'To shorten without splitting, pull the edge of the clip.', 'Para acortar sin dividir, arrastra el borde del clip.');
      const box = await clip(page, 'sol').boundingBox(); await kit.click(clip(page, 'sol'), [0.5, 0.7]); await kit.drag([box.x + box.width - 4, box.y + box.height * 0.88], [box.x + box.width - 110, box.y + box.height * 0.88]); await wait(0.6);
      await say('Arraste um clipe para trocar a ordem.', 'Drag a clip to change the order.', 'Arrastra un clip para cambiar el orden.');
      const first = await clip(page, 'serra').boundingBox(); await kit.drag(await kit.middle(clip(page, 'cidade'), [0.4, 0.7]), [first.x + 30, first.y + first.height * 0.7]); await wait(1);
      await say('Errou? Desfazer volta um passo por vez.', 'Made a mistake? Undo goes back one step at a time.', '¿Te equivocaste? Deshacer vuelve un paso cada vez.');
      await kit.over(kit.button('Desfazer')); await wait(2); await click(kit.button('Desfazer')); await cue(); await click(kit.button('Refazer'));
    } },
  { id: 'texto', name: ['Colocar textos', 'Add text', 'Poner textos'], about: ['Modelos, letra, posição e animação', 'Templates, lettering, position and animation', 'Plantillas, letra, posición y animación'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Abra a aba Texto e escolha um modelo.', 'Open the Text tab and choose a template.', 'Abre la pestaña Texto y elige una plantilla.');
      await cue(); await click(step(kit, 'Texto')); await wait(0.8); await click(page.locator('.text-tile').nth(1)); await wait(0.8);
      await say('Escreva o seu texto no quadro.', 'Write your text in the box.', 'Escribe tu texto en el cuadro.');
      const area = page.locator('.step-panel textarea').first(); await click(area); await page.keyboard.press('Control+a'); await kit.type(own('Três dias na serra', 'Three days in the mountains', 'Tres días en la sierra')); await wait(0.6);
      await say('No monitor, arraste o texto para o lugar e puxe um canto para mudar o tamanho.', 'On the monitor, drag the text into place and pull a corner to change its size.', 'En el monitor, arrastra el texto a su sitio y tira de una esquina para cambiar el tamaño.');
      let box = await page.locator('.handles').boundingBox(); await kit.drag([box.x + box.width / 2, box.y + box.height / 2], [box.x + box.width / 2, box.y + box.height / 2 - 75]);
      await cue(); box = await page.locator('.handles').boundingBox(); await kit.drag([box.x + box.width, box.y + box.height], [box.x + box.width + 40, box.y + box.height + 14]);
      await say('Em Animações, escolha como o texto entra e sai.', 'In Animations, choose how the text comes in and goes out.', 'En Animaciones, elige cómo entra y sale el texto.');
      const inward = page.locator('.step-panel').getByLabel(t('Entrada'), { exact: true }).first(); await kit.over(inward); await cue(-0.6);
      await kit.animate(inward, 'pop'); await wait(0.6);
      await say('Na linha do tempo, o comprimento do bloco é o tempo que o texto fica na tela.', 'On the timeline, the length of the block is how long the text stays on screen.', 'En la línea de tiempo, el largo del bloque es el tiempo que el texto está en pantalla.');
      const text = await page.locator('.clip', { hasText: own('Três dias', 'Three days', 'Tres días') }).first().boundingBox(); await kit.drag([text.x + text.width - 3, text.y + text.height / 2], [text.x + text.width + 90, text.y + text.height / 2]);
      await cue(); await page.evaluate(() => S.getPlayer().seek(0)); await play(kit); await wait(3); await play(kit);
    } },
  { id: 'legendas', name: ['Legendas automáticas', 'Automatic captions', 'Subtítulos automáticos'], about: ['Da fala para a tela, sem internet', 'From speech to screen, without internet', 'Del habla a la pantalla, sin internet'],
    async prepare(kit) {
      // The example scenes have no speech: the recogniser answers with this script.
      const speech = own('Hoje eu vou mostrar como foi a nossa viagem para a serra. Saímos bem cedo e chegamos antes do sol se pôr.', 'Today I will show you how our trip to the mountains went. We left very early and arrived before the sun went down.', 'Hoy les voy a mostrar cómo fue nuestro viaje a la sierra. Salimos muy temprano y llegamos antes de que se pusiera el sol.').split(' ');
      const stamp = value => `00:00:${String(Math.floor(value)).padStart(2, '0')},${String(Math.round(value % 1 * 1000)).padStart(3, '0')}`;
      await kit.page.route('**/engine/words', async route => { await new Promise(done => { setTimeout(done, 2500); }); const at = +JSON.parse(decodeURIComponent(route.request().headers()['x-input'])).start; const srt = speech.map((word, i) => `${i + 1}\n${stamp(i * 0.27 + 0.2)} --> ${stamp(i * 0.27 + 0.45)}\n${word}\n`).join('\n'); await route.fulfill({ json: at < 1 ? srt : '' }); });
      await begin({ names: ['serra'] })(kit);
      await kit.page.evaluate(() => S.setState({ tools: { whisperExecutable: 'whisper', whisperModelPath: 'modelo' }, models: { whisper: [{ id: 'tiny', size: 78e6, path: 'modelo' }, { id: 'base', size: 148e6 }, { id: 'small', size: 488e6 }, { id: 'medium', size: 1530e6 }], translation: [] } }));
    },
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Na aba Texto, abra Legendas.', 'In the Text tab, open Captions.', 'En la pestaña Texto, abre Subtítulos.');
      await cue(); await click(step(kit, 'Texto')); await wait(0.4); await click(page.locator('.step-panel').getByText(t('Legendas'), { exact: true }).first());
      await say('Clique em Legendar a fala. O programa ouve a fala no seu computador, sem enviar nada.', 'Click Caption the speech. The program listens to the speech on your computer, sending nothing out.', 'Haz clic en Subtitular el habla. El programa escucha el habla en tu equipo, sin enviar nada.');
      await click(kit.button('Legendar a fala')); await page.waitForFunction(() => S.getState().project.clips.some(item => item.caption), null, { timeout: 20000 }); await wait(0.8);
      await say('Em Estilo, escolha a aparência de todas as legendas de uma vez.', 'In Style, choose the look of every caption at once.', 'En Estilo, elige el aspecto de todos los subtítulos a la vez.');
      await page.evaluate(() => S.getPlayer().seek(1)); await click(kit.styleTab('Estilo')); await click(page.locator('.step-panel .text-tile').nth(2)); await wait(0.5); await click(page.locator('.step-panel .text-tile').nth(3)); await wait(0.6);
      await say('Destacar a palavra falada pinta cada palavra na hora certa.', 'Highlight the spoken word paints each word at the right moment.', 'Destacar la palabra hablada pinta cada palabra en su momento.');
      const toggle = page.getByLabel(t('Destacar a palavra falada'), { exact: true }).first(); if (await toggle.getAttribute('aria-checked') !== 'true') await click(toggle); else await kit.over(toggle);
      await cue(); await wait(2); await page.evaluate(() => S.getPlayer().seek(0)); await play(kit); await wait(3.6); await play(kit);
      await say('Em Textos, corrija qualquer palavra que saiu errada.', 'In Texts, fix any word that came out wrong.', 'En Textos, corrige cualquier palabra que haya salido mal.');
      await cue(); await click(kit.styleTab('Textos')); await click(page.locator('.caption-list textarea').first(), [0.9, 0.5]); await page.keyboard.press('End'); await kit.type('!');
    } },
  { id: 'transicoes', name: ['Transições', 'Transitions', 'Transiciones'], about: ['Passar de uma cena para outra', 'Going from one scene to the next', 'Pasar de una escena a otra'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Coloque o cursor perto do corte entre dois clipes.', 'Put the cursor near the cut between two clips.', 'Pon el cursor cerca del corte entre dos clips.');
      await cue(); await kit.drag(await ruler(kit, 0), await ruler(kit, 5.7));
      await say('Em Efeitos, Transições, passe o mouse em cima para ver como fica.', 'In Effects, Transitions, move the mouse over one to see how it looks.', 'En Efectos, Transiciones, pasa el ratón por encima para ver cómo queda.');
      await click(step(kit, 'Efeitos')); const tiles = page.locator('.step-panel .tiles .tile'); await cue(); await kit.over(tiles.nth(0)); await wait(1.4); await kit.over(tiles.nth(3)); await wait(1.4);
      await say('Um clique aplica no corte e já mostra o resultado.', 'One click applies it to the cut and shows the result.', 'Un clic la aplica en el corte y ya muestra el resultado.');
      await click(tiles.nth(3)); await wait(2.6);
      await say('Duração deixa a passagem mais rápida ou mais lenta.', 'Duration makes the change faster or slower.', 'Duración hace el paso más rápido o más lento.');
      await kit.slide('Duração', 0.42); await wait(0.6);
      await say('Usar em todos os cortes repete a mesma transição no vídeo inteiro.', 'Use in every cut repeats the same transition through the whole video.', 'Usar en todos los cortes repite la misma transición en todo el vídeo.');
      await click(kit.button('Usar em todos os cortes')); await wait(0.6); await page.evaluate(() => S.getPlayer().seek(4.4)); await play(kit); await wait(3.2); await play(kit);
      await say('Em Minhas, você importa transições baixadas da internet.', 'In Mine, you import transitions downloaded from the internet.', 'En Mías, importas transiciones descargadas de internet.');
      await click(kit.styleTab('Minhas'));
    } },
  { id: 'musica', name: ['Música e efeitos sonoros', 'Music and sound effects', 'Música y efectos de sonido'], about: ['Sons prontos, seus sons e o volume', 'Ready sounds, your sounds and the volume', 'Sonidos listos, tus sonidos y el volumen'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Na aba Áudio há músicas e efeitos prontos, livres para qualquer vídeo.', 'The Audio tab has ready music and effects, free for any video.', 'En la pestaña Audio hay músicas y efectos listos, libres para cualquier vídeo.');
      await cue(); await click(step(kit, 'Áudio')); await click(kit.styleTab('Músicas')); await page.locator('.sounds li').first().waitFor();
      await say('O triângulo toca a música para você ouvir antes.', 'The triangle plays the music so you can listen first.', 'El triángulo reproduce la música para que la escuches antes.');
      const line = page.locator('.sounds li').nth(1); await click(line.locator('.listen')); await wait(1.8); await click(line.locator('.listen'));
      await say('O + coloca a música a partir do cursor. Ela já termina junto com o vídeo.', 'The + puts the music in from the cursor on. It already ends with the video.', 'El + pone la música a partir del cursor. Ya termina junto con el vídeo.');
      await kit.over(line); await cue(-0.8); await click(line.locator('button').last()); await page.locator('.clip.audio').first().waitFor(); await wait(1.2);
      await say('Com o som selecionado, ajuste o volume, a entrada e a saída suave.', 'With the sound selected, set the volume, fade in and fade out.', 'Con el sonido seleccionado, ajusta el volumen, la entrada y la salida suave.');
      await wait(0.8); await kit.slide('Volume', 0.28); await cue(); await kit.slide('Entrada suave', 0.3);
      await say('Abaixar a música quando alguém fala faz isso sozinho no vídeo todo.', 'Lower the music when someone speaks does it by itself through the whole video.', 'Bajar la música cuando alguien habla lo hace solo en todo el vídeo.');
      await kit.over(page.getByRole('button', { name: t('Abaixar a música quando alguém fala') })); await wait(1);
      await say('Em Meus sons, guarde os memes e músicas que você baixar. Eles servem em todos os projetos.', 'In My sounds, keep the memes and music you download. They work in every project.', 'En Mis sonidos, guarda los memes y músicas que descargues. Sirven en todos los proyectos.');
      await click(kit.styleTab('Meus sons'));
    } },
  { id: 'cor', name: ['Filtros, cor e efeitos', 'Filters, color and effects', 'Filtros, color y efectos'], about: ['Dar um visual ao vídeo', 'Give the video a look', 'Dar un aspecto al vídeo'], prepare: begin({ mode: 'pro' }),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Esta aula usa o modo Profissional. Selecione o clipe que vai mudar.', 'This lesson uses Professional mode. Select the clip to change.', 'Esta lección usa el modo Profesional. Selecciona el clip que vas a cambiar.');
      await cue(); await click(clip(page, 'sol'), [0.4, 0.7]); await page.evaluate(() => S.getPlayer().seek(8)); await wait(0.5);
      await say('Em Filtros, um clique muda o visual inteiro.', 'In Filters, one click changes the whole look.', 'En Filtros, un clic cambia todo el aspecto.');
      const library = page.locator('.library'); await click(library.getByRole('tab', { name: t('Filtros') })); const tiles = library.locator('.tiles .tile'); await cue(); await click(tiles.nth(1)); await wait(1.3); await click(tiles.nth(4)); await wait(0.6);
      await say('Na aba Cor, ajuste brilho, contraste e temperatura à mão.', 'In the Color tab, set brightness, contrast and temperature by hand.', 'En la pestaña Color, ajusta brillo, contraste y temperatura a mano.');
      await click(kit.tab('Cor')); await cue(); await kit.slide('Contraste', 0.68); await cue(); await kit.slide('Temperatura', 0.72); await wait(0.4);
      await say('Efeitos coloca glitch, VHS, tremor e outros. Clique de novo para tirar.', 'Effects adds glitch, VHS, shake and others. Click again to remove.', 'Efectos pone glitch, VHS, temblor y otros. Haz clic otra vez para quitar.');
      await click(library.getByRole('tab', { name: t('Efeitos') })); await click(tiles.nth(2)); await wait(0.5); await play(kit); await wait(2.4); await play(kit); await cue(); await click(tiles.nth(2));
      await say('Copie um clipe e use Colar só os ajustes para repetir tudo em outro.', 'Copy a clip and use Paste only the settings to repeat everything on another.', 'Copia un clip y usa Pegar solo los ajustes para repetir todo en otro.');
      await click(clip(page, 'sol'), [0.4, 0.7]); await page.keyboard.press('Control+c'); await wait(1.2); await click(clip(page, 'cidade'), [0.5, 0.7]); await cue(); await click(kit.button('Editar')); await click(page.getByRole('menuitem', { name: t('Colar só os ajustes') })); await page.evaluate(() => S.getPlayer().seek(14)); await wait(1);
    } },
  { id: 'movimento', name: ['Velocidade e movimento', 'Speed and motion', 'Velocidad y movimiento'], about: ['Câmera lenta, curvas e quadros-chave', 'Slow motion, curves and keyframes', 'Cámara lenta, curvas y fotogramas clave'], prepare: begin({ mode: 'pro' }),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Selecione um clipe e abra a aba Velocidade.', 'Select a clip and open the Speed tab.', 'Selecciona un clip y abre la pestaña Velocidad.');
      await cue(); await click(clip(page, 'serra'), [0.4, 0.7]); await wait(0.5); await click(kit.tab('Velocidade'));
      await say('Acima de 1× o vídeo acelera e o clipe encolhe. Abaixo de 1× fica em câmera lenta.', 'Above 1× the video speeds up and the clip shrinks. Below 1× it is slow motion.', 'Por encima de 1× el vídeo se acelera y el clip se encoge. Por debajo de 1× es cámara lenta.');
      const inspector = page.locator('.inspector'); await click(inspector.getByText('2×', { exact: true }).first()); await cue(); await click(inspector.getByText('0,5×', { exact: true }).or(inspector.getByText('0.5×', { exact: true })).first()); await cue(); await click(inspector.getByText('1×', { exact: true }).first());
      await say('Para um zoom lento, volte ao começo e clique no losango de Tamanho.', 'For a slow zoom, go back to the start and click the diamond of Size.', 'Para un zoom lento, vuelve al principio y haz clic en el rombo de Tamaño.');
      await click(kit.tab('Básico')); await cue(); await seekTo(kit, 0.2); await wait(0.6); await click(inspector.locator('.slider', { hasText: t('Tamanho') }).locator('.key'));
      await say('Vá até o final do clipe e aumente o tamanho. O programa faz o caminho entre os dois pontos.', 'Go to the end of the clip and raise the size. The program fills in the way between the two points.', 'Ve al final del clip y aumenta el tamaño. El programa hace el camino entre los dos puntos.');
      await seekTo(kit, 5.6); await kit.slide('Tamanho', 0.36); await cue(); await page.evaluate(() => S.getPlayer().seek(0.2)); await play(kit); await wait(5); await play(kit);
      await say('Em Movimento, há entradas e saídas prontas para usar com um clique.', 'In Motion, there are ready entrances and exits to use with one click.', 'En Movimiento, hay entradas y salidas listas para usar con un clic.');
      await click(kit.tab('Movimento')); await cue(); await kit.animate(inspector.getByLabel(t('Entrada'), { exact: true }).first(), 'zoom'); await wait(0.6);
    } },
  { id: 'exportar', name: ['Exportar o vídeo', 'Export the video', 'Exportar el vídeo'], about: ['Escolher tamanho, qualidade e salvar', 'Choose size, quality and save', 'Elegir tamaño, calidad y guardar'], prepare: begin({ names: ['serra'], then: ({ page }) => page.evaluate(() => S.edit(project => P.updateClips(project, [project.clips[0].id], { out: 2.5 }))) }),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Quando o vídeo estiver pronto, abra a aba Exportar.', 'When the video is ready, open the Export tab.', 'Cuando el vídeo esté listo, abre la pestaña Exportar.');
      await cue(); await click(step(kit, 'Exportar'));
      await say('MP4 funciona em todo lugar. Também existe GIF, só o som e foto do quadro.', 'MP4 works everywhere. There is also GIF, sound only and a photo of the frame.', 'MP4 funciona en todas partes. También hay GIF, solo el sonido y foto del fotograma.');
      const panel = page.locator('.step-panel'); await cue(-0.3); await kit.over(panel.getByText('GIF', { exact: true })); await cue(-0.3); await kit.over(panel.getByText(t('Só o som'), { exact: true })); await cue(); await click(panel.getByText('MP4', { exact: true }));
      await say('1080p serve para quase tudo. Um tamanho menor exporta mais rápido.', '1080p suits almost everything. A smaller size exports faster.', '1080p sirve para casi todo. Un tamaño menor se exporta más rápido.');
      await kit.over(panel.getByLabel(t('Tamanho'), { exact: true }).first()); await cue(); await kit.animate(panel.getByLabel(t('Tamanho'), { exact: true }).first(), '720'); await wait(0.5);
      await say('Clique em Exportar, escolha a pasta e acompanhe o progresso. Dá para cancelar.', 'Click Export, choose the folder and follow the progress. You can cancel.', 'Haz clic en Exportar, elige la carpeta y sigue el progreso. Se puede cancelar.');
      await kit.choose(path.join(process.env.VIDEOS || lab, own('viagem.mp4', 'trip.mp4', 'viaje.mp4'))); await wait(0.5); await click(panel.getByRole('button', { name: t('Exportar'), exact: true })); await panel.locator('.exporting').waitFor({ timeout: 8000 }); await panel.locator('.exporting').waitFor({ state: 'detached', timeout: 120000 });
      await say('Pronto. Daqui você já abre a pasta ou publica no YouTube.', 'Done. From here you can open the folder or publish to YouTube.', 'Listo. Desde aquí ya abres la carpeta o publicas en YouTube.'); await kit.over(panel.getByRole('button', { name: t('Abrir a pasta') })); await wait(1.6); await kit.over(panel.getByRole('button', { name: t('Publicar no YouTube') }));
    } },
  { id: 'gravar', name: ['Gravar a tela', 'Record the screen', 'Grabar la pantalla'], about: ['Tela, webcam, zoom nos cliques e roteiro', 'Screen, webcam, zoom on clicks and script', 'Pantalla, cámara, zoom en los clics y guion'], prepare: begin({ names: ['serra'], then: ({ page }) => page.evaluate(() => { S.setState({ components: ['ffmpeg', 'gravador', 'whisper', 'aulas'].map(id => ({ id, installed: true, download: 0 })) }); cfg.setSettings('recorder', { camera: false, voice: false, prompter: false, small: false, countdown: 3, fps: 30, zoom: true, script: '' }); }) }),
    async act(kit) {
      const { page, say, cue, click, wait } = kit; const box = page.locator('.recorder-window');
      await say('Em Mídia, clique em Gravar para gravar a tela do computador.', 'In Media, click Record to record the screen of the computer.', 'En Medios, haz clic en Grabar para grabar la pantalla del equipo.');
      await cue(); await wait(0.5); await click(page.locator('.library, .step-panel').getByRole('button', { name: new RegExp(`^${t('Gravar')}`) })); await box.waitFor(); await wait(0.8);
      await say('Escolha a tela inteira, uma janela, uma área ou só a webcam.', 'Choose the whole screen, a window, an area or only the webcam.', 'Elige la pantalla completa, una ventana, un área o solo la cámara.');
      await wait(1); for (const name of ['Uma janela', 'Só a webcam']) { await kit.over(box.getByRole('tab', { name: t(name) })); await wait(0.5); } await cue();
      await click(box.getByRole('tab', { name: t('Uma área') })); const shot = await box.locator('.shot').boundingBox(); await kit.drag([shot.x + shot.width * 0.12, shot.y + shot.height * 0.14], [shot.x + shot.width * 0.86, shot.y + shot.height * 0.88]); await wait(0.6); await click(box.getByRole('tab', { name: t('Tela inteira') }));
      await say('Ao lado, ligue o som, o microfone e a webcam no canto.', 'On the side, turn on the sound, the microphone and the webcam in the corner.', 'Al lado, activa el sonido, el micrófono y la cámara en la esquina.');
      for (const name of ['Som do computador', 'Microfone', 'Webcam no canto']) { await kit.over(box.getByRole('switch', { name: t(name) }).or(box.getByLabel(t(name), { exact: true })).first()); await wait(0.6); }
      await say('Zoom automático nos cliques aproxima a imagem sozinho onde você clicou.', 'Automatic zoom on clicks brings the picture closer by itself where you clicked.', 'Zoom automático en los clics acerca la imagen solo donde hiciste clic.');
      await kit.over(box.getByLabel(t('Zoom automático nos cliques'), { exact: true }).first()); await wait(1.2);
      await say('No Teleprompter, cole o roteiro. Ele rola na sua frente e não sai na gravação.', 'In Teleprompter, paste the script. It scrolls in front of you and does not show in the recording.', 'En Teleprónter, pega el guion. Se desplaza delante de ti y no sale en la grabación.');
      await click(box.getByRole('switch', { name: t('Teleprompter') }).or(box.getByLabel(t('Teleprompter'), { exact: true })).first()); await wait(0.4); await click(box.getByLabel(t('Roteiro'), { exact: true })); await cue(); await kit.type(own('Oi! Hoje vou mostrar a minha viagem para a serra.', 'Hi! Today I will show you my trip to the mountains.', '¡Hola! Hoy les muestro mi viaje a la sierra.')); await wait(0.6);
      await say('Clique em Gravar e espere a contagem.', 'Click Record and wait for the countdown.', 'Haz clic en Grabar y espera la cuenta.');
      await wait(0.6); await click(page.locator('.record-go')); await page.locator('.recording-bar').waitFor(); await wait(3.2); await cue(); await wait(2.8);
      await say('A barra pequena pausa e termina. Ctrl+F9 também termina.', 'The small bar pauses and finishes. Ctrl+F9 also finishes.', 'La barra pequeña pausa y termina. Ctrl+F9 también termina.');
      await kit.over(page.locator('.recording-bar').getByRole('button', { name: t('Terminar') })); await wait(3.6); await click(page.locator('.recording-bar').getByRole('button', { name: t('Terminar') })); await page.waitForFunction(() => S.getState().project.clips.length > 1, null, { timeout: 25000 });
      await say('A gravação já entra na linha do tempo, pronta para editar.', 'The recording goes straight to the timeline, ready to edit.', 'La grabación ya entra en la línea de tiempo, lista para editar.'); await wait(1.5);
    } },
  { id: 'miniatura', name: ['Criar a miniatura', 'Make the thumbnail', 'Crear la miniatura'], about: ['A capa do vídeo, com título e figuras', 'The cover of the video, with title and shapes', 'La portada del vídeo, con título y figuras'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit; const box = page.locator('.thumbnail'); const view = () => box.locator('canvas').boundingBox();
      await say('Na aba Exportar, clique em Criar miniatura.', 'In the Export tab, click Create thumbnail.', 'En la pestaña Exportar, haz clic en Crear miniatura.');
      await cue(); await click(step(kit, 'Exportar')); await wait(0.5); await click(page.locator('.step-panel').getByRole('button', { name: t('Criar miniatura') })); await box.waitFor(); await wait(1);
      await say('Puxe Momento até a melhor imagem do vídeo.', 'Pull Moment to the best picture of the video.', 'Mueve Momento hasta la mejor imagen del vídeo.');
      await kit.slide('Momento', 0.45); await wait(1);
      await say('Um modelo pronto já traz título e cores.', 'A ready template already brings title and colors.', 'Una plantilla lista ya trae título y colores.');
      await click(box.getByRole('button', { name: t('Suspense') })); await cue(); await wait(0.8); await click(box.getByRole('button', { name: t('Cores vivas') })); await wait(1.2);
      await say('Clique no título para escrever o seu e arraste para o lugar.', 'Click the title to write your own and drag it into place.', 'Haz clic en el título para escribir el tuyo y arrástralo a su sitio.');
      let area = await view(); await kit.drag([area.x + area.width * 0.5, area.y + area.height * 0.82], [area.x + area.width * 0.36, area.y + area.height * 0.8]); const text = box.locator('textarea').first(); await text.waitFor(); await cue(); await click(text); await page.keyboard.press('Control+a'); await kit.type(own('SUBI A SERRA', 'UP THE MOUNTAIN', 'SUBÍ LA SIERRA')); await wait(0.8);
      await say('Coloque seta, figurinha ou a sua logo por cima.', 'Put an arrow, a sticker or your logo on top.', 'Pon una flecha, una pegatina o tu logo encima.');
      await click(box.getByRole('button', { name: t('Seta'), exact: true })); await wait(0.5); area = await view(); await kit.drag([area.x + area.width * 0.6, area.y + area.height * 0.5], [area.x + area.width * 0.7, area.y + area.height * 0.32]); await wait(0.6);
      await say('Escolha o formato e clique em Salvar miniatura. O arquivo já sai no tamanho que o YouTube aceita.', 'Choose the shape and click Save thumbnail. The file already comes out in a size YouTube accepts.', 'Elige el formato y haz clic en Guardar miniatura. El archivo ya sale en un tamaño que YouTube acepta.');
      await kit.choose(path.join(lab, own('miniatura.jpg', 'thumbnail.jpg', 'miniatura.jpg'))); await wait(1.2); await cue(-0.8); await click(page.getByRole('dialog').getByRole('button', { name: t('Salvar miniatura') })); await wait(2);
    } },
  { id: 'personalizar', name: ['Deixar do seu jeito', 'Make it yours', 'Ponlo a tu gusto'], about: ['Modos, temas e desempenho', 'Modes, themes and performance', 'Modos, temas y rendimiento'], prepare: begin(),
    async act(kit) {
      const { page, say, cue, click, wait } = kit;
      await say('Troque entre Iniciante e Profissional quando quiser. O projeto continua igual.', 'Switch between Beginner and Professional whenever you like. The project stays the same.', 'Cambia entre Principiante y Profesional cuando quieras. El proyecto sigue igual.');
      await cue(); await click(page.locator('.mode-tab')); await wait(0.5); await click(page.getByRole('menuitem', { name: t('Profissional') })); await wait(1);
      await say('A engrenagem abre as configurações, separadas em abas.', 'The gear opens the settings, split into tabs.', 'El engranaje abre los ajustes, separados en pestañas.');
      await click(kit.button('Configurações')); const box = page.getByRole('dialog'); await wait(0.6);
      await say('Em Personalização, escolha um tema e o formato dos cantos.', 'In Personalization, choose a theme and the shape of the corners.', 'En Personalización, elige un tema y la forma de las esquinas.');
      await click(box.getByRole('tab', { name: t('Personalização') })); await wait(0.4); const themes = box.locator('.theme-grid > *'); await click(themes.nth(3)); await wait(0.9); await click(themes.nth(5)); await wait(0.9); await click(themes.nth(0)); await wait(0.6);
      await say('Em Otimização, o perfil Ultra leve ajuda computadores fracos, e o Completo liga tudo.', 'In Optimization, the Ultra light profile helps weak computers, and Complete turns everything on.', 'En Optimización, el perfil Ultraligero ayuda a equipos débiles, y Completo lo enciende todo.');
      await click(box.getByRole('tab', { name: t('Otimização') })); await wait(0.5); await kit.over(box.getByText(t('Ultra leve'), { exact: true }).first()); await cue(); await kit.over(box.getByText(t('Completo'), { exact: true }).first()); await wait(0.6);
      await say('Fontes, papel de parede, atalhos e idioma também ficam aqui.', 'Fonts, wallpaper, shortcuts and language are here too.', 'Las fuentes, el fondo de pantalla, los atajos y el idioma también están aquí.');
      const tabs = box.getByRole('tab'); for (const index of [2, 3, 4]) { await click(tabs.nth(index)); await wait(0.5); }
    } },
];

/** Every film goes to a note of its own, so that several languages can be filmed at the same time. */
const notes = path.join(os.tmpdir(), 'aulas', 'notas');
async function book() {
  const file = path.join(root, 'src/core/lessons.js'); const { LESSONS: before } = await import(`file://${file}`);
  const lines = LESSONS.map(({ id, name, about }) => {
    const films = { ...before.find(item => item.id === id)?.films };
    for (const one of LANGUAGES) { const note = path.join(notes, `${id}.${one}.json`); if (fs.existsSync(note)) films[one] = JSON.parse(fs.readFileSync(note, 'utf8')); }
    assert.deepEqual(Object.keys(films).sort(), [...LANGUAGES].sort(), `falta um idioma em ${id}`);
    return `  { id: '${id}', name: ${JSON.stringify(name)}, about: ${JSON.stringify(about)}, films: {\n${LANGUAGES.map(one => `    ${one}: { length: ${films[one].length}, steps: [\n${films[one].steps.map(step => `      ${JSON.stringify(step)},`).join('\n')}\n    ] },`).join('\n')}\n  } },`;
  });
  fs.writeFileSync(file, `// Written by tools/aulas/gravar.cjs together with the recordings in src-tauri/aulas.\n// Names in Portuguese, English and Spanish; one film for each language, each step with the second when it starts.\nexport const LESSONS = [\n${lines.join('\n')}\n];\n`);
}

(async () => {
  if (media === '--livro') { await book(); return; }
  const voices = JSON.parse(fs.readFileSync(path.join(spoken, `vozes.${language}.json`), 'utf8'));
  for (const folder of [out, lab, notes]) fs.mkdirSync(folder, { recursive: true });
  const { WORDS } = await import(`file://${path.join(root, 'src/ui/words.js')}`); for (const row of WORDS) words.set(row[0], row);
  for (const lesson of LESSONS) {
    if (only.length && !only.includes(lesson.id)) continue;
    assert.equal(voices[lesson.id].length, FALAS[lesson.id].length);
    const { steps, length } = await film(lesson, { address: process.env.PAGINA || 'http://localhost:5199/', media: path.join(media, language), out, lab, voices: voices[lesson.id], language, tongue, t, music: path.join(root, 'src-tauri/sons/musicas/drifting-piano.ogg') });
    fs.writeFileSync(path.join(notes, `${lesson.id}.${language}.json`), JSON.stringify({ length, steps }));
  }
})().catch(error => { console.error(error); process.exit(1); });
