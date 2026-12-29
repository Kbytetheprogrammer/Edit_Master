// Help: short answers, by subject, with the shortcuts the person really has.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import { LESSONS } from './core/lessons.js';
import { formatTime } from './core/time.js';
import { fileUrl } from './api.js';
import * as S from './ui/store.js';
import { join, stopSound } from './ui/Sounds.jsx';
import { COMMANDS, showKeys } from './ui/commands.js';
import { Button, cx } from './ui/kit.jsx';
import { getLanguage, t } from './ui/text.js';

const TOPICS = [
  ['Começar', [
    ['Primeiro vídeo', 'No menu principal, clique em Iniciar projeto e escolha o formato. No editor, importe seus arquivos, clique no + de cada um para montar, corte o que sobrar e use Exportar.'],
    ['Os dois modos', 'O modo iniciante mostra um passo por vez, nas abas de cima. O modo profissional mostra tudo na tela. A troca fica no alto e não mexe no projeto: a seleção, o cursor e o desfazer continuam iguais.'],
    ['Trazer arquivos', 'Use Importar na biblioteca ou solte os arquivos na janela. Os originais nunca são alterados.'],
    ['Montar', 'Arraste da biblioteca para a linha do tempo, ou clique no + do arquivo. A faixa Principal junta os clipes sem deixar buraco enquanto o ímã estiver ligado. Solte na linha “Nova camada” para pôr algo por cima.'],
    ['Salvar', 'Salvar grava o projeto e copia as mídias para uma pasta ao lado dele. O programa também guarda uma cópia sozinho de tempos em tempos e oferece recuperar se fechar de repente.'],
    ['Abrir de novo', 'Os últimos projetos ficam em Acesso rápido, no menu principal. Carregar projeto abre qualquer outro arquivo .emproj.'],
    ['Começar por um modelo', 'Depois de Iniciar projeto, escolha um modelo pronto. Para criar o seu, monte um projeto e use Arquivo, Salvar como modelo.'],
  ]],
  ['Cortar', [
    ['Dividir', 'Leve o cursor até o ponto e use a tesoura ou a tecla {split}. {trimStart} tira o que vem antes do cursor, {trimEnd} tira o que vem depois.'],
    ['Aparar', 'Puxe a borda do clipe. O monitor mostra o quadro da borda enquanto você puxa.'],
    ['Tirar silêncios', 'Selecione o clipe. No modo profissional, abra a aba Som; no iniciante, a aba Cortar. Meça primeiro para ver quanto vai sair.'],
    ['Cortar pela fala', 'Em Legendas, Cortar pela fala, transcreva o vídeo, marque as palavras com o mouse e corte. O vídeo é cortado junto.'],
    ['Cortar por cena', 'Clique no clipe com o botão direito, ou use a aba Movimento, para dividir o vídeo onde a imagem muda.'],
  ]],
  ['Texto e legendas', [
    ['Títulos', 'Escolha um modelo em Texto. Mova e gire direto no monitor. Fonte, contorno, sombra e animação ficam nos ajustes do texto.'],
    ['Legenda automática', 'Em Legendas, Criar, escolha o idioma e clique em Legendar a fala. O Whisper ouve o áudio neste computador, sem chave. Se ele errar muito, escolha uma precisão maior.'],
    ['Palavra destacada', 'Em Legendas, Estilo, ligue Destacar a palavra falada. Funciona nas legendas criadas pelo programa, que conhecem o tempo de cada palavra.'],
    ['Dois idiomas', 'Em Legendas, Outro idioma, escolha os dois idiomas e clique em Traduzir legendas. A tradução é feita neste computador e entra embaixo da original.'],
  ]],
  ['Imagem', [
    ['Cor', 'A aba Cor tem luz, curvas, cores por tom, rodas e LUT. Um filtro pronto pode ser usado junto.'],
    ['Fundo verde', 'Na aba Básico, em Fundo, ligue o fundo verde e clique na cor dentro do monitor. Remover fundo recorta pessoas sem tela verde.'],
    ['Transições', 'Escolha uma transição: ela entra no corte mais perto do cursor. O losango entre dois clipes também abre a biblioteca.'],
    ['Quadros-chave', 'O losango ao lado de cada ajuste marca o valor naquele instante. Marque outro valor mais à frente e o programa faz o caminho entre os dois.'],
    ['Várias camadas', 'O que está na faixa de cima cobre o que está embaixo. Mesclagem, máscara e opacidade mudam como elas se misturam.'],
  ]],
  ['Som', [
    ['Músicas e efeitos prontos', 'Em Áudio, abra Músicas ou Efeitos. O triângulo toca para você ouvir, o + coloca no cursor e também dá para arrastar. Todos são livres para qualquer vídeo, sem precisar dar crédito.'],
    ['Meus sons', 'Guarde aqui os sons que você baixou, como memes e músicas. Eles ficam disponíveis em todos os projetos.'],
    ['Músicas de outros sites', 'Baixe a música, guarde em Meus sons e leia as regras do site. As da NCS podem ser usadas em vídeos do YouTube e de redes sociais com o crédito que eles pedem. Uma música famosa sem licença pode bloquear o seu vídeo.'],
    ['Volume e fades', 'Selecione o clipe e abra Som. Reduzir ruído e igualar volume criam uma cópia tratada; o original fica guardado.'],
    ['Música com fala', 'Selecione a música e use Abaixar quando alguém fala.'],
    ['Narração', 'Em Áudio, Narração, grave enquanto o monitor passa a montagem.'],
    ['Batidas', 'Marcar batidas coloca marcadores no ritmo da música, e os cortes encaixam neles.'],
  ]],
  ['Trazer os seus', [
    ['Transições', 'Em Transições, Minhas, importe arquivos .glsl. O site gl-transitions tem muitos, gratuitos. Eles aparecem com prévia, como os que já vêm prontos.'],
    ['Efeitos', 'Em Efeitos, Meus, importe um .glsl do Shadertoy que use uma imagem só. Você também pode guardar os filtros e efeitos de um clipe para usar em outros vídeos.'],
    ['Textos e fontes', 'Em Texto, Meus textos, importe fontes TTF, OTF ou WOFF e guarde o estilo de um texto pronto. Clique com o botão direito em um estilo para salvar em arquivo e mandar para outra pessoa.'],
    ['É seguro?', 'Estes arquivos só desenham na tela. Eles não conseguem abrir outros arquivos, usar a internet nem rodar programas. Um arquivo com erro ou pesado demais é recusado na importação.'],
  ]],
  ['Exportar', [
    ['Qual formato', 'MP4 em H.264 abre em qualquer lugar. H.265 gera arquivo menor, mas aparelhos antigos podem não abrir.'],
    ['Só um pedaço', 'Marque o começo com {rangeFrom} e o fim com {rangeTo}. Na exportação, escolha esse trecho.'],
    ['Para o TikTok e o Reels', 'Comece um projeto vertical, ou troque o formato no monitor. Seguir e reenquadrar acompanha a pessoa quando o vídeo original é horizontal.'],
    ['Mais rápido', 'Se a placa de vídeo souber converter, ela aparece em Avançado, em Quem faz a conversão.'],
  ]],
  ['Tela e aparência', [
    ['Tela cheia ou janela', '{window} alterna entre tela cheia e janela. Em Configurações, Painéis e janelas, também existe a janela sem borda.'],
    ['Engrenagem', 'As configurações abrem pela engrenagem no canto de cima. O lado dela muda em Configurações, Painéis e janelas.'],
    ['Temas', 'Em Configurações, Personalização, escolha um tema, crie o seu ou use cantos retos ou redondos. Fontes e papel de parede têm abas próprias.'],
    ['Animações', 'O perfil Completo usa todas as animações. Em Otimização dá para escolher menos, ou desligar.'],
  ]],
  ['Está lento', [
    ['Perfil Ultra leve', 'Em Configurações, Otimização, escolha o perfil Ultra leve. Ele desliga o que mais pesa na prévia; a exportação continua completa.'],
    ['Vídeo em 4K', 'O programa cria uma prévia leve para arquivos grandes. A exportação sempre usa o original.'],
    ['Deu defeito', 'Em Configurações, Sobre, abra o Diagnóstico completo. Ele testa o programa inteiro e gera um relatório com o lugar de cada falha.'],
  ]],
];

