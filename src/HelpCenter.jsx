// Help: short answers, by subject, with the shortcuts the person really has.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Play, Volume1, Volume2, VolumeX } from 'lucide-react';
import { LESSONS } from './core/lessons.js';
import { formatTime } from './core/time.js';
import { command, engine, errorText, fileUrl } from './api.js';
import * as S from './ui/store.js';
import { stopSound } from './ui/Sounds.jsx';
import { Component } from './ui/Components.jsx';
import { COMMANDS, showKeys } from './ui/commands.js';
import { getSettings, setSettings, useSettings } from './ui/settings.js';
import { Button, cx } from './ui/kit.jsx';
import { getLanguage, t } from './ui/text.js';

/** Each part of the program: [id, name, lessons that teach it, short answers]. */
const TOPICS = [
  ['start', 'Começar', ['primeiro'], [
    ['Primeiro vídeo', 'No menu principal, clique em Iniciar projeto e escolha o formato. No editor, importe seus arquivos, clique no + de cada um para montar, corte o que sobrar e use Exportar.'],
    ['Os dois modos', 'O modo iniciante mostra um passo por vez, nas abas de cima. O modo profissional mostra tudo na tela. A troca fica no alto e não mexe no projeto: a seleção, o cursor e o desfazer continuam iguais.'],
    ['Trazer arquivos', 'Use Importar na biblioteca ou solte os arquivos na janela. Os originais nunca são alterados.'],
    ['Montar', 'Arraste da biblioteca para a linha do tempo, ou clique no + do arquivo. A faixa Principal junta os clipes sem deixar buraco enquanto o ímã estiver ligado. Solte na linha “Nova camada” para pôr algo por cima.'],
    ['Salvar', 'Salvar grava o projeto e copia as mídias para uma pasta ao lado dele. O programa também guarda uma cópia sozinho de tempos em tempos e oferece recuperar se fechar de repente.'],
    ['Abrir de novo', 'Os últimos projetos ficam em Acesso rápido, no menu principal. Carregar projeto abre qualquer outro arquivo .emproj.'],
    ['Começar por um modelo', 'Depois de Iniciar projeto, passe o mouse sobre um modelo para ver a prévia e clique nele. Escolha seus vídeos ou abra com os exemplos e depois arraste cada vídeo da biblioteca para cima do exemplo. Para criar o seu, monte um projeto e use Arquivo, Salvar como modelo.'],
    ['Guardar em outro disco', 'Em Configurações, Armazenamento, escolha a pasta dos vídeos e a pasta de trabalho, onde ficam os proxies e os componentes baixados. Para levar o próprio programa a outro disco, clique em Mudar na linha O programa: projetos e ajustes continuam.'],
    ['Achar qualquer coisa', 'Aperte {search} e escreva o que você quer fazer, como “legenda” ou “tirar o fundo”. O programa mostra a ferramenta e abre o lugar certo.'],
  ]],
  ['record', 'Gravar tela', ['gravar'], [
    ['Começar a gravar', 'Clique em Gravar na biblioteca, ou em Gravar tela no menu principal. Escolha a tela inteira, uma janela, uma área ou só a webcam. Os arquivos ficam na pasta dos vídeos, que você escolhe em Configurações, Armazenamento.'],
    ['Terminar e pausar', '{recordKey} começa e termina e {pauseKey} pausa, mesmo com outro programa na frente. As teclas mudam em Atalhos, na janela de gravação. A gravação entra sozinha na linha do tempo.'],
    ['Webcam no canto', 'A webcam é gravada em um arquivo separado e entra em uma camada própria. Depois de gravar você ainda pode mudar o lugar, o tamanho e a forma.'],
    ['Zoom nos cliques', 'O programa anota onde você clicou e aproxima a imagem nesses momentos. O zoom fica em quadros-chave, fáceis de mudar ou apagar. Só vale para gravações feitas aqui.'],
    ['Teleprompter', 'Cole o seu roteiro na janela de gravação. Ele rola enquanto você fala e não aparece no vídeo quando o Edit Master está encolhido.'],
    ['Ficou travando', 'Em Mais opções, use 30 quadros por segundo e um tamanho menor. O gravador é opcional e pode ser desligado em Configurações, Componentes.'],
  ]],
  ['cut', 'Cortar', ['cortar'], [
    ['Dividir', 'Leve o cursor até o ponto e use a tesoura ou a tecla {split}. {trimStart} tira o que vem antes do cursor, {trimEnd} tira o que vem depois.'],
    ['Aparar', 'Puxe a borda do clipe. O monitor mostra o quadro da borda enquanto você puxa.'],
    ['Rodar com J, K e L', '{shuttleForward} toca para frente, {shuttleBack} toca para trás e {shuttleStop} para. Aperte de novo para ir mais rápido.'],
    ['Trocar o pedaço sem mexer no corte', 'Segure Alt e arraste o clipe. O corte fica no lugar e muda só a parte do arquivo que aparece.'],
    ['Tirar silêncios', 'Selecione o clipe. No modo profissional, abra a aba Som; no iniciante, a aba Cortar. Meça primeiro para ver quanto vai sair.'],
    ['Cortar pela fala', 'Em Legendas, Cortar pela fala, transcreva o vídeo, marque as palavras com o mouse e corte. O vídeo é cortado junto.'],
    ['Cortar por cena', 'Clique no clipe com o botão direito, ou use a aba Movimento, para dividir o vídeo onde a imagem muda.'],
  ]],
  ['text', 'Texto', ['texto'], [
    ['Títulos', 'Escolha um modelo em Texto. Mova e gire direto no monitor. Fonte, contorno, sombra e animação ficam nos ajustes do texto.'],
    ['Texto transparente e em 3D', 'Selecione o texto. Opacidade fica junto da cor. Em Giro 3D, Pitch inclina o texto para cima ou para baixo e Yaw vira para os lados, como uma placa.'],
    ['Textos e fontes', 'Em Texto, Meus textos, importe fontes TTF, OTF ou WOFF e guarde o estilo de um texto pronto. Clique com o botão direito em um estilo para salvar em arquivo e mandar para outra pessoa.'],
    ['Memes', 'Em Texto, Memes, procure imagens livres ou abra a busca no navegador. A imagem que você salvar pode ser guardada em Meus memes, e em Desenhar você escreve e desenha por cima dela.'],
    ['GIFs', 'Em Elementos, GIFs, há figurinhas animadas prontas e uma busca por GIFs livres. O GIF entra por cima do vídeo e se repete enquanto o bloco durar: puxe a borda para aumentar. Os que você baixar podem ficar em Meus GIFs.'],
  ]],
  ['captions', 'Legendas', ['legendas'], [
    ['Legenda automática', 'Em Legendas, Criar, escolha o idioma e clique em Legendar a fala. O Whisper ouve o áudio neste computador, sem chave. Se ele errar muito, escolha uma precisão maior.'],
    ['Palavra destacada', 'Em Legendas, Estilo, ligue Destacar a palavra falada. Funciona nas legendas criadas pelo programa, que conhecem o tempo de cada palavra.'],
    ['Dois idiomas', 'Em Legendas, Outro idioma, escolha os dois idiomas e clique em Traduzir legendas. A tradução é feita neste computador e entra embaixo da original.'],
    ['Hesitações', 'Em Legendas, Cortar pela fala, clique em Marcar hesitações. O programa marca “é”, “hum” e palavras repetidas, e você confere antes de cortar.'],
    ['Cortes curtos', 'Em Legendas, Cortes curtos, o programa lê a fala de um vídeo longo e sugere trechos que funcionam sozinhos. Veja cada um no monitor e exporte só os bons, já em pé e com legenda. A escolha é pela fala, sem inteligência artificial na internet.'],
  ]],
  ['effects', 'Transições e efeitos', ['transicoes'], [
    ['Transições', 'Escolha uma transição: ela entra no corte mais perto do cursor. O losango entre dois clipes também abre a biblioteca.'],
    ['Importar transições', 'Em Transições, Minhas, importe arquivos .glsl. O site gl-transitions tem muitos, gratuitos. Eles aparecem com prévia, como os que já vêm prontos.'],
    ['Importar efeitos', 'Em Efeitos, Meus, importe um .glsl do Shadertoy que use uma imagem só. Você também pode guardar os filtros e efeitos de um clipe para usar em outros vídeos.'],
    ['É seguro?', 'Estes arquivos só desenham na tela. Eles não conseguem abrir outros arquivos, usar a internet nem rodar programas. Um arquivo com erro ou pesado demais é recusado na importação.'],
    ['Animações prontas', 'Em Elementos, Animações, há títulos, nomes na tela, contadores e fundos que se mexem. Clique para colocar no cursor e mude textos, cores e medidas em Ajustes. O Claude Code também pode escrever outras para você.'],
    ['Esconder rostos e placas', 'Em Efeitos, Esconder rosto ou placa, o programa procura os rostos e o desfoque acompanha cada um. Para uma placa, desenhe um quadro em volta. Assista antes de publicar: um rosto de lado, longe ou coberto pode escapar.'],
    ['Minha marca', 'Em Elementos, Minha marca, guarde a logo, as cores, a fonte, a abertura e o encerramento. Um clique coloca tudo no vídeo aberto.'],
  ]],
  ['color', 'Cor', ['cor'], [
    ['Cor', 'A aba Cor tem luz, curvas, cores por tom, rodas e LUT. Um filtro pronto pode ser usado junto.'],
    ['Medidores', 'Em Cor, Medidores, veja a luz e as cores do quadro em gráficos. Assim dá para conferir sem depender da tela.'],
    ['Igualar a cor', 'Selecione o clipe, coloque o cursor sobre ele e escolha em Igualar com qual clipe ele deve combinar.'],
  ]],
  ['image', 'Imagem e movimento', ['movimento'], [
    ['Fundo verde', 'Na aba Básico, em Fundo, ligue o fundo verde e clique na cor dentro do monitor. Remover fundo recorta pessoas sem tela verde.'],
    ['Quadros-chave', 'O losango ao lado de cada ajuste marca o valor naquele instante. Marque outro valor mais à frente e o programa faz o caminho entre os dois.'],
    ['Giro 3D', 'Na aba Básico, em Giro 3D, incline e vire a imagem. Marque um quadro-chave no começo e outro no fim para ela girar sozinha. Também há entradas e movimentos prontos em 3D nas animações.'],
    ['Gráfico do movimento', 'Na aba Movimento, arraste os pontos e as alças do gráfico para deixar o caminho mais suave ou mais brusco.'],
    ['Várias camadas', 'O que está na faixa de cima cobre o que está embaixo. Mesclagem, máscara e opacidade mudam como elas se misturam.'],
    ['Clipe composto', 'Junte vários clipes em um só com {compound}. Dois cliques abrem o que está dentro para editar; Voltar, no alto da linha do tempo, sai dele.'],
    ['Várias câmeras', 'Selecione as gravações da mesma cena e clique com o botão direito e escolha Juntar câmeras. O programa alinha todas pelo som, e você troca de câmera com um clique enquanto assiste.'],
    ['Vídeo escuro com ruído', 'Na aba Velocidade, em Tratamentos, use Reduzir ruído da imagem. O programa cria uma cópia tratada e guarda o original.'],
  ]],
  ['sound', 'Áudio', ['musica'], [
    ['Músicas e efeitos prontos', 'Em Áudio, abra Músicas ou Efeitos. O triângulo toca para você ouvir, o + coloca no cursor e também dá para arrastar. Todos são livres para qualquer vídeo, sem precisar dar crédito.'],
    ['Meus sons', 'Guarde aqui os sons que você baixou, como memes e músicas. Eles ficam disponíveis em todos os projetos.'],
    ['Músicas de outros sites', 'Baixe a música, guarde em Meus sons e leia as regras do site. As da NCS podem ser usadas em vídeos do YouTube e de redes sociais com o crédito que eles pedem. Uma música famosa sem licença pode bloquear o seu vídeo.'],
    ['Volume e fades', 'Selecione o clipe e abra Som. Reduzir ruído e igualar volume criam uma cópia tratada; o original fica guardado.'],
    ['Música com fala', 'Selecione a música e use Abaixar quando alguém fala.'],
    ['Narração', 'Em Áudio, Narração, grave enquanto o monitor passa a montagem.'],
    ['Separar voz e música', 'Selecione o clipe, abra Som e clique em Separar voz e música. O programa cria duas faixas, a voz e o resto, neste computador.'],
    ['Batidas', 'Marcar batidas coloca marcadores no ritmo da música, e os cortes encaixam neles.'],
  ]],
  ['export', 'Exportar', ['exportar', 'miniatura'], [
    ['Qual formato', 'MP4 em H.264 abre em qualquer lugar. H.265 gera arquivo menor, mas aparelhos antigos podem não abrir.'],
    ['Só um pedaço', 'Marque o começo com {rangeFrom} e o fim com {rangeTo}. Na exportação, escolha esse trecho.'],
    ['Para o TikTok e o Reels', 'Comece um projeto vertical, ou troque o formato no monitor. Seguir e reenquadrar acompanha a pessoa quando o vídeo original é horizontal.'],
    ['Vários vídeos de uma vez', 'Clique em Pôr na fila para guardar uma exportação e montar outra, com outro formato ou trecho. A fila faz uma de cada vez.'],
    ['Para outro editor', 'Escolha MOV e, em Avançado, ProRes para levar o vídeo a outro programa com a melhor qualidade. O arquivo fica bem maior.'],
    ['Mais rápido', 'Se a placa de vídeo souber converter, ela aparece em Avançado, em Quem faz a conversão. Se não aparecer, o motivo fica escrito ali.'],
    ['O mesmo vídeo em vários formatos', 'Em Exportar também em, marque os outros formatos. Sai um arquivo para cada um, e a imagem pode ser cortada, ter o fundo desfocado ou seguir a pessoa.'],
    ['Miniatura', 'Em Exportar, clique em Criar miniatura, ou aperte {thumbnail}. Escolha o momento e um modelo, escreva o título e salve em JPG ou PNG.'],
  ]],
  ['look', 'Tela e aparência', ['personalizar'], [
    ['Tela cheia ou janela', '{window} alterna entre tela cheia e janela. Em Configurações, Painéis e janelas, também existe a janela sem borda.'],
    ['Engrenagem', 'As configurações abrem pela engrenagem no canto de cima. O lado dela muda em Configurações, Painéis e janelas.'],
    ['Temas', 'Em Configurações, Personalização, escolha um tema, crie o seu ou use cantos retos ou redondos. Fontes e papel de parede têm abas próprias.'],
    ['Animações', 'O perfil Completo usa todas as animações. Em Otimização dá para escolher menos, ou desligar. Em Personalização, você decide se a logo do menu principal acompanha o mouse, vira para o lado oposto ou fica parada.'],
  ]],
  ['claude', 'Editar com Claude ou ChatGPT', [], [
    ['O que é', 'O Claude, da Anthropic, e o ChatGPT, da OpenAI, podem mexer no Edit Master deste computador para você. Vem desligado e é opcional.'],
    ['Como ligar', 'Em Configurações, Claude e ChatGPT, o programa mostra os que já estão instalados. Clique em Conectar. O Claude pede uma confirmação na janela dele. O ChatGPT precisa ser fechado e aberto de novo.'],
    ['Como pedir', 'Escreva na conversa o que você quer e diga onde estão os arquivos, por exemplo: “importe os vídeos da pasta Gravações, corte os silêncios, coloque legendas e uma música calma”.'],
    ['Claude Code', 'O Claude Code conecta com um clique na mesma página. Além de editar, ele escreve animações, efeitos e transições em código dentro do projeto. Peça, por exemplo: “faça o nome do canal sair de trás de uma linha laranja”. O resultado vira um clipe comum, com ajustes para mudar textos e cores.'],
    ['O código é seguro?', 'O código só desenha por cima do vídeo. Ele roda separado do programa: não abre arquivos, não usa a internet e não mexe no computador. Se travar, é interrompido e o resto do vídeo continua.'],
    ['Você continua no comando', 'Cada edição aparece na tela e volta com {undo}. O aviso no alto mostra quem está editando e o que está fazendo, e desliga a integração. O assistente não apaga arquivos do computador e cada exportação ganha um nome novo.'],
    ['Não conectou', 'Deixe a integração ligada, feche o assistente de vez e abra de novo. Se o Edit Master mudar de pasta, clique em Conectar outra vez.'],
  ]],
  ['slow', 'Está lento', [], [
    ['Perfil Ultra leve', 'Em Configurações, Otimização, escolha o perfil Ultra leve. Ele desliga o que mais pesa na prévia; a exportação continua completa.'],
    ['Placa de vídeo dedicada', 'Em notebook com duas placas, o programa mede as duas e fica com a mais rápida. Em Configurações, Otimização, você vê as placas e pode escolher.'],
    ['Abrir mais rápido', 'Em Otimização, Ficar em segundo plano deixa o programa pronto depois de fechado. O ícone perto do relógio abre de novo ou sai de vez.'],
    ['Vídeo em 4K', 'O programa cria um proxy para arquivos grandes: uma cópia menor, usada só enquanto você edita. A exportação sempre usa o original.'],
    ['Deu defeito', 'Em Configurações, Sobre, abra o Diagnóstico completo. Ele testa o programa inteiro e gera um relatório com o lugar de cada falha.'],
  ]],
];

