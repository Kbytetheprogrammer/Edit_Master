// Everything the person can choose from. Labels are in Portuguese and translated on screen.

/** Numeric settings of a clip. Any of them accepts keyframes. [neutral, min, max, step] */
export const PARAMS = {
  x: [0, -150, 150, 0.1], y: [0, -150, 150, 0.1], scale: [100, 1, 500, 0.5], rotation: [0, -360, 360, 0.5], pitch: [0, -360, 360, 0.5], yaw: [0, -360, 360, 0.5], opacity: [100, 0, 100, 1],
  volume: [100, 0, 300, 1],
  brightness: [0, -100, 100, 1], contrast: [0, -100, 100, 1], saturation: [0, -100, 100, 1], temperature: [0, -100, 100, 1], tint: [0, -100, 100, 1],
  highlights: [0, -100, 100, 1], shadows: [0, -100, 100, 1], hue: [0, -180, 180, 1], fade: [0, 0, 100, 1],
  sharpen: [0, 0, 100, 1], blur: [0, 0, 100, 1], vignette: [0, 0, 100, 1], grain: [0, 0, 100, 1],
  cropL: [0, 0, 95, 0.5], cropR: [0, 0, 95, 0.5], cropT: [0, 0, 95, 0.5], cropB: [0, 0, 95, 0.5],
  // Settings that live inside a part of the clip. They only count while the part exists.
  'text.size': [9, 1, 40, 0.1], 'text.width': [88, 10, 100, 1], 'text.spacing': [0, -10, 80, 1], 'text.line': [120, 70, 250, 1],
  'text.stroke.width': [10, 1, 40, 1], 'text.shadow.blur': [14, 0, 100, 1], 'text.shadow.x': [4, -60, 60, 1], 'text.shadow.y': [4, -60, 60, 1], 'text.shadow.opacity': [80, 0, 100, 1],
  'text.box.opacity': [70, 0, 100, 1], 'text.box.pad': [28, 0, 120, 1], 'text.box.radius': [12, 0, 100, 1],
  'shape.w': [36, 1, 200, 1], 'shape.h': [36, 1, 200, 1], 'shape.stroke.width': [0, 0, 60, 1],
  'mask.w': [60, 1, 200, 1], 'mask.h': [60, 1, 200, 1], 'mask.x': [0, -100, 100, 1], 'mask.y': [0, -100, 100, 1], 'mask.rotation': [0, -180, 180, 1], 'mask.feather': [8, 0, 100, 1],
  'chroma.similarity': [28, 0, 100, 1], 'chroma.smooth': [12, 0, 100, 1], 'chroma.spill': [60, 0, 100, 1], 'filter.amount': [100, 0, 100, 1], 'lut.amount': [100, 0, 100, 1],
};
/** `fx.<effect>` is the strength of one effect of the clip. */
export const settingOf = name => PARAMS[name] || (name.startsWith('fx.') ? [60, 0, 100, 1] : name.startsWith('code.values.') ? [0, -1e6, 1e6, 0.01] : undefined);
export const neutral = name => settingOf(name)?.[0] ?? 0;

export const LOOK_PARAMS = ['brightness', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'hue', 'fade'];
export const HSL_BANDS = [['Vermelho', '#e5484d'], ['Laranja', '#f08c2e'], ['Amarelo', '#e8c532'], ['Verde', '#3fb950'], ['Ciano', '#2fb8c4'], ['Azul', '#3b82f6'], ['Roxo', '#8b5cf6'], ['Magenta', '#e64eb8']];

