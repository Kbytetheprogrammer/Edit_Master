// Curves and LUT files.

const byte = value => Math.max(0, Math.min(255, Math.round(value)));

/** Smooth curve through points [x, y] (0–1) that never overshoots them. */
export function curveAt(points, x) {
  if (!points?.length) return x;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points.at(-1)[0]) return points.at(-1)[1];
  const slope = index => (points[index + 1][1] - points[index][1]) / Math.max(1e-6, points[index + 1][0] - points[index][0]);
  const tangent = index => {
    if (index === 0) return slope(0);
    if (index === points.length - 1) return slope(index - 1);
    const [before, after] = [slope(index - 1), slope(index)];
    return before * after <= 0 ? 0 : 2 * before * after / (before + after);
  };
  const index = points.findIndex((point, position) => position < points.length - 1 && x < points[position + 1][0]);
  const [x0, y0] = points[index];
  const [x1, y1] = points[index + 1];
  const width = x1 - x0;
  const t = (x - x0) / width;
  const y = (2 * t ** 3 - 3 * t ** 2 + 1) * y0 + (t ** 3 - 2 * t ** 2 + t) * width * tangent(index) + (3 * t ** 2 - 2 * t ** 3) * y1 + (t ** 3 - t ** 2) * width * tangent(index + 1);
  return Math.max(0, Math.min(1, y));
}

/** 256 entries with the result for red, green and blue. The `all` curve is applied after each one. */
export function curveTable(curves) {
  const table = new Uint8Array(1024);
  for (let index = 0; index < 256; index += 1) {
    ['r', 'g', 'b'].forEach((channel, offset) => { table[index * 4 + offset] = byte(curveAt(curves.all, curveAt(curves[channel], index / 255)) * 255); });
    table[index * 4 + 3] = 255;
  }
  return table;
}

/** Read a .cube file (3D). Returns { size, data } with the colours in base64. */
export function parseCube(text) {
  let size = 0;
  let low = [0, 0, 0];
  let high = [1, 1, 1];
  const values = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || /^TITLE/i.test(line)) continue;
    const parts = line.split(/\s+/);
    if (/^LUT_3D_SIZE$/i.test(parts[0])) size = Number(parts[1]);
    else if (/^LUT_1D_SIZE$/i.test(parts[0])) throw new Error('Este arquivo é uma LUT 1D. Use uma LUT 3D no formato .cube.');
    else if (/^DOMAIN_MIN$/i.test(parts[0])) low = parts.slice(1, 4).map(Number);
    else if (/^DOMAIN_MAX$/i.test(parts[0])) high = parts.slice(1, 4).map(Number);
    else if (parts.length >= 3 && parts.slice(0, 3).every(part => Number.isFinite(Number(part)))) values.push(parts.slice(0, 3).map(Number));
  }
  if (!(size >= 2 && size <= 65) || values.length !== size ** 3) throw new Error('O arquivo .cube está incompleto ou não é uma LUT 3D.');
  if (low.some(Boolean) || high.some(value => value !== 1)) throw new Error('Esta LUT usa uma faixa de cor que o editor ainda não aceita.');
  let binary = '';
  for (const color of values) binary += String.fromCharCode(...color.map(value => byte(value * 255)));
  return { size, data: btoa(binary) };
}