const OWN_KEYS = { recordKey: () => getSettings().recorder.keyToggle, pauseKey: () => getSettings().recorder.keyPause };
/** `{split}` in a text becomes the key that the person uses for that command. */
const withKeys = text => t(text, Object.fromEntries([...text.matchAll(/\{(\w+)\}/g)].map(([, id]) => [id, OWN_KEYS[id]?.() || showKeys(id) || t(COMMANDS[id][0])])));

const pick = names => names[{ en: 1, es: 2 }[getLanguage()] || 0];

/** Each language has a film of its own, with the program and the voice in that language. */
const TONGUES = { en: 'en', es: 'es' };
const filmOf = lesson => { const tongue = TONGUES[getLanguage()] || 'pt'; const name = tongue === 'pt' ? lesson.id : `${lesson.id}.${tongue}`; return { ...lesson.films[tongue], file: `${name}.mp4`, art: `${name}.jpg` }; };

/** How loud the voice and the music are, the same for every lesson. */
function useLoudness(video, source) {
  const { volume, muted } = useSettings().lessons; const [silenced, setSilenced] = useState(false); const quiet = muted || silenced || !volume;
  useEffect(() => {
    const picture = video.current; if (!picture) return undefined;
    // A window that has not been touched yet may refuse sound: the lesson starts without it and the button turns it on.
    let gone = false; picture.play().catch(error => { if (!gone && error.name === 'NotAllowedError') { setSilenced(true); picture.muted = true; picture.play().catch(() => {}); } });
    return () => { gone = true; };
  }, [video, source]);
  useEffect(() => { const picture = video.current; if (picture) { picture.volume = volume; picture.muted = quiet; } }, [video, volume, quiet, source]);
  return { volume, quiet, change: value => { setSilenced(false); setSettings('lessons', value); } };
}