export const FILTERS = [
  ['cinema', 'Cinema', { contrast: 18, saturation: -12, temperature: 10, shadows: -14, fade: 8 }],
  ['teal', 'Azul e laranja', { contrast: 14, saturation: 12, temperature: 18, tint: -14, shadows: -10 }],
  ['verao', 'Verão', { brightness: 8, saturation: 22, temperature: 24 }],
  ['inverno', 'Inverno', { brightness: 5, saturation: -14, temperature: -30, contrast: 6 }],
  ['vintage', 'Vintage', { contrast: -12, saturation: -26, temperature: 22, fade: 26 }],
  ['noir', 'Noir', { saturation: -100, contrast: 34, shadows: -22 }],
  ['preto', 'Preto e branco suave', { saturation: -100, contrast: 4, fade: 12 }],
  ['vivo', 'Vívido', { saturation: 38, contrast: 12 }],
  ['pastel', 'Pastel', { brightness: 10, contrast: -20, saturation: -10, fade: 18 }],
  ['noite', 'Noite', { brightness: -16, temperature: -34, contrast: 14, saturation: -8 }],
  ['dourado', 'Hora dourada', { temperature: 42, saturation: 14, highlights: 12, tint: 6 }],
  ['floresta', 'Floresta', { tint: -26, saturation: 8, shadows: 10, contrast: 6 }],
  ['neon', 'Neon', { saturation: 46, tint: 28, contrast: 22, temperature: -16 }],
  ['desbotado', 'Desbotado', { fade: 38, saturation: -20, contrast: -8 }],
  ['retrato', 'Retrato', { brightness: 6, highlights: -10, shadows: 16, temperature: 8, saturation: 4 }],
  ['comida', 'Comida', { saturation: 26, temperature: 14, brightness: 8, contrast: 8 }],
  ['drama', 'Dramático', { contrast: 36, shadows: -26, highlights: -10, saturation: -18 }],
  ['rosa', 'Rosé', { tint: 26, temperature: 8, brightness: 6, fade: 10 }],
];

/** The position in the list is the number used by the shader. `heavy` ones read many pixels. */
export const EFFECTS = [
  ['glitch', 'Glitch'], ['rgb', 'Separação RGB'], ['vhs', 'Fita VHS'], ['scan', 'Linhas de TV'], ['shake', 'Tremor'], ['pulse', 'Pulso de zoom'],
  ['pixel', 'Pixelizar'], ['mirror', 'Espelho'], ['kaleido', 'Caleidoscópio'], ['film', 'Filme antigo'], ['glow', 'Brilho difuso', true], ['poster', 'Pôster'],
  ['negative', 'Negativo'], ['sepia', 'Sépia'], ['duotone', 'Duas cores'], ['edges', 'Contorno neon', true], ['halftone', 'Retícula'], ['wave', 'Ondas'],
  ['strobe', 'Flash'], ['night', 'Visão noturna'], ['leak', 'Vazamento de luz'], ['fisheye', 'Olho de peixe'], ['tilt', 'Miniatura', true], ['swirl', 'Redemoinho'],
];
export const effectNumber = id => EFFECTS.findIndex(effect => effect[0] === id);

export const TRANSITIONS = [
  ['fade', 'Dissolver'], ['black', 'Passar pelo preto'], ['white', 'Passar pelo branco'], ['slideL', 'Deslizar para a esquerda'], ['slideR', 'Deslizar para a direita'],
  ['slideU', 'Deslizar para cima'], ['slideD', 'Deslizar para baixo'], ['pushL', 'Empurrar para a esquerda'], ['pushR', 'Empurrar para a direita'],
  ['pushU', 'Empurrar para cima'], ['pushD', 'Empurrar para baixo'], ['wipeL', 'Cortina para a esquerda'], ['wipeR', 'Cortina para a direita'],
  ['wipeU', 'Cortina para cima'], ['wipeD', 'Cortina para baixo'], ['diag', 'Cortina diagonal'], ['circle', 'Abrir em círculo'], ['circleIn', 'Fechar em círculo'],
  ['rect', 'Abrir em retângulo'], ['clock', 'Relógio'], ['blindsH', 'Persianas horizontais'], ['blindsV', 'Persianas verticais'], ['checker', 'Xadrez'],
  ['pixel', 'Pixelizar'], ['zoomIn', 'Aproximar'], ['zoomOut', 'Afastar'], ['blur', 'Desfocar', true], ['spin', 'Girar'], ['glitch', 'Glitch'],
  ['whipL', 'Chicote para a esquerda', true], ['whipR', 'Chicote para a direita', true], ['ripple', 'Ondulação'], ['noise', 'Dissolver em grãos'],
  ['splitH', 'Abrir na horizontal'], ['splitV', 'Abrir na vertical'], ['heart', 'Coração'], ['leak', 'Vazamento de luz'], ['squeeze', 'Espremer'],
];
export const transitionNumber = id => Math.max(0, TRANSITIONS.findIndex(item => item[0] === id));

