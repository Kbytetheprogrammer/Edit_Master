// Help: short answers, by subject, with the shortcuts the person really has.
import { useState } from 'react';
import { COMMANDS, showKeys } from './ui/commands.js';
import { cx } from './ui/kit.jsx';
import { t } from './ui/text.js';

const TOPICS = [
  ['Começar', [
    ['Os dois modos', 'O modo iniciante mostra um passo por vez, nas abas de cima. O modo profissional mostra tudo na tela. A troca fica no alto, à direita, e não mexe no projeto: a seleção, o cursor e o desfazer continuam iguais.'],
    ['Trazer arquivos', 'Use Importar na biblioteca ou solte os arquivos na janela. Os originais nunca são alterados.'],
    ['Montar', 'Arraste da biblioteca para a linha do tempo, ou clique no + do arquivo. A faixa Principal junta os clipes sem deixar buraco enquanto o ímã estiver ligado. Solte na linha “Nova camada” para pôr algo por cima.'],
    ['Salvar', 'Salvar grava o projeto e copia as mídias para uma pasta ao lado dele. O programa também guarda uma cópia sozinho de tempos em tempos e oferece recuperar se fechar de repente.'],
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
    ['Volume e fades', 'Selecione o clipe e abra Som. Reduzir ruído e igualar volume criam uma cópia tratada; o original fica guardado.'],
    ['Música com fala', 'Selecione a música e use Abaixar quando alguém fala.'],
    ['Narração', 'Em Áudio, Narração, grave enquanto o monitor passa a montagem.'],
    ['Batidas', 'Marcar batidas coloca marcadores no ritmo da música, e os cortes encaixam neles.'],
  ]],
  ['Exportar', [
    ['Qual formato', 'MP4 em H.264 abre em qualquer lugar. H.265 gera arquivo menor, mas aparelhos antigos podem não abrir.'],
    ['Só um pedaço', 'Marque o começo com {rangeFrom} e o fim com {rangeTo}. Na exportação, escolha esse trecho.'],
    ['Mais rápido', 'Se a placa de vídeo souber converter, ela aparece em Avançado, em Quem faz a conversão.'],
  ]],
  ['Está lento', [
    ['Perfil leve', 'Em Configurações, Otimização, escolha o perfil Leve. Ele desliga o que mais pesa na prévia; a exportação continua completa.'],
    ['Vídeo em 4K', 'O programa cria uma prévia leve para arquivos grandes. A exportação sempre usa o original.'],
    ['Deu defeito', 'Em Configurações, Sobre, abra o Diagnóstico completo. Ele testa o programa inteiro e gera um relatório com o lugar de cada falha.'],
  ]],
];

/** `{split}` in a text becomes the key that the person uses for that command. */
const withKeys = text => t(text, Object.fromEntries([...text.matchAll(/\{(\w+)\}/g)].map(([, id]) => [id, showKeys(id) || t(COMMANDS[id][0])])));

export default function HelpCenter() {
  const [active, setActive] = useState(0);
  const keys = active === TOPICS.length;
  return <>
    <nav className="settings-nav" aria-label={t('Assuntos')}><div role="tablist" aria-orientation="vertical">{[...TOPICS.map(topic => topic[0]), 'Atalhos'].map((name, index) => <button type="button" role="tab" key={name} aria-selected={active === index} className={cx(active === index && 'active')} onClick={() => setActive(index)}><span>{t(name)}</span></button>)}</div></nav>
    <div className="settings-page help-page" key={active}>
      {keys ? <ul className="help-keys">{Object.keys(COMMANDS).filter(id => showKeys(id)).map(id => <li key={id}><span>{t(COMMANDS[id][0])}</span><kbd>{showKeys(id)}</kbd></li>)}</ul>
        : <dl>{TOPICS[active][1].map(([name, text]) => <div key={name}><dt>{t(name)}</dt><dd>{withKeys(text)}</dd></div>)}</dl>}
    </div>
  </>;
}