/** The speaker: a click silences voice and music, the bar beside it sets how loud they are. */
function LessonSound({ sound: { volume, quiet, change } }) {
  const Icon = quiet ? VolumeX : volume < 0.5 ? Volume1 : Volume2; const share = quiet ? 0 : Math.round(volume * 100); const name = quiet ? t('Ativar o som da aula') : t('Silenciar a aula');
  return <div className="lesson-sound"><Button icon={Icon} kind="tool" aria-label={name} aria-pressed={quiet} title={name} onClick={() => change(quiet ? { muted: false, volume: volume || 0.8 } : { muted: true })}/><input type="range" min="0" max="100" step="5" value={share} style={{ '--from': '0%', '--to': `${share}%` }} aria-label={t('Volume da voz e da música')} title={`${share}%`} onChange={event => change({ volume: event.target.value / 100, muted: event.target.value === '0' })}/></div>;
}

/** One lesson: the recording and, below it, what is happening at that moment. */
function Lesson({ lesson, onBack }) {
  const { file, steps } = filmOf(lesson); const path = S.useStore(s => s.lessons?.[file]);
  const video = useRef(null); const [now, setNow] = useState(0);
  // First straight from the disk; if the player refuses, the same bytes by another way.
  const [source, setSource] = useState(null); const [problem, setProblem] = useState('');
  useEffect(() => { setSource(path ? fileUrl(path) : null); setProblem(''); }, [path]);
  useEffect(() => () => { if (source?.startsWith('blob:')) URL.revokeObjectURL(source); }, [source]);
  const refused = async () => {
    const error = video.current?.error; const reason = `${error?.code || '?'} ${error?.message || ''}`.trim();
    command('write_runtime_diagnostic', { message: `Aula ${file} (${source.startsWith('blob:') ? 'memória' : 'arquivo'}): ${reason}` }).catch(() => {});
    if (source.startsWith('blob:')) { setProblem(reason); return; }
    try { setSource(URL.createObjectURL(new Blob([await engine('lesson_bytes', { name: file })], { type: 'video/mp4' }))); } catch (failure) { setProblem(errorText(failure)); }
  };
  const sound = useLoudness(video, source);
  const step = steps.findLastIndex(([at]) => now >= at - 0.05);
  const go = at => { if (!video.current) return; video.current.currentTime = at + 0.01; video.current.play().catch(() => {}); };
  return <div className="lesson">
    <header><Button icon={ArrowLeft} kind="tool" aria-label={t('Voltar')} title={t('Voltar')} onClick={onBack}/><h3>{pick(lesson.name)}</h3>{path && !problem && <LessonSound sound={sound}/>}</header>
    {!path ? <div className="lesson-missing"><p>{t('Esta aula ainda não está neste computador.')}</p><Component id="aulas" short/></div>
      : problem ? <div className="lesson-missing"><p>{t('O vídeo está aqui, mas não abriu nesta janela.')}</p><div className="buttons"><Button kind="primary" onClick={() => command('open_lesson', { name: file }).catch(failure => S.fail(t('Não foi possível abrir a aula.'), failure))}>{t('Abrir no reprodutor do Windows')}</Button><Component id="aulas"/></div><small>{problem}</small></div>
        : source && <video ref={video} key={source} src={source} controls playsInline disablePictureInPicture controlsList="nodownload noremoteplayback" aria-label={pick(lesson.name)} onTimeUpdate={event => setNow(event.currentTarget.currentTime)} onError={refused}/>}
    <p className="lesson-now" aria-live="off">{steps[Math.max(0, step)][1]}</p>
    <ol>{steps.map(([at, text], index) => <li key={at}><button type="button" className={cx(index === step && 'active')} onClick={() => go(at)}><time>{formatTime(at)}</time><span>{text}</span></button></li>)}</ol>
  </div>;
}

