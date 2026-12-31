// What each version brought, for Configurações › Sobre. The installed version must have its own entry: `changes.test.js` checks it.
// Each line is [português, English, español], short and in the words of who edits.
export const CHANGES = [
  { version: '1.0.2', items: [
    ['Escolha a pasta e o disco dos seus vídeos em Armazenamento, e também o disco da pasta de trabalho, com os proxies e os componentes baixados.',
      'Choose the folder and the drive of your videos in Storage, and also the drive of the working folder, with the proxies and the downloaded components.',
      'Elige la carpeta y el disco de tus vídeos en Almacenamiento, y también el disco de la carpeta de trabajo, con los proxies y los componentes descargados.'],
    ['Mude o Edit Master para outro disco sem desinstalar. Projetos e ajustes continuam.',
      'Move Edit Master to another drive without uninstalling. Projects and settings stay.',
      'Mueve Edit Master a otro disco sin desinstalarlo. Los proyectos y los ajustes se conservan.'],
    ['O Claude Code se conecta com um clique e escreve efeitos, transições e animações em código dentro do seu projeto. Você ajusta e exporta como qualquer clipe.',
      'Claude Code connects with one click and writes effects, transitions and animations in code inside your project. You adjust and export them like any clip.',
      'Claude Code se conecta con un clic y escribe efectos, transiciones y animaciones en código dentro de tu proyecto. Los ajustas y exportas como cualquier clip.'],
    ['As aulas da Ajuda mostram o programa em inglês e em espanhol quando esse é o seu idioma.',
      'The Help lessons show the program in English when that is your language.',
      'Las clases de Ayuda muestran el programa en español cuando ese es tu idioma.'],
    ['A logo do menu principal acompanha o mouse. Em Personalização dá para inverter ou deixar parada.',
      'The logo of the main menu follows the mouse. In Personalization you can reverse it or keep it still.',
      'El logo del menú principal sigue al ratón. En Personalización puedes invertirlo o dejarlo quieto.'],
    ['“Cópias leves” agora se chamam proxy, o nome usado nos outros editores.',
      '“Light copies” are now called proxies, the name other editors use.',
      'Las “copias ligeras” ahora se llaman proxy, el nombre que usan los otros editores.'],
    ['Corrigido: a lista de legendas mostra a frase inteira, e o botão Meus GIFs fica no lugar.',
      'Fixed: the caption list shows the whole sentence, and the My GIFs button stays in place.',
      'Corregido: la lista de subtítulos muestra la frase entera, y el botón Mis GIFs se queda en su sitio.'],
  ] },
  { version: '1.0.1', items: [
    ['As 12 aulas da Ajuda ganharam narração em português, inglês e espanhol.', 'The 12 Help lessons got narration in Portuguese, English and Spanish.', 'Las 12 clases de Ayuda tienen narración en portugués, inglés y español.'],
    ['GIFs em Elementos: prontos, da internet e os seus.', 'GIFs in Elements: ready-made, from the internet and your own.', 'GIFs en Elementos: listos, de internet y los tuyos.'],
    ['A linha do tempo vai e volta livremente, também com o vídeo tocando.', 'The timeline goes back and forward freely, also while the video plays.', 'La línea de tiempo avanza y retrocede libremente, también con el vídeo en marcha.'],
    ['A versão nova se instala sozinha quando o programa abre.', 'A new version installs by itself when the program opens.', 'La versión nueva se instala sola al abrir el programa.'],
  ] },
  { version: '1.0.0', items: [
    ['16 modelos de vídeo com prévia em movimento.', '16 video templates with moving previews.', '16 plantillas de vídeo con vista previa en movimiento.'],
    ['Atualizações assinadas pelo GitHub.', 'Signed updates through GitHub.', 'Actualizaciones firmadas por GitHub.'],
    ['Claude e ChatGPT podem editar com você.', 'Claude and ChatGPT can edit with you.', 'Claude y ChatGPT pueden editar contigo.'],
    ['Atalhos do gravador de tela com qualquer programa na frente.', 'Screen recorder shortcuts with any program in front.', 'Atajos del grabador de pantalla con cualquier programa delante.'],
  ] },
];
const column = { en: 1, es: 2 };
/** [[version, texts]] in the language of the interface, the installed one first. */
export function changesOf(version, language) {
  const at = CHANGES.findIndex(item => item.version === version);
  return CHANGES.slice(Math.max(0, at)).map(item => [item.version, item.items.map(texts => texts[column[language] || 0])]);
}
