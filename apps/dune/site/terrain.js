import { random } from './map.js';
const TILE = 48,
  TEX = 512,
  N = 256;
const material = { sand: 0, rock: 1, ridge: 3 };
// Четыре степени выработки обновляют только соседние фрагменты поверхности.
function surfaceCode(ground, amount) {
  if (ground !== 'spice') return material[ground] ?? 0;
  if (amount <= 0) return material.sand;
  return 4 + Number(amount > 35) + Number(amount > 80) + Number(amount > 135);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function ease(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function noiseMap(seed) {
  const out = new Uint8Array(N * N),
    rng = random(seed);
  const lattice = Array.from({ length: N * N }, () => rng());
  function octave(x, y, step) {
    const ix = Math.floor(x / step) * step,
      iy = Math.floor(y / step) * step;
    const fx = ease(0, step, x - ix),
      fy = ease(0, step, y - iy);
    const at = (dx, dy) => lattice[((iy + dy) & 255) * N + ((ix + dx) & 255)];
    return (
      (at(0, 0) * (1 - fx) + at(step, 0) * fx) * (1 - fy) +
      (at(0, step) * (1 - fx) + at(step, step) * fx) * fy
    );
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      out[y * N + x] =
        255 *
        (0.48 * octave(x, y, 32) + 0.31 * octave(x, y, 16) + 0.15 * octave(x, y, 4) + 0.06 * rng());
  return out;
}
// Сшиваем поля каждой текстуры внахлёст. Направление песчаной ряби сохраняется на шве.
function repeatableAtlas(image) {
  const tile = document.createElement('canvas');
  const margin = 64,
    side = TEX + margin;
  tile.width = tile.height = 2 * side;
  const g = tile.getContext('2d');
  g.drawImage(image, 0, 0, tile.width, tile.height);
  const src = g.getImageData(0, 0, tile.width, tile.height).data;
  const result = new Uint8ClampedArray(4 * (2 * TEX) ** 2);
  for (let t = 0; t < 4; t++)
    for (let y = 0; y < TEX; y++)
      for (let x = 0; x < TEX; x++) {
        const tx = ease(TEX - margin, TEX, x),
          ty = ease(TEX - margin, TEX, y);
        const sx = (t % 2) * side + x + margin,
          sy = Math.floor(t / 2) * side + y + margin;
        const a = (sy * tile.width + sx) * 4,
          b = a - (tx ? TEX * 4 : 0),
          c = a - (ty ? TEX * tile.width * 4 : 0),
          d = b + c - a;
        const i = 4 * ((y + Math.floor(t / 2) * TEX) * (TEX * 2) + x + (t % 2) * TEX);
        for (let k = 0; k < 3; k++)
          result[i + k] =
            (src[a + k] * (1 - tx) + src[b + k] * tx) * (1 - ty) +
            (src[c + k] * (1 - tx) + src[d + k] * tx) * ty;
      }
  return result;
}
export class Terrain {
  constructor(s, image) {
    this.width = s.width;
    this.height = s.height;
    this.src = repeatableAtlas(image);
    this.noise = noiseMap(s.seed);
    this.seed = s.seed;
    this.codes = new Uint8Array(s.cells.length);
    this.bedrock = new Float32Array(s.cells.length);
    this.chunks = new Map();
    this.update(s);
  }
  update(s) {
    let reshape = false;
    for (let i = 0; i < s.cells.length; i++) {
      const code = surfaceCode(s.cells[i], s.spice[i]);
      if (code === this.codes[i]) continue;
      const wasRock = this.codes[i] === 1 || this.codes[i] === 3;
      if (wasRock !== (code === 1 || code === 3)) reshape = true;
      this.codes[i] = code;
      if (!this.chunks.size) continue;
      const x = i % this.width,
        y = Math.floor(i / this.width);
      // Смешивание пород и тень уступа заходят на соседние клетки.
      for (const [key, part] of this.chunks)
        if (
          x >= part.x - 2 &&
          y >= part.y - 2 &&
          x < part.x + part.w + 2 &&
          y < part.y + part.h + 2
        )
          this.chunks.delete(key);
    }
    if (reshape) {
      // Соседние породы округляют углы плато. Центр каждой строительной клетки остаётся скалой.
      const rock = (x, y) => {
        const k =
          this.codes[clamp(y, 0, this.height - 1) * this.width + clamp(x, 0, this.width - 1)];
        return Number(k === 1 || k === 3);
      };
      for (let y = 0; y < this.height; y++)
        for (let x = 0; x < this.width; x++) {
          const adjacent = rock(x - 1, y) + rock(x + 1, y) + rock(x, y - 1) + rock(x, y + 1);
          const corners =
            rock(x - 1, y - 1) + rock(x + 1, y - 1) + rock(x - 1, y + 1) + rock(x + 1, y + 1);
          this.bedrock[y * this.width + x] = 0.62 * rock(x, y) + 0.075 * adjacent + 0.02 * corners;
        }
    }
  }
  draw(g, s, left, top, width, height, scale) {
    const tile = scale <= 35 ? 32 : scale <= 63 ? 56 : 80,
      span = 4;
    const right = Math.min(this.width, Math.ceil(left + width)),
      bottom = Math.min(this.height, Math.ceil(top + height));
    const x0 = Math.max(0, Math.floor(left / span) * span),
      y0 = Math.max(0, Math.floor(top / span) * span);
    for (let y = y0; y < bottom; y += span)
      for (let x = x0; x < right; x += span) {
        const part = this.chunk(s, x, y, tile, span);
        if (part) g.drawImage(part.canvas, x, y, part.w + 1 / tile, part.h + 1 / tile);
      }
    const view = [x0, y0, right >> 2, bottom >> 2, tile].join(':');
    if (this.view !== view && typeof requestIdleCallback === 'function') {
      this.view = view;
      if (this.idle) cancelIdleCallback(this.idle);
      const ring = [];
      for (let y = Math.max(0, y0 - span); y < Math.min(this.height, bottom + span); y += span)
        for (let x = Math.max(0, x0 - span); x < Math.min(this.width, right + span); x += span)
          if (x < x0 || x >= right || y < y0 || y >= bottom) ring.push([x, y]);
      const warm = (deadline) => {
        while (ring.length && deadline.timeRemaining() > 9) {
          const [x, y] = ring.shift();
          this.chunk(s, x, y, tile, span);
        }
        this.idle = ring.length ? requestIdleCallback(warm) : 0;
      };
      this.idle = requestIdleCallback(warm);
    }
    const capacity = Math.max(64, (Math.ceil(width / span) + 3) * (Math.ceil(height / span) + 3));
    while (this.chunks.size > capacity) this.chunks.delete(this.chunks.keys().next().value);
  }
  chunk(s, x, y, tile, span) {
    const key = tile + ':' + x + ':' + y;
    let part = this.chunks.get(key);
    if (part) this.chunks.delete(key);
    else {
      const w = Math.min(span, this.width - x),
        h = Math.min(span, this.height - y);
      let seen = false;
      for (let row = y; row < y + h && !seen; row++)
        for (let col = x; col < x + w; col++)
          if (s.seen[row * this.width + col]) {
            seen = true;
            break;
          }
      if (!seen) return null;
      const canvas = document.createElement('canvas');
      canvas.width = w * tile + 1;
      canvas.height = h * tile + 1;
      this.paint(
        this.codes,
        x * tile,
        y * tile,
        canvas.width,
        canvas.height,
        tile,
        canvas.getContext('2d'),
      );
      part = { x, y, w, h, canvas };
    }
    this.chunks.set(key, part);
    return part;
  }
  paint(codes, x0, y0, w, h, tile, ctx) {
    const offset = (n) => Math.max(1, Math.round((n * tile) / TILE)),
      pad = offset(10),
      stride = w + pad * 2;
    const heights = new Float32Array(stride * (h + 2 * pad)),
      image = ctx.createImageData(w, h);
    const src = this.src,
      noise = this.noise,
      pixels = image.data,
      weights = new Float32Array(8);
    const at = (x, y) => clamp(y, 0, this.height - 1) * this.width + clamp(x, 0, this.width - 1);
    // На крупном плане поле смешивания должно быть непрерывным между отсчётами шума.
    const patchAt = (x, y) => {
      const ix = Math.floor(x),
        iy = Math.floor(y);
      const a = (iy & 255) * N,
        b = ((iy + 1) & 255) * N;
      const u = ix & 255,
        v = (ix + 1) & 255;
      const fx = x - ix,
        fy = y - iy;
      return (
        ((noise[a + u] * (1 - fx) + noise[a + v] * fx) * (1 - fy) +
          (noise[b + u] * (1 - fx) + noise[b + v] * fx) * fy) /
        255
      );
    };
    for (let row = -pad; row < h + pad; row++) {
      const y = (clamp(row + y0, 0, this.height * tile - 1) * TILE) / tile,
        wave = 17 * Math.sin(y / 109) + 11 * Math.sin(y / 61);
      for (let col = -pad; col < w + pad; col++) {
        const x = (clamp(col + x0, 0, this.width * tile - 1) * TILE) / tile;
        const n = noise[(y & 255) * N + (x & 255)] / 255,
          m = noise[((y + 81) & 255) * N + ((x + 47) & 255)] / 255;
        const gx = (x + 23 * (n - 0.5) + 3.7 * Math.sin(y / 23 + this.seed)) / TILE - 0.5,
          gy = (y + 23 * (m - 0.5) + 3.2 * Math.sin(x / 26 - this.seed)) / TILE - 0.5;
        const ix = Math.floor(gx),
          iy = Math.floor(gy),
          fx = gx - ix,
          fy = gy - iy;
        const a = at(ix, iy),
          b = at(ix + 1, iy),
          c = at(ix, iy + 1),
          d = at(ix + 1, iy + 1);
        const wa = (1 - fx) * (1 - fy),
          wb = fx * (1 - fy),
          wc = (1 - fx) * fy,
          wd = fx * fy;
        weights.fill(0);
        weights[codes[a]] += wa;
        weights[codes[b]] += wb;
        weights[codes[c]] += wc;
        weights[codes[d]] += wd;
        const deposit = weights[4] * 0.28 + weights[5] * 0.52 + weights[6] * 0.77 + weights[7];
        const rock = weights[1] + weights[3],
          rim =
            this.bedrock[a] * wa +
            this.bedrock[b] * wb +
            this.bedrock[c] * wc +
            this.bedrock[d] * wd +
            (n - 0.5) * 0.28;
        // Разная ширина слоёв образует ступени и осыпь вдоль скальной кромки.
        const strata = noise[((y * 0.58 + 57) & 255) * N + ((x * 0.84 + 29) & 255)] / 255;
        const shelf = ease(0.43, 0.58, rim + (strata - 0.5) * 0.08),
          gravel = ease(0.22, 0.62, rim);
        const upper = ease(0.59, 0.72, rim + (strata - 0.5) * 0.11);
        // Один профиль по всей гряде связывает её подножия и освещённые уступы.
        const ridge = ease(0.16, 0.88, weights[3]);
        heights[(row + pad) * stride + col + pad] =
          gravel * 2.4 +
          shelf * (7.3 + 4.6 * m) +
          upper * (3.4 + 2.4 * strata) +
          ridge * (7.2 + 6.4 * strata + 4.5 * m);
        if (col < 0 || row < 0 || col >= w || row >= h) continue;
        const sx = Math.floor(x * 1.48 + this.seed + y * 0.19 + wave) & (TEX - 1),
          sy = Math.floor(y * 1.48 + this.seed + x * 0.12 + 11 * Math.sin(x / 88)) & (TEX - 1);
        // Пологие гребни ветра считаются в координатах мира, независимо от повторения текстуры.
        const wind =
          (x * 0.46 +
            y * 0.89 +
            18 * Math.sin(x / 151 + y / 163) +
            21 * Math.sin(x / 211 - y / 183) +
            (this.seed % 967)) *
          0.044;
        // Ветер оставляет длинный наветренный склон и короткую затенённую подветренную грань.
        const along = x * 0.85 - y * 0.47;
        const phase = wind * 0.093 + 0.31 * Math.sin(along / 185) + 0.1 * Math.sin(along / 78);
        const cycle = phase - Math.floor(phase);
        const crest = ease(0.75, 0.81, cycle);
        const slip = crest * (1 - ease(0.82, 1, cycle));
        const dune =
          0.19 + 0.68 * ease(-0.68, 0.7, Math.sin(along / 155 + wind * 0.16 + this.seed));
        const ripples = Math.sin(x * 0.77 + y * 1.2 + 3 * Math.sin(x / 33) + 1.8 * m) * 0.011;
        const relief =
          0.03 * Math.sin(wind * 0.57) +
          dune * (0.19 * ease(0.09, 0.77, cycle) * (1 - crest) - 0.19 * slip) +
          ripples * (1 - slip);
        const sandLight = 1 + relief * (1 - 0.68 * deposit);
        const off = (sy * TEX * 2 + sx) * 4,
          dx = TEX * 4,
          dy = TEX * TEX * 8;
        const spice =
          0.92 * ease(0.08, 0.99, deposit / Math.max(0.001, 1 - rock) + (m - 0.5) * 0.19);
        const stone = shelf * 0.73 + gravel * 0.27,
          talus = (1 - shelf) * gravel;
        const grain = (noise[((y * 3) & 255) * N + ((x * 3) & 255)] / 255 - 0.5) * 30 * talus;
        const patch = patchAt(x * 0.15 + 19, y * 0.15 + 33);
        const ox = (Math.floor(x * 1.12 + y * 0.18 + wave) + this.seed + 227) & (TEX - 1);
        const oy = (Math.floor(y * 1.16 - x * 0.21) + this.seed + 83) & (TEX - 1);
        const alternate = (oy * TEX * 2 + ox) * 4 + dx;
        const i = (row * w + col) * 4;
        // Узкая зона смешивания оставляет читаемыми трещины в цельных плитах.
        const mix = ease(0.38, 0.56, patch);
        const face = (1 - upper) * shelf * 0.64;
        const crag = ridge * 0.86 + (1 - ridge) * face;
        for (let k = 0; k < 3; k++) {
          const sand = src[off + k] * sandLight * (1 - spice) + src[off + dy + k] * spice;
          const plate = src[off + dx + k] * (1 - mix) + src[alternate + k] * mix;
          const ledges = src[off + dx + dy + k] * (1 - mix) + src[alternate + dy + k] * mix;
          const bed = plate * (1 - crag) + ledges * crag;
          pixels[i + k] = sand * (1 - stone) + bed * stone + grain;
        }
        pixels[i + 3] = 255;
      }
    }
    const d2 = offset(2),
      d4 = offset(4),
      d5 = offset(5),
      d7 = offset(7),
      d9 = offset(9);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y + pad) * stride + x + pad,
          z = heights[p];
        const normal =
          (heights[p + d2] - heights[p - d2]) * 0.035 +
          (heights[p + d2 * stride] - heights[p - d2 * stride]) * 0.046;
        const shade =
          Math.max(
            0,
            heights[p - d5 * stride - d4] - z - 1.2,
            (heights[p - d9 * stride - d7] - z - 2.6) * 0.76,
          ) * 0.042;
        const light = clamp(1 + normal - shade, 0.59, 1.26),
          i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) pixels[i + k] *= light;
      }
    ctx.putImageData(image, 0, 0);
  }
}