/** The recordings of one subject, above its short answers. */
function Lessons({ ids, onOpen }) {
  const paths = S.useStore(s => s.lessons);
  return <ul className="lessons">{LESSONS.filter(item => ids.includes(item.id)).map(item => { const { art, length } = filmOf(item); return <li key={item.id}><button type="button" onClick={() => onOpen(item.id)}><span className="lesson-art">{paths?.[art] && <img src={fileUrl(paths[art])} alt=""/>}<Play aria-hidden/><small>{formatTime(length)}</small></span><span className="lesson-about"><b>{pick(item.name)}</b><small>{pick(item.about)}</small></span></button></li>; })}</ul>;
}

export default function HelpCenter({ start = 'start', lesson: first = null }) {
  const [active, setActive] = useState(() => TOPICS.find(item => item[2].includes(first))?.[0] || start); const [open, setOpen] = useState(first);
  useEffect(() => { stopSound(); S.getPlayer()?.pause(); S.loadLessons(); }, []);
  const topic = TOPICS.find(item => item[0] === active);
  const lesson = LESSONS.find(item => item.id === open);
  const names = [...TOPICS.map(([id, name]) => [id, name]), ['keys', 'Atalhos']];
  return <>
    <nav className="settings-nav" aria-label={t('Assuntos')}><div role="tablist" aria-orientation="vertical">{names.map(([id, name]) => <button type="button" role="tab" key={id} aria-selected={active === id} className={cx(active === id && 'active')} onClick={() => { setActive(id); setOpen(null); }}><span>{t(name)}</span></button>)}</div></nav>
    <div className="settings-page help-page" key={`${active}${open}`}>
      {lesson ? <Lesson lesson={lesson} onBack={() => setOpen(null)}/> : !topic ? <ul className="help-keys">{Object.keys(COMMANDS).filter(id => showKeys(id)).map(id => <li key={id}><span>{t(COMMANDS[id][0])}</span><kbd>{showKeys(id)}</kbd></li>)}</ul>
        : <>{topic[2].length > 0 && <Lessons ids={topic[2]} onOpen={setOpen}/>}<dl>{topic[3].map(([name, text]) => <div key={name}><dt>{t(name)}</dt><dd>{withKeys(text)}</dd></div>)}</dl></>}
    </div>
  </>;
}
