import { random } from './map.js';
const TILE = 48,
  TEX = 512,
  N = 256;
const material = { sand: 0, rock: 1, spice: 2, ridge: 3 };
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
    this.canvas = document.createElement('canvas');
    this.width = s.width;
    this.height = s.height;
    this.tile = Math.min(TILE, Math.floor(2496 / s.width));
    this.canvas.width = this.width * this.tile;
    this.canvas.height = this.height * this.tile;
    this.ctx = this.canvas.getContext('2d');
    this.src = repeatableAtlas(image);
    this.noise = noiseMap(s.seed);
    this.seed = s.seed;
    this.cells = [];
    this.update(s);
  }
  update(s) {
    let left = this.width,
      top = this.height,
      right = -1,
      bottom = -1;
    for (let i = 0; i < s.cells.length; i++)
      if (this.cells[i] !== s.cells[i]) {
        const x = i % this.width,
          y = Math.floor(i / this.width);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    if (right < 0) return;
    this.cells = s.cells.slice();
    const codes = this.cells.map((c) => material[c]);
    const x0 = Math.max(0, (left - 1) * this.tile),
      y0 = Math.max(0, (top - 1) * this.tile);
    const w = Math.min(this.width * this.tile, (right + 2) * this.tile) - x0,
      h = Math.min(this.height * this.tile, (bottom + 2) * this.tile) - y0;
    this.paint(codes, x0, y0, w, h);
  }
  paint(codes, x0, y0, w, h) {
    const pad = 10,
      stride = w + pad * 2;
    const heights = new Float32Array(stride * (h + 2 * pad)),
      image = this.ctx.createImageData(w, h);
    const src = this.src,
      noise = this.noise,
      pixels = image.data,
      weights = new Float32Array(4);
    const at = (x, y) =>
      codes[clamp(y, 0, this.height - 1) * this.width + clamp(x, 0, this.width - 1)];
    for (let row = -pad; row < h + pad; row++) {
      const y = clamp(row + y0, 0, this.height * this.tile - 1),
        wave = 17 * Math.sin(y / 109) + 11 * Math.sin(y / 61);
      for (let col = -pad; col < w + pad; col++) {
        const x = clamp(col + x0, 0, this.width * this.tile - 1);
        const n = noise[(y & 255) * N + (x & 255)] / 255,
          m = noise[((y + 81) & 255) * N + ((x + 47) & 255)] / 255;
        const gx = (x + 14 * (n - 0.5)) / this.tile - 0.5,
          gy = (y + 14 * (m - 0.5)) / this.tile - 0.5;
        const ix = Math.floor(gx),
          iy = Math.floor(gy),
          fx = gx - ix,
          fy = gy - iy;
        weights.fill(0);
        weights[at(ix, iy)] += (1 - fx) * (1 - fy);
        weights[at(ix + 1, iy)] += fx * (1 - fy);
        weights[at(ix, iy + 1)] += (1 - fx) * fy;
        weights[at(ix + 1, iy + 1)] += fx * fy;
        const rock = weights[1] + weights[3],
          rim = rock + (n - 0.5) * 0.28;
        const shelf = ease(0.43, 0.59, rim),
          gravel = ease(0.25, 0.64, rim);
        heights[(row + pad) * stride + col + pad] =
          gravel * 2.4 + shelf * (7.6 + 4.4 * m) + ease(0.4, 0.79, weights[3]) * 7.6;
        if (col < 0 || row < 0 || col >= w || row >= h) continue;
        const sx = Math.floor(x + this.seed + y * 0.13 + wave) & (TEX - 1),
          sy = Math.floor(y + this.seed + x * 0.08 + 11 * Math.sin(x / 88)) & (TEX - 1);
        // Пологие гребни ветра считаются в координатах мира, независимо от повторения текстуры.
        const wind =
          (x * 0.46 +
            y * 0.89 +
            18 * Math.sin(x / 151 + y / 163) +
            21 * Math.sin(x / 211 - y / 183) +
            (this.seed % 967)) *
          0.044;
        const relief = Math.sin(wind) * 0.046 + Math.sin(wind * 1.81 + m * 0.45) * 0.014;
        const sandLight = 1 + relief * (1 - 0.6 * weights[2]);
        const off = (sy * TEX * 2 + sx) * 4,
          dx = TEX * 4,
          dy = TEX * TEX * 8;
        const spice =
            0.8 * ease(0.16, 0.85, weights[2] / Math.max(0.001, 1 - rock) + (m - 0.5) * 0.2),
          ridge = ease(0.26, 0.72, weights[3] / Math.max(0.001, rock));
        const stone = shelf * 0.73 + gravel * 0.27,
          talus = (1 - shelf) * gravel;
        const grain = (noise[((y * 3) & 255) * N + ((x * 3) & 255)] / 255 - 0.5) * 30 * talus;
        const i = (row * w + col) * 4;
        for (let k = 0; k < 3; k++) {
          const sand = src[off + k] * sandLight * (1 - spice) + src[off + dy + k] * spice;
          const bed = src[off + dx + k] * (1 - ridge) + src[off + dx + dy + k] * ridge;
          pixels[i + k] = sand * (1 - stone) + bed * stone + grain;
        }
        pixels[i + 3] = 255;
      }
    }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y + pad) * stride + x + pad,
          z = heights[p];
        const normal =
          (heights[p + 2] - heights[p - 2]) * 0.035 +
          (heights[p + 2 * stride] - heights[p - 2 * stride]) * 0.046;
        const shade =
          Math.max(
            0,
            heights[p - 5 * stride - 4] - z - 1.2,
            (heights[p - 9 * stride - 7] - z - 2.6) * 0.76,
          ) * 0.042;
        const light = clamp(1 + normal - shade, 0.59, 1.26),
          i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) pixels[i + k] *= light;
      }
    this.ctx.putImageData(image, x0, y0);
  }
}
