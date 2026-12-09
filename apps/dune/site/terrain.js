import { random } from './map.js';
const TILE = 48,
  TEX = 512,
  N = 256;
const material = { sand: 0, rock: 1, ridge: 3 };
const mineral = [0, 0, 0, 0, 28, 52, 77, 100];
const chalk = [197, 160, 115];
const ochre = [214, 157, 98];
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
// Изгибы дюн меняются плавно по полю ветра, заданному зерном карты.
function windAt(field, x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = ease(0, 1, x - ix),
    fy = ease(0, 1, y - iy);
  const a = (iy & 63) * 64,
    b = ((iy + 1) & 63) * 64;
  const u = ix & 63,
    v = (ix + 1) & 63;
  return (
    (field[a + u] * (1 - fx) + field[a + v] * fx) * (1 - fy) +
    (field[b + u] * (1 - fx) + field[b + v] * fx) * fy
  );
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
    const rng = random(s.seed ^ 0x48e67a);
    this.windField = Float32Array.from({ length: 64 * 64 }, () => rng());
    this.codes = new Uint8Array(s.cells.length);
    this.spiceFringe = new Uint16Array(s.cells.length);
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
      const delta = mineral[code] - mineral[this.codes[i]];
      this.codes[i] = code;
      const x = i % this.width,
        y = Math.floor(i / this.width);
      if (delta) {
        // При добыче меняется и песчаная кайма залежи. Веса ядра в сумме дают 16.
        for (let j = Math.max(0, y - 1); j <= Math.min(this.height - 1, y + 1); j++)
          for (let k = Math.max(0, x - 1); k <= Math.min(this.width - 1, x + 1); k++)
            this.spiceFringe[j * this.width + k] += delta * (j === y ? 2 : 1) * (k === x ? 2 : 1);
      }
      if (!this.chunks.size) continue;
      // Смешивание пород и тень уступа заходят на соседние клетки.
      for (const [key, part] of this.chunks)
        if (
          x >= part.x - 3 &&
          y >= part.y - 3 &&
          x < part.x + part.w + 3 &&
          y < part.y + part.h + 3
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
        const core = weights[4] * 0.28 + weights[5] * 0.52 + weights[6] * 0.77 + weights[7];
        const fringe =
          (this.spiceFringe[a] * wa +
            this.spiceFringe[b] * wb +
            this.spiceFringe[c] * wc +
            this.spiceFringe[d] * wd) /
          1600;
        const deposit = 0.4 * core + 0.6 * fringe;
        const rim =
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
        const along = 0.86 * x - 0.51 * y,
          across = 0.51 * x + 0.86 * y;
        const bend = windAt(this.windField, along / 206, across / 238);
        const drift = windAt(this.windField, along / 131 + 23, across / 154 + 11);
        const phase =
          across / 169 + 0.72 * bend + 0.2 * drift + 0.13 * Math.sin(along / 94 + bend * 3.2);
        const cycle = phase - Math.floor(phase);
        const lee = ease(0.7, 0.99, cycle);
        const profile = ease(0.025, 0.74, cycle) * (1 - lee);
        // Пологая наветренная сторона, острый гребень и короткий склон делят одно поле высот.
        const dune = profile * (3 + 18 * drift) * (1 - gravel) * (1 - 0.6 * deposit);
        const terrace = ease(0.69, 0.8, rim + (strata - 0.5) * 0.15);
        heights[(row + pad) * stride + col + pad] =
          dune +
          gravel * 2.4 +
          shelf * (6.8 + 3.2 * m) +
          upper * (2.9 + 2.8 * bend) +
          terrace * (3.2 + 2.4 * strata) +
          ridge * (7.2 + 6.4 * strata + 4.5 * m);
        if (col < 0 || row < 0 || col >= w || row >= h) continue;
        const sx = Math.floor(x * 1.48 + this.seed + y * 0.19 + wave) & (TEX - 1),
          sy = Math.floor(y * 1.48 + this.seed + x * 0.12 + 11 * Math.sin(x / 88)) & (TEX - 1);
        const ripplePhase =
          across * 0.78 + 4.2 * Math.sin(along / 39 + bend * 4) + 17 * bend + 8 * drift;
        const ripples = Math.sin(ripplePhase) * (0.009 + 0.022 * drift) * (1 - 0.7 * lee);
        const slip = ease(0.7, 0.78, cycle) * (1 - ease(0.78, 0.99, cycle));
        const crest = ease(0.59, 0.7, cycle) * (1 - ease(0.71, 0.785, cycle)) * (0.4 + 0.6 * drift);
        const sandLight =
          1 +
          (profile * 0.086 + crest * 0.105 - slip * 0.055 + ripples + (bend - 0.5) * 0.085) *
            (1 - 0.36 * deposit);
        const off = (sy * TEX * 2 + sx) * 4,
          dx = TEX * 4,
          dy = TEX * TEX * 8;
        // Внешние прожилки редеют вместе с концентрацией минерала.
        const brokenEdge = deposit * (1 - deposit) * ((m - 0.5) * 0.85 + (strata - 0.5) * 0.42);
        const spice = 0.96 * Math.pow(clamp(deposit + brokenEdge, 0, 1), 0.9);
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
        const face = (1 - terrace) * shelf * 0.72;
        const seam = face * ease(0.35, 0.88, Math.cos(32 * rim + strata * 3.5 + bend));
        const dust = 0.075 + (1 - upper) * 0.09 + 0.1 * bend;
        const crag = ridge * 0.86 + (1 - ridge) * face;
        for (let k = 0; k < 3; k++) {
          const sandGrain = src[off + k] * (1 - mix) + src[alternate - dx + k] * mix;
          const crystals =
            src[off + dy + k] * (1 - 0.58 * mix) + src[alternate - dx + dy + k] * 0.58 * mix;
          const sand =
            (0.66 * ochre[k] + 0.34 * sandGrain) * sandLight * (1 - spice) +
            crystals * (0.95 + 0.05 * sandLight) * spice;
          const rawPlate = src[off + dx + k] * (1 - mix) + src[alternate + k] * mix;
          const plate = rawPlate * (1 - dust) + chalk[k] * dust;
          const ledges = src[off + dx + dy + k] * (1 - mix) + src[alternate + dy + k] * mix;
          const bed = (plate * (1 - crag) + ledges * crag) * (1 - 0.12 * seam);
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