export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiplicar'], ['screen', 'Tela'], ['overlay', 'Sobrepor'], ['darken', 'Escurecer'], ['lighten', 'Clarear'],
  ['add', 'Somar'], ['difference', 'Diferença'], ['exclusion', 'Exclusão'], ['softlight', 'Luz suave'], ['hardlight', 'Luz direta'], ['dodge', 'Subexposição'], ['burn', 'Superexposição'], ['color', 'Cor'], ['luminosity', 'Luminosidade']];

export const MASKS = [['rect', 'Retângulo'], ['circle', 'Círculo'], ['linear', 'Linear'], ['mirror', 'Faixa'], ['heart', 'Coração'], ['star', 'Estrela']];

export const ANIMATIONS = [['fade', 'Surgir'], ['left', 'Da esquerda'], ['right', 'Da direita'], ['up', 'De baixo'], ['down', 'De cima'], ['zoom', 'Crescer'], ['shrink', 'Encolher'],
  ['pop', 'Saltar'], ['spin', 'Girar'], ['swing', 'Balançar'], ['blur', 'Desfocar'], ['bounce', 'Quicar'], ['turn3d', 'Virar em 3D'], ['tilt3d', 'Levantar em 3D']];
export const TEXT_ANIMATIONS = [['type', 'Máquina de escrever'], ['words', 'Palavra por palavra']];
export const LOOPS = [['', 'Nenhuma'], ['pulse', 'Pulsar'], ['float', 'Flutuar'], ['shake', 'Tremer'], ['rotate', 'Balançar'], ['blink', 'Piscar'], ['sway3d', 'Balançar em 3D'], ['spin3d', 'Girar em 3D']];

export const EASINGS = [['inout', 'Suave'], ['linear', 'Constante'], ['in', 'Acelerar'], ['out', 'Desacelerar'], ['hold', 'Parado']];

export const SPEED_CURVES = [
  ['montagem', 'Montagem', [[0, 1], [0.2, 3.5], [0.45, 0.5], [0.7, 3.5], [1, 1]]],
  ['heroi', 'Herói', [[0, 2.5], [0.3, 2.5], [0.42, 0.4], [0.62, 0.4], [0.75, 2.5], [1, 2.5]]],
  ['bala', 'Bala', [[0, 4], [0.35, 4], [0.45, 0.3], [0.55, 0.3], [0.65, 4], [1, 4]]],
  ['salto', 'Corte rápido', [[0, 1], [0.4, 1], [0.5, 6], [0.6, 1], [1, 1]]],
  ['entrada', 'Entrada rápida', [[0, 5], [0.4, 1], [1, 1]]],
  ['saida', 'Saída rápida', [[0, 1], [0.6, 1], [1, 5]]],
];

export const VOICES = [['', 'Original'], ['grave', 'Grave'], ['aguda', 'Aguda'], ['monstro', 'Monstro'], ['robo', 'Robô'], ['telefone', 'Telefone'], ['eco', 'Eco'], ['caverna', 'Caverna']];

export const SHAPES = [['rect', 'Retângulo'], ['round', 'Retângulo arredondado'], ['circle', 'Círculo'], ['triangle', 'Triângulo'], ['star', 'Estrela'], ['heart', 'Coração'],
  ['arrow', 'Seta'], ['arrow2', 'Seta dupla'], ['line', 'Linha'], ['bubble', 'Balão'], ['hexagon', 'Hexágono'], ['ring', 'Anel']];

export const STICKERS = '😀 😂 😍 😎 🤔 😱 😭 😡 🥳 🤯 👍 👎 👏 🙏 💪 👀 👉 👈 👆 👇 ❤️ 💔 💥 🔥 ⭐ ✨ ⚡ 💯 ✅ ❌ ❗ ❓ 🎉 🎁 🎬 🎵 🎮 🏆 📌 📍 📢 💡 💰 🚀 🌎 🌈 ☀️ 🌙 ❄️ 🌊 🍕 ☕ 🐶 🐱 🦄 👑 💎 🕶️ 📷 ⏰'.split(' ');