/** `{split}` in a text becomes the key that the person uses for that command. */
const withKeys = text => t(text, Object.fromEntries([...text.matchAll(/\{(\w+)\}/g)].map(([, id]) => [id, showKeys(id) || t(COMMANDS[id][0])])));

const pick = names => names[{ en: 1, es: 2 }[getLanguage()] || 0];

/** One lesson: the recording and, below it, what is happening at that moment. */
function Lesson({ lesson, folder, onBack, onNext }) {
  const video = useRef(null); const [now, setNow] = useState(0); const [lost, setLost] = useState(false);
  const step = lesson.steps.findLastIndex(([at]) => now >= at - 0.05);
  const go = at => { video.current.currentTime = at + 0.01; video.current.play().catch(() => {}); };
  return <div className="lesson">
    <header><Button icon={ArrowLeft} kind="tool" aria-label={t('Voltar')} title={t('Voltar')} onClick={onBack}/><h3>{pick(lesson.name)}</h3>{onNext && <Button onClick={onNext}>{t('Próxima aula')}</Button>}</header>
    {lost ? <p className="problem">{t('O vídeo desta aula não está instalado. Abra o setup de novo para repor.')}</p>
      : <video ref={video} src={fileUrl(join(folder, 'aulas', `${lesson.id}.webm`))} controls autoPlay muted disablePictureInPicture controlsList="nodownload noremoteplayback" aria-label={pick(lesson.name)} onTimeUpdate={event => setNow(event.currentTarget.currentTime)} onError={() => setLost(true)}/>}
    <p className="lesson-now" aria-live="off">{pick(lesson.steps[Math.max(0, step)][1])}</p>
    <ol>{lesson.steps.map(([at, text], index) => <li key={at}><button type="button" className={cx(index === step && 'active')} onClick={() => go(at)}><time>{formatTime(at)}</time><span>{pick(text)}</span></button></li>)}</ol>
  </div>;
}
function Lessons() {
  const library = S.useStore(s => s.sounds); const [open, setOpen] = useState(null);
  useEffect(() => { stopSound(); S.getPlayer()?.pause(); if (!S.getState().sounds) S.loadSounds(); }, []);
  if (!library) return null;
  const index = LESSONS.findIndex(item => item.id === open);
  if (index >= 0) return <Lesson key={open} lesson={LESSONS[index]} folder={library.folder} onBack={() => setOpen(null)} onNext={LESSONS[index + 1] && (() => setOpen(LESSONS[index + 1].id))}/>;
  return <ul className="lessons">{LESSONS.map(item => <li key={item.id}><button type="button" onClick={() => setOpen(item.id)}><span className="lesson-art"><img src={fileUrl(join(library.folder, 'aulas', `${item.id}.jpg`))} alt=""/><Play aria-hidden/><small>{formatTime(item.length)}</small></span><b>{pick(item.name)}</b><small>{pick(item.about)}</small></button></li>)}</ul>;
}

export default function HelpCenter({ start = 0 }) {
  const [active, setActive] = useState(start);
  const names = ['Aulas em vídeo', ...TOPICS.map(topic => topic[0]), 'Atalhos'];
  return <>
    <nav className="settings-nav" aria-label={t('Assuntos')}><div role="tablist" aria-orientation="vertical">{names.map((name, index) => <button type="button" role="tab" key={name} aria-selected={active === index} className={cx(active === index && 'active')} onClick={() => setActive(index)}><span>{t(name)}</span></button>)}</div></nav>
    <div className="settings-page help-page" key={active}>
      {active === 0 ? <Lessons/> : active === names.length - 1 ? <ul className="help-keys">{Object.keys(COMMANDS).filter(id => showKeys(id)).map(id => <li key={id}><span>{t(COMMANDS[id][0])}</span><kbd>{showKeys(id)}</kbd></li>)}</ul>
        : <dl>{TOPICS[active - 1][1].map(([name, text]) => <div key={name}><dt>{t(name)}</dt><dd>{withKeys(text)}</dd></div>)}</dl>}
    </div>
  </>;
}
