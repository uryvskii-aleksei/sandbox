import { W, H, index, inside, center } from './map.js';
import { types, houses, stats } from './data.js';
import { placement, power } from './game.js';

const TILE = 48;
const biome = { sand: 0, rock: 1, spice: 2, ridge: 3 };
const miniColor = ['#b99563', '#776d60', '#ca7239', '#4f4942'];
const makeCanvas = (w, h) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h });
export async function loadArt() {
  const get = async (name) => {
    const img = new Image();
    img.src = new URL('./assets/' + name, import.meta.url);
    await img.decode();
    return img;
  };
  const [sheet, extra, terrain] = await Promise.all([
    get('units.png'),
    get('arsenal.png'),
    get('terrain.jpg'),
  ]);
  const sprites = {};
  for (const house of Object.keys(houses)) {
    const c = makeCanvas(sheet.width, sheet.height * 2),
      g = c.getContext('2d');
    g.drawImage(sheet, 0, 0);
    g.drawImage(extra, 0, sheet.height, sheet.width, sheet.height);
    if (house !== 'atreides') {
      const pixels = g.getImageData(0, 0, c.width, c.height),
        p = pixels.data;
      for (let i = 0; i < p.length; i += 4) {
        if (p[i + 2] > p[i] * 1.17 && p[i + 2] > p[i + 1] * 1.07 && p[i + 3]) {
          const l = p[i + 2];
          p[i] = house === 'ordos' ? l * 0.51 : l * 1.4;
          p[i + 1] = house === 'ordos' ? l * 1.21 : l * 0.44;
          p[i + 2] = house === 'corrino' ? l * 1.25 : l * 0.43;
        }
      }
      g.putImageData(pixels, 0, 0);
    }
    sprites[house] = c;
  }
  return { sprites, terrain };
}
export function sprite(g, art, kind, house, x, y, w, h, angle = 0) {
  const n = stats(kind, house).sprite;
  if (n < 0) {
    g.fillStyle = n === -2 ? '#65594a' : '#b4aa94';
    g.fillRect(x - w * 0.46, y - h * 0.43, w * 0.92, h * 0.86);
    g.strokeStyle = '#736f63';
    g.strokeRect(x - w * 0.46, y - h * 0.43, w * 0.92, h * 0.86);
    return;
  }
  const img = art.sprites[house],
    sw = img.width / 4,
    sh = img.height / 8;
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.drawImage(img, (n % 4) * sw, Math.floor(n / 4) * sh, sw, sh, -w / 2, -h / 2, w, h);
  g.restore();
}
function terrainLayer(s, img) {
  const w = W * TILE,
    h = H * TILE,
    c = makeCanvas(w, h),
    g = c.getContext('2d');
  const size = 384,
    tile = makeCanvas(size * 2, size * 2),
    tg = tile.getContext('2d');
  tg.drawImage(img, 0, 0, tile.width, tile.height);
  const src = tg.getImageData(0, 0, tile.width, tile.height).data,
    out = g.createImageData(w, h);
  const mirror = (n) => {
    const a = n % (size * 2);
    return a < size ? a : size * 2 - 1 - a;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const at = (x, y) => biome[s.cells[index(clamp(x, 0, W - 1), clamp(y, 0, H - 1))]];
  for (let y = 0; y < h; y++) {
    const wy = Math.sin(y * 0.059 + s.seed) * 2.6 + Math.sin(y * 0.021) * 4.5;
    const wave = 22 * Math.sin(y / 109) + 12 * Math.sin(y / 61);
    for (let x = 0; x < w; x++) {
      const gx = (x + wy) / TILE - 0.5,
        gy = (y + Math.sin(x * 0.041) * 4 + Math.sin(x * 0.13 + y * 0.048) * 1.6) / TILE - 0.5;
      const ix = Math.floor(gx),
        iy = Math.floor(gy),
        fx = gx - ix,
        fy = gy - iy;
      const a = at(ix, iy),
        b = at(ix + 1, iy),
        d = at(ix, iy + 1),
        e = at(ix + 1, iy + 1);
      const weights = [0, 0, 0, 0];
      weights[a] += (1 - fx) * (1 - fy);
      weights[b] += fx * (1 - fy);
      weights[d] += (1 - fx) * fy;
      weights[e] += fx * fy;
      let first = 0,
        next = 1;
      for (let k = 1; k < 4; k++) if (weights[k] > weights[first]) first = k;
      next = first === 0 ? 1 : 0;
      for (let k = 0; k < 4; k++) if (k !== first && weights[k] > weights[next]) next = k;
      const blend = clamp(0.5 - (weights[first] - weights[next]) * 3.2, 0, 0.5);
      const sx = mirror(Math.floor(x + s.seed + y * 0.21 + wave)),
        sy = mirror(
          Math.floor(y + s.seed + x * 0.13 + 16 * Math.sin(x / 87) + 13 * Math.sin((x + y) / 123)),
        ),
        offset = (k) => 4 * ((sy + Math.floor(k / 2) * size) * size * 2 + sx + (k % 2) * size);
      const p = offset(first),
        q = offset(next),
        i = 4 * (y * w + x);
      const edge = first === 1 && next === 0 && weights[first] < 0.68 ? 0.9 : 1;
      for (let k = 0; k < 3; k++)
        out.data[i + k] = (src[p + k] * (1 - blend) + src[q + k] * blend) * edge;
      out.data[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return c;
}
export class Field {
  constructor(canvas, mini, art) {
    this.el = canvas;
    this.g = canvas.getContext('2d');
    this.mini = mini;
    this.art = art;
    this.zoom = 1;
    this.fog = makeCanvas(W * 5, H * 5);
    this.reset();
  }
  reset() {
    this.seed = null;
    this.terrain = null;
    this.fogKey = '';
    this.lastTerrainCount = -1;
  }
  layout(s) {
    const rect = this.el.getBoundingClientRect(),
      w = rect.width,
      h = rect.height;
    if (!w || !h) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    if (this.el.width !== Math.round(w * scale) || this.el.height !== Math.round(h * scale)) {
      this.el.width = Math.round(w * scale);
      this.el.height = Math.round(h * scale);
    }
    const cell = Math.max(
      w / W,
      h / H,
      Math.min(70, Math.max(33, Math.min(w / 15, h / 10.5))) * this.zoom,
    );
    const cw = w / cell,
      ch = h / cell;
    s.camera.x = Math.max(cw / 2, Math.min(W - cw / 2, s.camera.x));
    s.camera.y = Math.max(ch / 2, Math.min(H - ch / 2, s.camera.y));
    Object.assign(this, { w, h, cell, scale, left: s.camera.x - cw / 2, top: s.camera.y - ch / 2 });
  }
  point(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    return {
      x: (clientX - r.left) / this.cell + this.left,
      y: (clientY - r.top) / this.cell + this.top,
    };
  }
  draw(s, selection, hover, placing) {
    this.layout(s);
    if (!this.w) return;
    const count = s.cells.reduce((n, c) => n + (c === 'spice'), 0);
    if (this.seed !== s.seed || count !== this.lastTerrainCount) {
      this.terrain = terrainLayer(s, this.art.terrain);
      this.seed = s.seed;
      this.lastTerrainCount = count;
      this.fogKey = '';
    }
    const key = s.seen.join('');
    if (this.fogKey !== key) {
      this.fogKey = key;
      const f = this.fog.getContext('2d');
      f.clearRect(0, 0, this.fog.width, this.fog.height);
      for (let i = 0; i < s.seen.length; i++)
        if (!s.seen[i]) {
          f.fillStyle = '#141711';
          f.fillRect((i % W) * 5, Math.floor(i / W) * 5, 5, 5);
        }
    }
    const g = this.g,
      cell = this.cell;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.save();
    g.scale(cell, cell);
    g.translate(-this.left, -this.top);
    g.drawImage(this.terrain, 0, 0, W, H);
    for (let k = 0; k < s.slabs.length; k++)
      if (s.slabs[k]) {
        const x = k % W,
          y = Math.floor(k / W);
        g.fillStyle = '#afa48d';
        g.fillRect(x + 0.015, y + 0.015, 0.97, 0.97);
        g.strokeStyle = '#796f61';
        g.lineWidth = 0.018;
        g.strokeRect(x + 0.08, y + 0.08, 0.84, 0.84);
        g.fillStyle = '#736a5d';
        for (const d of [0.12, 0.84]) {
          g.fillRect(x + d, y + 0.12, 0.035, 0.035);
          g.fillRect(x + d, y + 0.84, 0.035, 0.035);
        }
      }
    if (placing) {
      g.lineWidth = 0.017;
      g.strokeStyle = '#e4d6ae55';
      for (
        let y = Math.max(0, Math.floor(this.top));
        y < Math.min(H, this.top + this.h / cell + 1);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(this.left));
          x < Math.min(W, this.left + this.w / cell + 1);
          x++
        )
          if (s.seen[index(x, y)] && s.cells[index(x, y)] === 'rock') g.strokeRect(x, y, 1, 1);
    }
    for (const e of [...s.objects].sort((a, b) => a.y + a.h - b.y - b.h)) {
      const p = center(e);
      if (!inside(p.x, p.y) || !s.seen[index(p.x, p.y)]) continue;
      const selected = e.id === selection;
      const w = e.w || { infantry: 0.66, trike: 0.85, harvester: 1.32 }[e.kind] || 1.06,
        h = e.h || w;
      g.fillStyle = 'rgba(35,23,12,.32)';
      g.beginPath();
      g.ellipse(p.x + 0.09, p.y + 0.16, w * 0.47, h * 0.38, 0, 0, Math.PI * 2);
      g.fill();
      sprite(g, this.art, e.kind, e.house, p.x, p.y, w * 1.06, h * 1.08, e.w ? 0 : e.angle);
      if (e.w && e.kind !== 'wall') {
        g.fillStyle = houses[e.house].color;
        g.fillRect(p.x - 0.23, p.y + h * 0.33, 0.46, 0.046);
      }
      if (selected || e.hp / e.max < 0.99) {
        const bw = Math.min(w, 1.55);
        g.fillStyle = '#191c19';
        g.fillRect(p.x - bw / 2, p.y - h * 0.59, bw, 0.065);
        g.fillStyle = e.hp / e.max < 0.4 ? '#ef8b58' : houses[e.house].color;
        g.fillRect(p.x - bw / 2, p.y - h * 0.59, (bw * e.hp) / e.max, 0.065);
      }
      if (selected) {
        this.brackets(g, p.x - w / 2 - 0.07, p.y - h / 2 - 0.07, w + 0.14, h + 0.14, '#ffdc8d');
        if (e.path.length) {
          g.beginPath();
          g.moveTo(p.x, p.y);
          for (const dest of e.path) g.lineTo(dest.x, dest.y);
          g.lineWidth = 0.037;
          g.strokeStyle = '#f5dd9f99';
          g.setLineDash([0.15, 0.14]);
          g.stroke();
          g.setLineDash([]);
        }
      }
    }
    for (const run of s.deliveries || []) {
      const r = s.objects.find((e) => e.id === run.ref);
      if (!r) continue;
      const f = Math.max(0, Math.min(1, (s.clock - run.start) / (run.at - run.start))),
        p = center(r);
      const x = p.x + 1.8 - (1 - f) * 8,
        y = p.y + 1.5 - (1 - f) * 4;
      if (inside(x, y) && s.seen[index(x, y)])
        sprite(g, this.art, 'carryall', run.house, x, y, 1.8, 1.8, 2);
    }
    if (s.worm && s.seen[index(s.worm.x, s.worm.y)]) {
      g.strokeStyle = '#edb460';
      g.lineWidth = 0.08;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.ellipse(
          s.worm.x,
          s.worm.y,
          0.5 + k * 0.4 + Math.sin(s.clock * 4) * 0.15,
          0.28 + k * 0.21,
          0,
          0,
          Math.PI * 2,
        );
        g.stroke();
      }
    }
    for (const f of s.effects) {
      if (!s.seen[index(f.b.x, f.b.y)]) continue;
      g.beginPath();
      if (f.style === 'blast') {
        g.fillStyle = '#f9b74d99';
        g.arc(f.b.x, f.b.y, Math.max(0.1, 1 - f.ttl), 0, Math.PI * 2);
        g.fill();
      } else {
        g.strokeStyle = { gas: '#8ed285', sonic: '#78d9ff', rocket: '#ff8e46', shot: '#ffe8a0' }[
          f.style
        ];
        g.lineWidth = f.style === 'sonic' ? 0.15 : 0.049;
        g.moveTo(f.a.x, f.a.y);
        g.lineTo(f.b.x, f.b.y);
        g.stroke();
      }
    }
    g.drawImage(this.fog, 0, 0, W, H);
    if (hover && inside(hover.x, hover.y)) {
      const x = Math.floor(hover.x),
        y = Math.floor(hover.y);
      if (placing) {
        const t = types[placing],
          c = placement(s, placing, x, y).ok ? '#a8e39b' : '#f18560';
        g.fillStyle = c + '55';
        g.fillRect(x, y, t.w, t.h);
        this.brackets(g, x, y, t.w, t.h, c);
        g.globalAlpha = 0.55;
        sprite(g, this.art, placing, s.house, x + t.w / 2, y + t.h / 2, t.w, t.h);
        g.globalAlpha = 1;
      } else {
        this.brackets(g, x + 0.05, y + 0.05, 0.9, 0.9, '#f6deab90');
      }
    }
    g.restore();
    this.drawMini(s);
  }
  brackets(g, x, y, w, h, col) {
    g.strokeStyle = col;
    g.lineWidth = 0.035;
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      let dx = a ? -1 : 1,
        dy = b ? -1 : 1;
      g.beginPath();
      g.moveTo(x + w * a + 0.21 * dx, y + h * b);
      g.lineTo(x + w * a, y + h * b);
      g.lineTo(x + w * a, y + h * b + 0.21 * dy);
      g.stroke();
    }
  }
  drawMini(s) {
    const g = this.mini.getContext('2d'),
      w = this.mini.width,
      h = this.mini.height;
    g.setTransform(w / W, 0, 0, h / H, 0, 0);
    for (let k = 0; k < s.cells.length; k++) {
      g.fillStyle = s.seen[k] ? miniColor[biome[s.cells[k]]] : '#222a24';
      g.fillRect(k % W, Math.floor(k / W), 1.02, 1.02);
    }
    const radar =
      s.objects.some((e) => e.house === s.house && e.kind === 'radar') && power(s).online;
    for (const e of s.objects) {
      const p = center(e);
      if (!s.seen[index(p.x, p.y)] || (e.house !== s.house && !radar)) continue;
      g.fillStyle = houses[e.house].color;
      g.fillRect(e.x, e.y, e.w || 0.85, e.h || 0.85);
    }
    g.strokeStyle = '#f8dc9e';
    g.lineWidth = 0.3;
    g.strokeRect(
      this.left + 0.15,
      this.top + 0.15,
      this.w / this.cell - 0.3,
      this.h / this.cell - 0.3,
    );
  }
}