const outline = (color, width) => ({ color, width });
export const TEXT_STYLES = [
  ['simples', 'Simples', { size: 9, bold: true, color: '#ffffff' }],
  ['impacto', 'Impacto', { size: 13, bold: true, upper: true, color: '#ffffff', font: 'Impact', stroke: outline('#000000', 10) }],
  ['faixa', 'Faixa', { size: 8, bold: true, color: '#111111', box: { color: '#ffffff', opacity: 100, pad: 30, radius: 12 } }],
  ['etiqueta', 'Etiqueta', { size: 7, bold: true, color: '#ffffff', box: { color: '#e5484d', opacity: 100, pad: 35, radius: 100 } }],
  ['neon', 'Neon', { size: 11, bold: true, color: '#ffffff', shadow: { color: '#ff2bd6', blur: 60, x: 0, y: 0, opacity: 100 } }],
  ['cinema', 'Cinema', { size: 7, color: '#f5efe0', font: 'Georgia', spacing: 30, upper: true }],
  ['amarelo', 'Destaque amarelo', { size: 11, bold: true, color: '#ffd60a', stroke: outline('#000000', 12) }],
  ['vazado', 'Vazado', { size: 14, bold: true, upper: true, color: '#ffffff00', stroke: outline('#ffffff', 5) }],
  ['manuscrito', 'Manuscrito', { size: 11, color: '#ffffff', font: 'Segoe Script', shadow: { color: '#000000', blur: 14, x: 3, y: 3, opacity: 80 } }],
  ['terminal', 'Terminal', { size: 6, color: '#3fe07a', font: 'Consolas', box: { color: '#000000', opacity: 80, pad: 40, radius: 6 } }],
  ['rodape', 'Nome e cargo', { size: 6, bold: true, color: '#ffffff', align: 'left', box: { color: '#111111', opacity: 78, pad: 45, radius: 4 } }, { x: -24, y: 36 }],
  ['sombra', 'Sombra longa', { size: 12, bold: true, color: '#ffffff', shadow: { color: '#000000', blur: 0, x: 8, y: 8, opacity: 90 } }],
];
export const CAPTION_STYLES = [
  ['classica', 'Clássica', { size: 5.6, bold: true, color: '#ffffff', stroke: null, shadow: null, box: { color: '#000000', opacity: 60, pad: 24, radius: 8 }, mark: null }],
  ['contorno', 'Contorno', { size: 6.2, bold: true, color: '#ffffff', stroke: outline('#000000', 12), shadow: null, box: null, mark: null }],
  ['karaoke', 'Palavra colorida', { size: 6.8, bold: true, color: '#ffffff', stroke: outline('#000000', 12), shadow: null, box: null, mark: { mode: 'color', color: '#ffd60a' } }],
  ['caixa', 'Palavra na caixa', { size: 6.8, bold: true, color: '#ffffff', stroke: outline('#000000', 8), shadow: null, box: null, mark: { mode: 'box', color: '#e5484d' } }],
  ['surgir', 'Palavras surgindo', { size: 7.2, bold: true, upper: true, color: '#ffffff', stroke: outline('#000000', 12), shadow: null, box: null, mark: { mode: 'reveal', color: '#ffffff' } }],
  ['amarela', 'Amarela', { size: 6.2, bold: true, color: '#ffd60a', stroke: outline('#000000', 10), shadow: null, box: null, mark: null }],
];

export const FORMATS = [['16:9', 'Horizontal', 'YouTube e TV'], ['9:16', 'Vertical', 'TikTok, Reels e Shorts'], ['1:1', 'Quadrado', 'Feed'], ['4:5', 'Retrato', 'Instagram'], ['4:3', 'Clássico', 'TV antiga'], ['21:9', 'Cinema', 'Tela larga']];

/** Ready split screens: place of each clip, in shares of the frame [x, y, width, height]. */
export const LAYOUTS = [
  ['lado', 'Lado a lado', [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]],
  ['pilha', 'Em cima e embaixo', [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]]],
  ['tres', 'Três colunas', [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]]],
  ['quatro', 'Quatro telas', [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]],
  ['canto', 'Janela no canto', [[0, 0, 1, 1], [0.68, 0.66, 0.29, 0.29]]],
  ['destaque', 'Um grande e dois pequenos', [[0, 0, 2 / 3, 1], [2 / 3, 0, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]]],
];
