// The animations in code that come with the program. They are also the examples that the assistants
// read before writing one, so each shows a different way of working.
const TITLE = `// Título: as palavras sobem de trás de uma linha que se abre.
const PARAMS = {
  texto: { label: 'Texto', value: 'Seu título aqui' },
  linha2: { label: 'Segunda linha', value: '' },
  cor: { label: 'Cor do texto', value: '#ffffff' },
  traco: { label: 'Cor do traço', value: '#ff7a00' },
  tamanho: { label: 'Tamanho', value: 130, min: 40, max: 320 },
};
function draw(ctx, { time, duration, width, height, params }) {
  const leave = ease.in(clamp((time - duration + 0.6) / 0.6));
  const middle = height / 2;
  ctx.globalAlpha = 1 - leave;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '400 ' + params.tamanho + 'px Anton'; ctx.letterSpacing = '2px';
  const line = (text, y, late) => {
    const words = text.split(' '); const space = ctx.measureText(' ').width;
    const wide = words.map(word => ctx.measureText(word).width);
    let x = (width - wide.reduce((sum, value) => sum + value, 0) - space * (words.length - 1)) / 2;
    ctx.save(); ctx.beginPath(); ctx.rect(0, y - params.tamanho * 0.72, width, params.tamanho * 1.34); ctx.clip();
    words.forEach((word, index) => {
      const up = ease.out((time - late - index * 0.09) / 0.7);
      ctx.fillText(word, x + wide[index] / 2, y + (1 - up) * params.tamanho * 1.4);
      x += wide[index] + space;
    });
    ctx.restore();
    return wide.reduce((sum, value) => sum + value, 0) + space * (words.length - 1);
  };
  ctx.fillStyle = params.cor;
  const two = params.linha2.trim() !== '';
  const first = line(params.texto, middle - (two ? params.tamanho * 0.62 : 0), 0.2);
  if (two) line(params.linha2, middle + params.tamanho * 0.62, 0.45);
  const open = ease.inOut(time / 0.7) * first;
  ctx.fillStyle = params.traco;
  ctx.fillRect((width - open) / 2, middle + params.tamanho * (two ? 1.36 : 0.76), open, Math.max(6, params.tamanho * 0.06));
}
`;
const NAME = `// Nome na tela: uma faixa que desliza no canto de baixo.
const PARAMS = {
  nome: { label: 'Nome', value: 'Nome da pessoa' },
  funcao: { label: 'Descrição', value: 'O que ela faz' },
  cor: { label: 'Cor da faixa', value: '#ff7a00' },
  fundo: { label: 'Cor do fundo', value: '#15151a' },
  tamanho: { label: 'Tamanho', value: 64, min: 30, max: 140 },
  lado: { label: 'Lado', value: 'esquerda', options: [['esquerda', 'Esquerda'], ['direita', 'Direita']] },
};
function draw(ctx, { time, duration, width, height, params }) {
  const size = params.tamanho; const margin = 90;
  const show = Math.min(ease.out(time / 0.6), 1 - ease.in((time - duration + 0.5) / 0.5));
  ctx.font = '700 ' + size + 'px Barlow'; const first = ctx.measureText(params.nome).width;
  ctx.font = '400 ' + size * 0.6 + 'px Barlow'; const second = ctx.measureText(params.funcao).width;
  const wide = Math.max(first, second) + size * 1.5; const high = size * 2.35;
  const left = params.lado === 'direita' ? width - margin - wide : margin; const top = height - margin - high;
  ctx.save();
  ctx.beginPath(); ctx.rect(params.lado === 'direita' ? left + wide * (1 - show) : left, top, wide * show, high); ctx.clip();
  ctx.fillStyle = params.fundo; ctx.fillRect(left, top, wide, high);
  const slide = (late) => (1 - ease.out((time - late) / 0.6)) * size * 1.2;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.font = '700 ' + size + 'px Barlow'; ctx.fillText(params.nome, left + size * 0.85, top + size * 1.12 + slide(0.15));
  ctx.globalAlpha = 0.75; ctx.font = '400 ' + size * 0.6 + 'px Barlow'; ctx.fillText(params.funcao, left + size * 0.85, top + size * 1.88 + slide(0.28));
  ctx.restore();
  ctx.fillStyle = params.cor; const tall = high * ease.out(time / 0.4) * (1 - ease.in((time - duration + 0.25) / 0.25));
  ctx.fillRect(params.lado === 'direita' ? left + wide - size * 0.18 : left, top + (high - tall) / 2, size * 0.18, tall);
}
`;
const COUNTER = `// Contador: o número sobe enquanto o anel se fecha.
const PARAMS = {
  de: { label: 'De', value: 0, min: -10000, max: 1000000, step: 1 },
  ate: { label: 'Até', value: 100, min: -10000, max: 1000000, step: 1 },
  antes: { label: 'Antes do número', value: '' },
  depois: { label: 'Depois do número', value: '%' },
  parte: { label: 'Quanto o anel fecha', value: 100, min: 0, max: 100, step: 1 },
  anel: { label: 'Mostrar o anel', value: true },
  cor: { label: 'Cor do anel', value: '#ff7a00' },
  texto: { label: 'Cor do número', value: '#ffffff' },
  tamanho: { label: 'Tamanho', value: 300, min: 120, max: 480 },
};
function draw(ctx, { time, duration, width, height, params }) {
  const walk = ease.inOut(time / Math.max(0.4, duration * 0.6));
  const [x, y, r] = [width / 2, height / 2, params.tamanho];
  const enter = ease.outBack(time / 0.5);
  ctx.translate(x, y); ctx.scale(enter, enter); ctx.translate(-x, -y);
  if (params.anel) {
    ctx.lineWidth = r * 0.12; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.2; ctx.strokeStyle = params.texto; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1; ctx.strokeStyle = params.cor; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * walk * params.parte / 100 + 0.001); ctx.stroke();
  }
  const number = Math.round(lerp(params.de, params.ate, walk)); const whole = String(Math.abs(number)).replace(/\\B(?=(\\d{3})+$)/g, '.');
  const text = params.antes + (number < 0 ? '-' : '') + whole + params.depois;
  ctx.fillStyle = params.texto; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let size = r * 0.62; ctx.font = '700 ' + size + 'px Barlow';
  if (params.anel) size *= Math.min(1, r * 1.55 / ctx.measureText(text).width);
  ctx.font = '700 ' + size + 'px Barlow'; ctx.fillText(text, x, y + size * 0.05);
}
`;
const CONFETTI = `// Confete: cada papel é calculado só pelo tempo, sem guardar nada do quadro anterior.
const PARAMS = {
  quantos: { label: 'Quantidade', value: 160, min: 10, max: 600, step: 1 },
  cor1: { label: 'Cor 1', value: '#ff7a00' },
  cor2: { label: 'Cor 2', value: '#ffd60a' },
  cor3: { label: 'Cor 3', value: '#2ec4b6' },
  forca: { label: 'Força', value: 60, min: 10, max: 100 },
  papel: { label: 'Tamanho do papel', value: 26, min: 8, max: 70 },
};
function draw(ctx, { time, width, height, params }) {
  const colors = [params.cor1, params.cor2, params.cor3];
  for (let i = 0; i < params.quantos; i += 1) {
    const side = i % 2 ? 1 : -1; const late = random(i + 0.1) * 0.35; const t = time - late;
    if (t < 0) continue;
    const speed = (0.55 + random(i + 0.2) * 0.75) * params.forca * 34; const angle = -Math.PI / 2 - side * (0.2 + random(i + 0.3) * 0.75);
    // O ar segura o papel: a velocidade cai e ele passa a flutuar.
    const slow = (1 - Math.exp(-1.7 * t)) / 1.7;
    const x = width / 2 + side * width * 0.42 + Math.cos(angle) * speed * slow + Math.sin(t * 3 + i) * 26;
    const y = height + 30 + Math.sin(angle) * speed * slow * 1.35 + 150 * t * t;
    if (y > height + 60 && t > 0.5) continue;
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * (2 + random(i + 0.4) * 5) * side); ctx.scale(1, Math.cos(t * (5 + random(i + 0.5) * 6)));
    ctx.fillStyle = colors[i % 3]; const size = params.papel * (0.7 + random(i + 0.6) * 0.6);
    if (i % 4) ctx.fillRect(-size / 2, -size / 4, size, size / 2); else { ctx.beginPath(); ctx.arc(0, 0, size / 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
}
`;
const WAVES = `// Fundo de linhas: ruído suave em camadas, que se repete sem emenda visível.
const PARAMS = {
  fundo: { label: 'Cor do fundo', value: '#101018' },
  cor1: { label: 'Cor de cima', value: '#ff7a00' },
  cor2: { label: 'Cor de baixo', value: '#5b2bd9' },
  linhas: { label: 'Linhas', value: 26, min: 6, max: 60, step: 1 },
  altura: { label: 'Altura das ondas', value: 150, min: 10, max: 400 },
  ritmo: { label: 'Velocidade', value: 30, min: 0, max: 100 },
  opacidade: { label: 'Fundo visível', value: true },
};
function draw(ctx, { time, width, height, params }) {
  if (params.opacidade) { ctx.fillStyle = params.fundo; ctx.fillRect(0, 0, width, height); }
  const paint = ctx.createLinearGradient(0, 0, 0, height); paint.addColorStop(0, params.cor1); paint.addColorStop(1, params.cor2);
  ctx.strokeStyle = paint; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  const flow = time * params.ritmo / 60;
  for (let row = 0; row < params.linhas; row += 1) {
    const share = row / (params.linhas - 1); const base = lerp(height * 0.12, height * 0.88, share);
    ctx.globalAlpha = 0.25 + 0.75 * Math.sin(share * Math.PI);
    // Poucos pontos ligados por curvas: a linha fica lisa e o desenho, leve.
    const y = x => base + noise(x / 420 + flow, share * 3.2, flow * 0.5) * params.altura * Math.sin(clamp(x / width) * Math.PI);
    const step = width / 32; let before = y(-step);
    ctx.beginPath(); ctx.moveTo(-step, before);
    for (let x = 0; x <= width + step; x += step) { const now = y(x); ctx.quadraticCurveTo(x - step, before, x - step / 2, (before + now) / 2); before = now; }
    ctx.stroke();
  }
}
`;
/** [id, name, code, seconds] */
export const ANIMATIONS_IN_CODE = [['titulo', 'Título com traço', TITLE, 4], ['nome', 'Nome na tela', NAME, 5], ['contador', 'Contador', COUNTER, 4], ['confete', 'Confete', CONFETTI, 5], ['ondas', 'Fundo de linhas', WAVES, 8]];
