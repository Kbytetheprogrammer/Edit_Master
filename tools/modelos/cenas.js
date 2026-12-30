// Desenha as imagens de exemplo dos modelos. São nossas, feitas por código: nada vem de fora.
// Roda numa página do navegador (ver gerar.cjs). Cada cena é quadrada para servir a qualquer formato.
const SIDE = 1600;
let seed = 1;
const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const between = (a, b) => a + (b - a) * random();
const pick = list => list[Math.floor(random() * list.length)];
const sky = (c, stops, to = SIDE) => { const g = c.createLinearGradient(0, 0, 0, to); stops.forEach(([at, color]) => g.addColorStop(at, color)); c.fillStyle = g; c.fillRect(0, 0, SIDE, SIDE); };
const glow = (c, x, y, r, color, mode = 'screen') => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, 'transparent'); c.save(); c.globalCompositeOperation = mode; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); };
const soft = (c, blur, draw) => { c.save(); c.filter = `blur(${blur}px)`; draw(); c.restore(); };
const disc = (c, x, y, r, color) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
/** A line of hills: sums of waves, so it never repeats. */
function ridge(c, base, height, color, rough = 1) {
  const waves = Array.from({ length: 7 }, (_, i) => [between(0.6, 1.4) * 2 ** i * 0.0016 * rough, between(0, 7), height / 1.75 ** i]);
  c.beginPath(); c.moveTo(0, SIDE);
  const line = [];
  for (let x = 0; x <= SIDE; x += 4) { const y = base - Math.abs(waves.reduce((sum, [f, p, a]) => sum + Math.sin(x * f + p) * a, 0)); line.push([x, y]); c.lineTo(x, y); }
  c.lineTo(SIDE, SIDE); c.closePath(); c.fillStyle = color; c.fill();
  return line;
}
const cloud = (c, y, color, count = 9) => soft(c, 26, () => { for (let i = 0; i < count; i += 1) { c.fillStyle = color; c.beginPath(); c.ellipse(between(0, SIDE), y + between(-45, 45), between(130, 380), between(7, 24), 0, 0, 7); c.fill(); } });
/** Buildings from the back to the front, with windows lit. */
function city(c, ground, rows) {
  rows.forEach(([low, high, wide, dark, light, lit]) => {
    for (let x = -40; x < SIDE; x += wide * between(0.55, 1.05)) {
      const w = wide * between(0.6, 1.15); const h = between(low, high) * (0.75 + 0.45 * Math.sin((x / SIDE) * 3.1)); const top = ground - h;
      const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, light); g.addColorStop(0.35, dark); g.addColorStop(1, dark);
      c.fillStyle = g; c.fillRect(x, top, w, h + 4);
      const kind = random();
      if (kind < 0.25) { c.fillStyle = dark; c.fillRect(x + w * 0.18, top - h * 0.08, w * 0.64, h * 0.09); c.fillRect(x + w * 0.36, top - h * 0.14, w * 0.28, h * 0.08); c.fillRect(x + w * 0.485, top - h * 0.27, w * 0.03, h * 0.15); } else if (kind < 0.42) { c.beginPath(); c.moveTo(x, top); c.lineTo(x + w * 0.5, top - w * 0.55); c.lineTo(x + w, top); c.fill(); } else if (kind < 0.6) c.fillRect(x + w * 0.7, top - 34, 5, 36);
      if (!lit) continue;
      const step = Math.max(9, wide * 0.1);
      for (let wy = top + step; wy < ground - step; wy += step * 1.45) for (let wx = x + step * 0.8; wx < x + w - step; wx += step) if (random() < lit) { c.fillStyle = pick(['rgba(255,206,130,.85)', 'rgba(255,226,175,.7)', 'rgba(255,178,96,.75)', 'rgba(190,214,255,.45)']); c.fillRect(wx, wy, step * 0.46, step * 0.66); }
    }
  });
}
const pine = (c, x, base, h, color) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i < 7; i += 1) { const y = base - h + h * 0.13 * i; const w = h * (0.035 + 0.036 * i); c.moveTo(x, y - h * 0.05); c.lineTo(x + w, y + h * 0.16); c.lineTo(x - w, y + h * 0.16); } c.fill(); c.fillRect(x - h * 0.012, base - h * 0.08, h * 0.024, h * 0.1); };
/** Head and shoulders, seen from the front, with light from one side. */
function person(c, { skin, shade, hair, top, topShade, long, phones, beard }) {
  const x = 800; c.save();
  c.fillStyle = top; c.beginPath(); c.moveTo(300, 1600); c.bezierCurveTo(320, 1250, 470, 1190, 660, 1130); c.lineTo(940, 1130); c.bezierCurveTo(1130, 1190, 1280, 1250, 1300, 1600); c.fill();
  c.fillStyle = topShade; c.beginPath(); c.moveTo(800, 1180); c.bezierCurveTo(1130, 1190, 1280, 1250, 1300, 1600); c.lineTo(860, 1600); c.fill();
  if (long) { c.fillStyle = hair; c.beginPath(); c.ellipse(x, 830, 275, 370, 0, 0, 7); c.fill(); c.fillRect(530, 830, 540, 330); }
  c.fillStyle = shade; c.beginPath(); c.moveTo(690, 940); c.lineTo(690, 1140); c.quadraticCurveTo(800, 1240, 910, 1140); c.lineTo(910, 940); c.fill();
  c.fillStyle = skin; c.beginPath(); c.ellipse(x, 780, 192, 246, 0, 0, 7); c.fill();
  c.save(); c.beginPath(); c.ellipse(x, 780, 192, 246, 0, 0, 7); c.clip(); soft(c, 40, () => { c.fillStyle = shade; c.fillRect(890, 500, 160, 600); }); if (beard) { c.fillStyle = hair; c.beginPath(); c.ellipse(x, 905, 168, 128, 0, 0, Math.PI); c.fill(); c.fillStyle = skin; c.beginPath(); c.ellipse(x, 890, 84, 34, 0, 0, 7); c.fill(); } c.restore();
  c.fillStyle = hair; c.beginPath(); if (long) { c.moveTo(600, 800); c.bezierCurveTo(590, 520, 760, 500, 830, 520); c.bezierCurveTo(1000, 520, 1020, 700, 1000, 800); c.bezierCurveTo(960, 690, 900, 640, 800, 640); c.bezierCurveTo(700, 660, 640, 720, 600, 800); } else { c.moveTo(604, 760); c.bezierCurveTo(570, 520, 720, 470, 830, 480); c.bezierCurveTo(1010, 480, 1040, 640, 996, 770); c.bezierCurveTo(980, 680, 940, 640, 880, 630); c.bezierCurveTo(780, 660, 680, 640, 640, 660); c.bezierCurveTo(620, 690, 610, 720, 604, 760); } c.fill();
  c.fillStyle = '#1b1513'; [722, 878].forEach(ex => { c.beginPath(); c.ellipse(ex, 778, 17, 20, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; disc(c, ex + 6, 771, 5, 'rgba(255,255,255,.85)'); c.fillStyle = '#1b1513'; });
  c.strokeStyle = hair; c.lineWidth = 14; c.lineCap = 'round'; [[690, 722, 756], [844, 878, 912]].forEach(([a, m, b]) => { c.beginPath(); c.moveTo(a, 732); c.quadraticCurveTo(m, 712, b, 730); c.stroke(); });
  c.strokeStyle = shade; c.lineWidth = 10; c.beginPath(); c.moveTo(806, 790); c.quadraticCurveTo(826, 850, 796, 856); c.stroke();
  c.strokeStyle = '#8c3f38'; c.lineWidth = 12; c.beginPath(); c.moveTo(738, 910); c.quadraticCurveTo(800, 956, 866, 906); c.stroke();
  if (phones) { c.strokeStyle = '#17181c'; c.lineWidth = 34; c.beginPath(); c.arc(x, 740, 232, Math.PI * 1.02, Math.PI * 1.98); c.stroke(); c.fillStyle = '#17181c'; [556, 980].forEach(px => { c.beginPath(); c.roundRect(px, 700, 66, 170, 30); c.fill(); }); }
  c.restore();
}
const microphone = (c, x, y) => { c.save(); c.strokeStyle = '#101114'; c.lineWidth = 20; c.beginPath(); c.moveTo(x + 40, y + 70); c.lineTo(x + 330, SIDE + 20); c.stroke(); c.translate(x, y); c.rotate(-0.5); const g = c.createLinearGradient(-60, 0, 60, 0); g.addColorStop(0, '#5b606a'); g.addColorStop(0.5, '#24262b'); g.addColorStop(1, '#0d0e10'); c.fillStyle = g; c.beginPath(); c.roundRect(-62, -110, 124, 230, 58); c.fill(); c.fillStyle = 'rgba(255,255,255,.12)'; for (let i = -80; i < 20; i += 14) c.fillRect(-54, i, 108, 4); c.fillStyle = '#e07a2f'; c.fillRect(-62, 34, 124, 12); c.restore(); };
const plant = (c, x, y, size, color) => { c.fillStyle = color; for (let i = 0; i < 11; i += 1) { c.save(); c.translate(x, y); c.rotate(-1.25 + i * 0.25); c.beginPath(); c.ellipse(0, -size * 0.55, size * 0.09, size * 0.5, 0, 0, 7); c.fill(); c.restore(); } };
function room(c, { wall, floor, sofa, sofaDark, rug, art, light, leaf, wood }) {
  c.fillStyle = wall; c.fillRect(0, 0, SIDE, 1080); c.fillStyle = floor; c.fillRect(0, 1080, SIDE, 520); c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(0, 1072, SIDE, 12);
  if (rug) { c.fillStyle = rug; c.beginPath(); c.ellipse(800, 1390, 640, 150, 0, 0, 7); c.fill(); }
  if (art) art.forEach(([x, y, w, h, a, b]) => { c.fillStyle = '#fbf7ef'; c.fillRect(x, y, w, h); c.fillStyle = a; c.fillRect(x + 22, y + 22, w - 44, h - 44); disc(c, x + w * 0.58, y + h * 0.42, w * 0.2, b); });
  c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(800, 1290, 560, 50, 0, 0, 7); c.fill();
  c.fillStyle = sofaDark; c.beginPath(); c.roundRect(300, 820, 1000, 420, 60); c.fill(); c.fillStyle = sofa; c.beginPath(); c.roundRect(360, 960, 435, 210, 40); c.roundRect(805, 960, 435, 210, 40); c.fill(); c.beginPath(); c.roundRect(260, 930, 130, 330, 54); c.roundRect(1210, 930, 130, 330, 54); c.fill();
  c.fillStyle = wood; [330, 1230].forEach(x => c.fillRect(x, 1250, 26, 60));
  if (leaf) { c.fillStyle = '#c9764a'; c.beginPath(); c.moveTo(1392, 1120); c.lineTo(1528, 1120); c.lineTo(1505, 1290); c.lineTo(1415, 1290); c.fill(); plant(c, 1460, 1130, 430, leaf); }
  if (light) { c.strokeStyle = '#2b2622'; c.lineWidth = 9; c.beginPath(); c.moveTo(150, 1290); c.lineTo(150, 560); c.stroke(); c.fillStyle = '#ffe9bd'; c.beginPath(); c.moveTo(80, 580); c.lineTo(220, 580); c.lineTo(190, 420); c.lineTo(110, 420); c.fill(); glow(c, 150, 540, 620, 'rgba(255,205,120,.55)'); }
}

export const SCENES = {
  cidade(c) { // the horizon is low and the sky takes the top half: it is what "Incursão" needs
    sky(c, [[0, '#2c3a63'], [0.25, '#7d5a80'], [0.42, '#d9805f'], [0.55, '#ffbf73'], [0.62, '#ffd894']]);
    disc(c, 1010, 860, 74, '#fff1c9'); glow(c, 1010, 860, 760, 'rgba(255,190,100,.75)');
    cloud(c, 260, 'rgba(255,176,140,.4)'); cloud(c, 480, 'rgba(255,206,160,.45)'); cloud(c, 660, 'rgba(255,226,180,.4)', 6);
    city(c, 1180, [[150, 330, 74, '#a8706a', '#e09a74', 0], [170, 470, 92, '#6d4a5c', '#c67a5c', 0.1]]);
    const haze = c.createLinearGradient(0, 860, 0, 1200); haze.addColorStop(0, 'transparent'); haze.addColorStop(1, 'rgba(255,180,110,.5)'); c.fillStyle = haze; c.fillRect(0, 860, SIDE, 340);
    city(c, 1420, [[200, 560, 128, '#33293f', '#9c5a4c', 0.24]]); city(c, 1620, [[180, 380, 176, '#17152a', '#4d3240', 0.34]]);
  },
  montanha(c) {
    sky(c, [[0, '#3f6f9c'], [0.35, '#9fc2d6'], [0.6, '#f6dcb8'], [0.75, '#f7c99a']]); disc(c, 560, 700, 62, '#fff7df'); glow(c, 560, 700, 700, 'rgba(255,236,190,.7)'); cloud(c, 420, 'rgba(255,255,255,.5)');
    [['#a9bccb', 900, 190], ['#7f9db3', 1010, 210], ['#557a92', 1130, 200], ['#33566b', 1270, 170]].forEach(([color, base, height]) => { ridge(c, base, height, color); const g = c.createLinearGradient(0, base - 40, 0, base + 170); g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(250,230,205,.42)'); c.fillStyle = g; c.fillRect(0, base - 40, SIDE, 210); });
    const line = ridge(c, 1450, 90, '#16313d'); for (let i = 0; i < 90; i += 1) { const [x, y] = pick(line); pine(c, x, y + 14, between(70, 190), '#12272f'); }
  },
  praia(c) { // from above: sand, foam and deep water
    sky(c, [[0, '#0d5c78'], [0.35, '#1b8a9c'], [0.55, '#5cc4c0'], [0.66, '#c6e8da'], [1, '#c6e8da']]);
    const shore = (y, a, p) => { c.beginPath(); c.moveTo(0, SIDE); for (let x = 0; x <= SIDE; x += 8) c.lineTo(x, y + Math.sin(x * 0.0042 + p) * a + Math.sin(x * 0.013 + p * 2) * a * 0.3); c.lineTo(SIDE, SIDE); c.fill(); };
    soft(c, 3, () => { [[820, 'rgba(255,255,255,.35)'], [900, 'rgba(120,214,205,.55)'], [960, 'rgba(255,255,255,.75)'], [985, 'rgba(190,232,220,.9)'], [1035, '#ffffff']].forEach(([y, color], i) => { c.fillStyle = color; shore(y, 46, 0.4 + i * 0.12); }); });
    c.fillStyle = '#cfae7c'; shore(1064, 44, 1); c.fillStyle = '#e9cd9d'; shore(1125, 40, 1.1);
    for (let i = 0; i < 5000; i += 1) { c.fillStyle = `rgba(${random() < 0.5 ? '120,90,50' : '255,245,220'},.2)`; c.fillRect(between(0, SIDE), between(1170, SIDE), 3, 3); }
    for (let i = 0; i < 130; i += 1) { c.fillStyle = `rgba(255,255,255,${between(0.05, 0.22)})`; c.beginPath(); c.ellipse(between(0, SIDE), between(60, 820), between(20, 110), between(2, 5), 0, 0, 7); c.fill(); }
    [[420, 1330, '#e4572e', '#fff'], [1130, 1400, '#2e86ab', '#ffe27a']].forEach(([x, y, a, b]) => { c.fillStyle = 'rgba(90,60,30,.3)'; c.beginPath(); c.ellipse(x + 34, y + 38, 112, 104, 0, 0, 7); c.fill(); for (let i = 0; i < 12; i += 1) { c.fillStyle = i % 2 ? a : b; c.beginPath(); c.moveTo(x, y); c.arc(x, y, 108, i * Math.PI / 6, (i + 1) * Math.PI / 6); c.fill(); } disc(c, x, y, 9, '#fff'); });
  },
  estrada(c) {
    sky(c, [[0, '#1d1b46'], [0.3, '#5a2f6b'], [0.48, '#d65a5f'], [0.58, '#ffab5e']]); glow(c, 800, 900, 640, 'rgba(255,170,90,.8)'); cloud(c, 380, 'rgba(255,120,120,.35)'); cloud(c, 620, 'rgba(255,190,130,.4)');
    ridge(c, 925, 130, '#4a2a55'); ridge(c, 945, 60, '#2d1d3f'); c.fillStyle = '#1c1629'; c.fillRect(0, 935, SIDE, 700);
    c.fillStyle = '#2a2536'; c.beginPath(); c.moveTo(785, 935); c.lineTo(815, 935); c.lineTo(1500, 1600); c.lineTo(100, 1600); c.fill();
    c.fillStyle = '#ffcf6b'; for (let z = 1; z < 14; z += 1) { const a = 935 + 665 / z; const b = 935 + 665 / (z + 0.45); const w = 26 / z; c.beginPath(); c.moveTo(800 - w, a); c.lineTo(800 + w, a); c.lineTo(800 + w * 0.7, b); c.lineTo(800 - w * 0.7, b); c.fill(); }
    c.strokeStyle = 'rgba(255,240,220,.75)'; [[787, 165], [813, 1435]].forEach(([a, b]) => { c.lineWidth = 10; c.beginPath(); c.moveTo(a, 940); c.lineTo(b, 1600); c.stroke(); });
    for (let z = 1.2; z < 12; z *= 1.5) [-1, 1].forEach(side => { const x = 800 + side * 900 / z; const y = 935 + 600 / z; const h = 760 / z; c.strokeStyle = '#120e1c'; c.lineWidth = 22 / z; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - h); c.lineTo(x - side * 150 / z, y - h); c.stroke(); glow(c, x - side * 150 / z, y - h, 210 / z, 'rgba(255,226,160,.95)'); });
  },
  floresta(c) {
    sky(c, [[0, '#d7e4dc'], [0.5, '#a9c4b6'], [1, '#5d8072']]); glow(c, 1080, 250, 900, 'rgba(255,250,220,.75)');
    ['#a4bfb1', '#7ea192', '#557c6d', '#305648', '#173429'].forEach((color, i) => { for (let n = 0; n < 34 - i * 5; n += 1) pine(c, between(-60, SIDE + 60), 1010 + i * 150, between(430, 760) + i * 120, color); const g = c.createLinearGradient(0, 700 + i * 150, 0, 1060 + i * 150); g.addColorStop(0, 'transparent'); g.addColorStop(1, `rgba(214,230,220,${0.55 - i * 0.11})`); c.fillStyle = g; c.fillRect(0, 700 + i * 150, SIDE, 360); });
    const floor = c.createLinearGradient(0, 1330, 0, SIDE); floor.addColorStop(0, 'transparent'); floor.addColorStop(0.7, '#10261e'); c.fillStyle = floor; c.fillRect(0, 1330, SIDE, 270);
    c.save(); c.globalCompositeOperation = 'screen'; soft(c, 34, () => { for (let i = 0; i < 6; i += 1) { c.fillStyle = 'rgba(255,248,210,.17)'; c.beginPath(); const x = 1050 - i * 170; c.moveTo(1080, 180); c.lineTo(x, SIDE); c.lineTo(x - 90, SIDE); c.fill(); } }); c.restore();
  },
  noite(c) {
    sky(c, [[0, '#070a1c'], [0.6, '#1c1b45'], [1, '#39204f']]); city(c, 1130, [[260, 640, 120, '#0f1230', '#26285a', 0.3], [200, 460, 170, '#090b1f', '#1f1f48', 0.42]]); c.fillStyle = '#0a0a1b'; c.fillRect(0, 1125, SIDE, 480);
    soft(c, 7, () => { for (let i = 0; i < 90; i += 1) { c.fillStyle = pick(['rgba(255,120,80,.5)', 'rgba(255,205,120,.5)', 'rgba(90,150,255,.45)', 'rgba(255,70,140,.45)']); c.fillRect(between(0, SIDE), 1130 + random() ** 2 * 440, between(4, 12), between(40, 170)); } });
    for (let i = 0; i < 46; i += 1) { const r = between(24, 88); const color = pick(['255,150,70', '255,214,130', '90,150,255', '255,80,150', '120,230,220']); c.save(); c.globalCompositeOperation = 'screen'; disc(c, between(0, SIDE), between(760, 1540), r, `rgba(${color},.2)`); c.strokeStyle = `rgba(${color},.32)`; c.lineWidth = 3; c.stroke(); c.restore(); }
  },
  baloes(c) {
    sky(c, [[0, '#5d9ad0'], [0.55, '#cfe3ea'], [0.75, '#fbe3c3']]); cloud(c, 900, 'rgba(255,255,255,.7)'); cloud(c, 560, 'rgba(255,255,255,.45)'); ridge(c, 1330, 120, '#b98d72'); ridge(c, 1440, 90, '#93674f'); ridge(c, 1545, 60, '#5e4035');
    [[430, 560, 250, ['#e4572e', '#f9c74f']], [1090, 390, 165, ['#2a6f97', '#f4f1de']], [1240, 870, 118, ['#7b2d5b', '#f3a712']], [760, 960, 84, ['#2d936c', '#f4f1de']], [180, 1000, 60, ['#e4572e', '#f4f1de']]].forEach(([x, y, r, colors]) => {
      c.save(); c.beginPath(); c.moveTo(x - r * 0.24, y + r * 1.34); c.bezierCurveTo(x - r * 0.55, y + r * 0.95, x - r, y + r * 0.62, x - r, y); c.arc(x, y, r, Math.PI, 0); c.bezierCurveTo(x + r, y + r * 0.62, x + r * 0.55, y + r * 0.95, x + r * 0.24, y + r * 1.34); c.closePath(); c.clip();
      for (let i = 0; i < 9; i += 1) { c.fillStyle = colors[i % 2]; const a = Math.sin((i / 9 - 0.5) * Math.PI) * r; const b = Math.sin(((i + 1) / 9 - 0.5) * Math.PI) * r; c.fillRect(x + a, y - r, b - a + 1, r * 2.5); }
      const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.4); g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(0.45, 'transparent'); g.addColorStop(1, 'rgba(30,10,30,.5)'); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2.5); c.restore();
      c.strokeStyle = '#3c2a22'; c.lineWidth = Math.max(2, r * 0.02); [-1, 1].forEach(side => { c.beginPath(); c.moveTo(x + side * r * 0.22, y + r * 1.32); c.lineTo(x + side * r * 0.14, y + r * 1.62); c.stroke(); }); c.fillStyle = '#6b4530'; c.beginPath(); c.roundRect(x - r * 0.17, y + r * 1.6, r * 0.34, r * 0.25, r * 0.05); c.fill();
    });
  },
  cafe(c) { // table seen from above
    c.fillStyle = '#6f4a35'; c.fillRect(0, 0, SIDE, SIDE); for (let i = 0; i < 9; i += 1) { c.fillStyle = `rgba(${pick(['40,20,10', '150,100,70'])},.16)`; c.fillRect(0, i * 180, SIDE, 174); c.fillStyle = 'rgba(25,12,6,.55)'; c.fillRect(0, i * 180 + 175, SIDE, 5); }
    for (let i = 0; i < 240; i += 1) { c.strokeStyle = 'rgba(40,20,10,.13)'; c.lineWidth = between(1, 4); const y = between(0, SIDE); const x = between(-200, SIDE); c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + 200, y + between(-9, 9), x + 400, y + between(-9, 9), x + 640, y); c.stroke(); }
    const shadow = (x, y, r) => soft(c, 28, () => disc(c, x + 40, y + 46, r, 'rgba(20,8,2,.6)'));
    shadow(700, 830, 400); disc(c, 700, 830, 400, '#efe9df'); disc(c, 700, 830, 376, '#e2dacd'); disc(c, 700, 830, 268, '#fbf8f2'); disc(c, 700, 830, 240, '#4b2a18'); c.save(); c.strokeStyle = '#fbf8f2'; c.lineWidth = 46; c.beginPath(); c.arc(985, 720, 70, 0, 7); c.stroke(); c.restore();
    disc(c, 700, 830, 226, '#9b6236'); c.fillStyle = '#f3dfc0'; for (let i = 0; i < 5; i += 1) { c.beginPath(); c.moveTo(700, 985 - i * 48); c.bezierCurveTo(560 + i * 18, 940 - i * 50, 560 + i * 20, 815 - i * 46, 700, 880 - i * 52); c.bezierCurveTo(840 - i * 20, 815 - i * 46, 840 - i * 18, 940 - i * 50, 700, 985 - i * 48); c.fill(); c.fillStyle = i % 2 ? '#f3dfc0' : '#9b6236'; }
    shadow(1290, 420, 200); disc(c, 1290, 420, 210, '#33525c'); disc(c, 1290, 420, 172, '#3f6470'); [[1230, 400], [1330, 350], [1330, 480]].forEach(([x, y]) => { disc(c, x, y, 66, '#c98645'); disc(c, x - 8, y - 9, 52, '#dda05c'); for (let i = 0; i < 8; i += 1) disc(c, x + between(-38, 34), y + between(-38, 34), 9, '#4a2a18'); });
    c.save(); c.translate(1230, 1220); c.rotate(-0.25); soft(c, 22, () => { c.fillStyle = 'rgba(20,8,2,.5)'; c.fillRect(-150, -210, 380, 500); }); c.fillStyle = '#f6f1e6'; c.fillRect(-180, -250, 370, 490); c.fillStyle = 'rgba(60,70,90,.28)'; for (let i = 0; i < 10; i += 1) c.fillRect(-145, -190 + i * 42, i % 3 === 2 ? 190 : 300, 4); c.restore(); glow(c, 260, 160, 900, 'rgba(255,214,160,.34)');
  },
  produto(c) { // a bottle on a stand, studio light
    const g = c.createRadialGradient(800, 640, 60, 800, 760, 1100); g.addColorStop(0, '#f7d9c4'); g.addColorStop(0.5, '#e8a88a'); g.addColorStop(1, '#b8644c'); c.fillStyle = g; c.fillRect(0, 0, SIDE, SIDE); disc(c, 800, 690, 430, 'rgba(255,240,226,.38)'); c.fillStyle = '#c97a5f'; c.fillRect(0, 1290, SIDE, 310);
    soft(c, 24, () => { c.fillStyle = 'rgba(70,20,10,.42)'; c.beginPath(); c.ellipse(890, 1370, 430, 60, 0, 0, 7); c.fill(); }); c.fillStyle = '#f1cbb4'; c.fillRect(470, 1190, 660, 150); c.beginPath(); c.ellipse(800, 1340, 330, 62, 0, 0, 7); c.fill(); c.fillStyle = '#fbe6d8'; c.beginPath(); c.ellipse(800, 1190, 330, 62, 0, 0, 7); c.fill();
    soft(c, 12, () => { c.fillStyle = 'rgba(90,30,20,.45)'; c.beginPath(); c.ellipse(840, 1196, 170, 26, 0, 0, 7); c.fill(); });
    const b = c.createLinearGradient(650, 0, 950, 0); b.addColorStop(0, '#0c3b3f'); b.addColorStop(0.18, '#2f8b8a'); b.addColorStop(0.32, '#a8e0d6'); b.addColorStop(0.42, '#1f7374'); b.addColorStop(0.85, '#0d4247'); b.addColorStop(1, '#2a8482'); c.fillStyle = b; c.beginPath(); c.moveTo(650, 1160); c.lineTo(650, 720); c.bezierCurveTo(650, 610, 740, 610, 740, 540); c.lineTo(860, 540); c.bezierCurveTo(860, 610, 950, 610, 950, 720); c.lineTo(950, 1160); c.quadraticCurveTo(950, 1200, 910, 1200); c.lineTo(690, 1200); c.quadraticCurveTo(650, 1200, 650, 1160); c.fill();
    const lid = c.createLinearGradient(720, 0, 880, 0); lid.addColorStop(0, '#7a4a20'); lid.addColorStop(0.35, '#f6d28d'); lid.addColorStop(1, '#8a5524'); c.fillStyle = lid; c.fillRect(728, 400, 144, 146); c.fillStyle = '#fbf3e7'; c.fillRect(650, 810, 300, 250); c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(890, 810, 60, 250); c.fillStyle = '#1d5b5d'; c.fillRect(712, 870, 176, 12); c.fillRect(740, 905, 120, 8); disc(c, 800, 982, 38, '#d98a5e');
    glow(c, 420, 300, 700, 'rgba(255,240,220,.4)');
  },
  tenis(c) { const g = c.createLinearGradient(0, 0, SIDE, SIDE); g.addColorStop(0, '#f6c945'); g.addColorStop(1, '#ee8f2f'); c.fillStyle = g; c.fillRect(0, 0, SIDE, SIDE); c.fillStyle = 'rgba(255,255,255,.2)'; c.beginPath(); c.moveTo(0, 1100); c.lineTo(SIDE, 520); c.lineTo(SIDE, 900); c.lineTo(0, 1480); c.fill();
    c.save(); c.translate(800, 860); c.rotate(-0.22); soft(c, 30, () => { c.fillStyle = 'rgba(120,50,0,.5)'; c.beginPath(); c.ellipse(20, 270, 560, 52, 0, 0, 7); c.fill(); });
    c.fillStyle = '#fdfdfb'; c.beginPath(); c.moveTo(-570, 130); c.lineTo(560, 130); c.quadraticCurveTo(610, 240, 520, 262); c.lineTo(-520, 262); c.quadraticCurveTo(-600, 240, -570, 130); c.fill(); c.fillStyle = '#d8d8d2'; c.fillRect(-560, 214, 1120, 16);
    c.fillStyle = '#e63946'; c.beginPath(); c.moveTo(-560, 140); c.bezierCurveTo(-580, -40, -560, -180, -500, -250); c.bezierCurveTo(-420, -210, -300, -210, -240, -290); c.bezierCurveTo(-120, -180, 60, -60, 250, -20); c.bezierCurveTo(470, 10, 570, 60, 565, 140); c.fill(); c.fillStyle = '#b92431'; c.beginPath(); c.moveTo(-560, 140); c.bezierCurveTo(-580, -40, -560, -180, -500, -250); c.bezierCurveTo(-430, -140, -390, 20, -400, 140); c.fill(); c.fillStyle = '#fdfdfb'; c.beginPath(); c.moveTo(250, 140); c.bezierCurveTo(260, 60, 330, 5, 400, 14); c.bezierCurveTo(520, 40, 570, 80, 565, 140); c.fill();
    c.strokeStyle = '#fdfdfb'; c.lineWidth = 20; c.lineCap = 'round'; for (let i = 0; i < 6; i += 1) { c.beginPath(); c.moveTo(-190 + i * 66, -200 + i * 33); c.lineTo(-250 + i * 66, -100 + i * 28); c.stroke(); } c.lineWidth = 34; c.beginPath(); c.moveTo(-340, 60); c.quadraticCurveTo(-120, 90, 150, -20); c.stroke(); c.restore(); },
  pessoa1(c) { sky(c, [[0, '#1d3b4a'], [1, '#0f2029']]); glow(c, 300, 480, 760, 'rgba(255,150,70,.55)'); glow(c, 1400, 700, 620, 'rgba(40,170,190,.45)'); c.fillStyle = 'rgba(0,0,0,.22)'; for (let x = 0; x < SIDE; x += 200) for (let y = 0; y < 1500; y += 200) { c.beginPath(); c.moveTo(x + 10, y + 190); c.lineTo(x + 100, y + 20); c.lineTo(x + 190, y + 190); c.fill(); }
    person(c, { skin: '#d99a6c', shade: '#b06f49', hair: '#2a1c17', top: '#e0742c', topShade: '#b4541a', phones: true, beard: true }); microphone(c, 1010, 1130); },
  pessoa2(c) { sky(c, [[0, '#3c2350'], [1, '#1c1130']]); glow(c, 1350, 420, 780, 'rgba(255,90,150,.5)'); glow(c, 200, 900, 620, 'rgba(80,120,255,.45)'); soft(c, 4, () => { c.fillStyle = '#2a1a3c'; [260, 620].forEach(y => c.fillRect(60, y, 420, 16)); for (let i = 0; i < 9; i += 1) { c.fillStyle = pick(['#d6456b', '#4f6bd6', '#e8a33d', '#3da88f']); c.fillRect(80 + i * 42, 140, 32, 120); c.fillRect(80 + i * 42, 520 - (i % 3) * 14, 32, 100 + (i % 3) * 14); } plant(c, 1420, 760, 260, '#2f7d5b'); });
    person(c, { skin: '#8a5636', shade: '#653a22', hair: '#1a1012', top: '#f1e6d6', topShade: '#cdbda6', long: true }); microphone(c, 1010, 1130); },
  tela(c) { // a program on a screen, for lessons
    sky(c, [[0, '#24324b'], [1, '#101826']]); c.fillStyle = '#eef1f6'; c.beginPath(); c.roundRect(90, 330, 1420, 940, 22); c.fill(); c.fillStyle = '#dbe1ea'; c.beginPath(); c.roundRect(90, 330, 1420, 72, [22, 22, 0, 0]); c.fill(); ['#ee6a5f', '#f5bd4f', '#61c454'].forEach((color, i) => disc(c, 136 + i * 40, 366, 12, color)); c.fillStyle = '#fff'; c.beginPath(); c.roundRect(330, 346, 700, 40, 20); c.fill();
    c.fillStyle = '#25324a'; c.fillRect(90, 402, 270, 846); c.beginPath(); c.roundRect(90, 1100, 270, 170, [0, 0, 0, 22]); c.fill(); for (let i = 0; i < 8; i += 1) { c.fillStyle = i === 2 ? '#ff8a3d' : 'rgba(255,255,255,.22)'; c.beginPath(); c.roundRect(122, 452 + i * 74, i === 2 ? 206 : between(110, 190), 26, 8); c.fill(); }
    c.fillStyle = '#25324a'; c.fillRect(410, 456, 420, 32); c.fillStyle = '#a7b3c6'; c.fillRect(410, 508, 620, 16); [['#ff8a3d', 410], ['#3e8ed0', 774], ['#3aa981', 1138]].forEach(([color, x]) => { c.fillStyle = '#fff'; c.beginPath(); c.roundRect(x, 560, 330, 190, 16); c.fill(); c.fillStyle = color; c.beginPath(); c.roundRect(x + 26, 590, 60, 60, 14); c.fill(); c.fillStyle = '#25324a'; c.fillRect(x + 110, 602, 150, 20); c.fillStyle = '#b9c4d4'; c.fillRect(x + 26, 684, 250, 12); });
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(410, 786, 1058, 440, 16); c.fill(); for (let i = 0; i < 12; i += 1) { const h = 90 + 210 * Math.abs(Math.sin(i * 0.7 + 0.6)); c.fillStyle = i === 7 ? '#ff8a3d' : '#9dbfe2'; c.beginPath(); c.roundRect(470 + i * 80, 1180 - h, 46, h, 8); c.fill(); }
  },
  jogo(c) { // an invented platform game
    sky(c, [[0, '#2b1a5a'], [0.5, '#7a3b8f'], [0.8, '#f28a6a']]); disc(c, 1180, 520, 150, '#ffd98a'); glow(c, 1180, 520, 520, 'rgba(255,200,130,.6)'); c.imageSmoothingEnabled = false; const block = (x, y, w, h, color, light) => { c.fillStyle = color; c.fillRect(x, y, w, h); c.fillStyle = light; c.fillRect(x, y, w, 20); };
    for (let i = 0; i < 9; i += 1) { c.fillStyle = '#54307a'; const h = 220 + ((i * 137) % 260); c.fillRect(i * 190 - 30, 1210 - h, 150, h + 60); } for (let i = 0; i < 11; i += 1) { c.fillStyle = '#3a2163'; const h = 120 + ((i * 89) % 200); c.fillRect(i * 160 - 20, 1260 - h, 120, h + 40); }
    c.fillStyle = '#150c2c'; c.fillRect(620, 1290, 180, 310); block(0, 1260, 620, 340, '#20133f', '#46d39a'); block(800, 1260, 800, 340, '#20133f', '#46d39a'); block(560, 960, 330, 64, '#2b1b52', '#46d39a'); block(1050, 800, 300, 64, '#2b1b52', '#46d39a'); [[640, 880], [725, 880], [810, 880], [1120, 720], [1200, 720], [1280, 720]].forEach(([x, y]) => { disc(c, x, y, 27, '#ffd23f'); disc(c, x, y, 15, '#fff2a8'); });
    const pix = 20; const hero = ['..hhhh..', '.hhhhhh.', '.ssesse.', '.ssssss.', '..tttt..', '.tttttt.', 's.tttt.s', '..bbbb..', '..b..b..', '.kk..kk.']; const paint = { h: '#ff5a5f', s: '#ffcf9e', e: '#20133f', t: '#38b6ff', b: '#2b3a7a', k: '#fff' }; hero.forEach((row, y) => [...row].forEach((dot, x) => { if (paint[dot]) { c.fillStyle = paint[dot]; c.fillRect(330 + x * pix, 1062 + y * pix, pix, pix); } }));
    c.fillStyle = '#b03a6b'; c.fillRect(1160, 1180, 130, 80); c.fillStyle = '#fff'; c.fillRect(1180, 1200, 24, 24); c.fillRect(1240, 1200, 24, 24); c.fillStyle = 'rgba(16,8,38,.7)'; c.fillRect(70, 400, 430, 60); for (let i = 0; i < 10; i += 1) { c.fillStyle = i < 7 ? '#ff5a5f' : '#4a3a6a'; c.fillRect(86 + i * 40, 414, 32, 32); }
  },
  antes(c) { room(c, { wall: '#9b9b95', floor: '#74706a', sofa: '#8a867e', sofaDark: '#6f6b64', wood: '#4b4641' }); soft(c, 5, () => { c.strokeStyle = 'rgba(60,58,54,.5)'; c.lineWidth = 4; c.beginPath(); c.moveTo(1120, 0); c.lineTo(1090, 160); c.lineTo(1150, 300); c.lineTo(1110, 430); c.stroke(); }); c.fillStyle = '#b08a5e'; c.fillRect(1240, 1150, 250, 190); c.fillStyle = '#94724a'; c.fillRect(1240, 1150, 250, 26); c.fillRect(1352, 1150, 26, 190); glow(c, 800, 500, 1300, 'rgba(40,40,45,.4)', 'multiply'); },
  depois(c) { room(c, { wall: '#e9d7bf', floor: '#b98a5c', sofa: '#2f7f79', sofaDark: '#205e5a', rug: '#f4e8d4', art: [[470, 260, 280, 360, '#e07a4f', '#f7d08a'], [800, 330, 220, 280, '#33658a', '#f6ae2d'], [1070, 260, 260, 340, '#f2cc8f', '#81b29a']], light: true, leaf: '#3c7a4f', wood: '#6b4427' }); c.fillStyle = '#f2b134'; c.save(); c.translate(500, 990); c.rotate(-0.25); c.beginPath(); c.roundRect(-80, -80, 160, 160, 26); c.fill(); c.restore(); c.fillStyle = '#e07a4f'; c.save(); c.translate(1100, 990); c.rotate(0.2); c.beginPath(); c.roundRect(-80, -80, 160, 160, 26); c.fill(); c.restore(); },
};

export function draw(name) {
  seed = 7 + [...name].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 1) % 99991;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIDE;
  const context = canvas.getContext('2d');
  SCENES[name](context);
  // Fine grain and a soft vignette take away the look of a plain drawing.
  const grain = context.getImageData(0, 0, SIDE, SIDE); const { data } = grain;
  for (let i = 0; i < data.length; i += 4) { const n = (random() - 0.5) * 11; data[i] += n; data[i + 1] += n; data[i + 2] += n; }
  context.putImageData(grain, 0, 0);
  const v = context.createRadialGradient(800, 800, 700, 800, 800, 1250); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.28)'); context.fillStyle = v; context.fillRect(0, 0, SIDE, SIDE);
  return canvas.toDataURL('image/jpeg', 0.84);
}
