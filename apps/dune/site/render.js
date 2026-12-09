import { buildingFrames, structureFrame, buildingMotion } from './structures.js';
import { drawFoundations } from './environment.js';
import { cellIndex, inBounds, center, ring } from './map.js';
import { types, sideColor, stats, flying, foot } from './data.js';
import { placement, power } from './game.js';

import { Terrain } from './terrain.js';
const biome = { sand: 0, rock: 1, spice: 2, ridge: 3 };
const miniColor = ['#b99563', '#776d60', '#ca7239', '#4f4942'];
const makeCanvas = (w, h) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h });
const FOG_SCALE = 20;
const FOG_COLOR = '#141711';
function makeFogBrush() {
  const radius = FOG_SCALE * 1.7;
  const brush = makeCanvas(radius * 2, radius * 2);
  const ctx = brush.getContext('2d');
  const shade = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  // Непрозрачное ядро покрывает углы неразведанной клетки. Полутень ложится на разведанный рельеф.
  shade.addColorStop(0.44, FOG_COLOR);
  shade.addColorStop(0.55, FOG_COLOR + 'cf');
  shade.addColorStop(0.69, FOG_COLOR + '63');
  shade.addColorStop(0.85, FOG_COLOR + '17');
  shade.addColorStop(1, FOG_COLOR + '00');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, brush.width, brush.height);
  return brush;
}
// Номера ячеек атласа построек и строки восьмиракурсного атласа подвижных юнитов.
const mobileRows = new Map(
  [8, 10, 24, 9, 22, 11, 23, 13, 26, 27, 28, 12, 30, 29, 25].map((id, row) => [id, row]),
);
function houseArt(source, house) {
  if (house === 'atreides') return source;
  const c = makeCanvas(source.width, source.height),
    g = c.getContext('2d');
  g.drawImage(source, 0, 0);
  const pixels = g.getImageData(0, 0, c.width, c.height),
    p = pixels.data;
  const hex = sideColor(house).slice(1),
    tint = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 220);
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 2] > p[i] * 1.17 && p[i + 2] > p[i + 1] * 1.07 && p[i + 3]) {
      const l = p[i + 2];
      p[i] = l * tint[0];
      p[i + 1] = l * tint[1];
      p[i + 2] = l * tint[2];
    }
  }
  g.putImageData(pixels, 0, 0);
  return c;
}
export async function loadArt() {
  const get = async (name) => {
    const img = new Image();
    img.src = new URL('./assets/' + name, import.meta.url);
    await img.decode();
    return img;
  };
  const [sheet, extra, terrain, headings, frigate, refinery, foundation, structures] =
    await Promise.all(
      [
        'units.png',
        'arsenal.png',
        'terrain.jpg',
        'headings.webp',
        'frigate.webp',
        'refinery.webp',
        'foundation.webp',
        'structures.webp',
      ].map(get),
    );
  const width = Math.ceil(Math.max(sheet.width, extra.width) / 4) * 4,
    combined = makeCanvas(width, width * 2),
    g = combined.getContext('2d');
  g.drawImage(sheet, 0, 0, width, width);
  g.drawImage(extra, 0, width, width, width);
  return {
    sheet: combined,
    headings,
    frames: new Map(),
    terrain,
    frigate,
    refinery,
    foundation,
    structures,
    dish: structureFrame({ structures }, 15),
  };
}
export function sprite(
  g,
  art,
  kind,
  house,
  x,
  y,
  w,
  h,
  angle = Math.PI * 0.75,
  castShadow = false,
  state = null,
) {
  const n = stats(kind, house).sprite,
    row = mobileRows.get(n);
  if (kind === 'slab' || kind === 'slab4') {
    const count = kind === 'slab' ? 1 : 2,
      side = art.foundation.width / 2;
    for (let j = 0; j < count; j++)
      for (let i = 0; i < count; i++)
        g.drawImage(
          art.foundation,
          i * side,
          j * side,
          side,
          side,
          x - w / 2 + (i * w) / count,
          y - h / 2 + (j * h) / count,
          w / count,
          h / count,
        );
    return;
  }
  if (n < 0) {
    g.fillStyle = n === -2 ? '#65594a' : '#b4aa94';
    g.fillRect(x - w * 0.46, y - h * 0.43, w * 0.92, h * 0.86);
    g.strokeStyle = '#736f63';
    g.strokeRect(x - w * 0.46, y - h * 0.43, w * 0.92, h * 0.86);
    return;
  }
  const frame = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  const key = house + ':' + n + ':' + (row === undefined ? 0 : frame);
  let image = art.frames.get(key);
  if (!image && (kind === 'refinery' || buildingFrames.has(kind))) {
    image = houseArt(
      kind === 'refinery' ? art.refinery : structureFrame(art, buildingFrames.get(kind)),
      house,
    );
    art.frames.set(key, image);
  }
  if (!image) {
    const mobile = row !== undefined,
      sheet = mobile ? art.headings : art.sheet;
    const sw = sheet.width / (mobile ? 8 : 4),
      sh = mobile ? sw : sheet.height / 8;
    const cell = makeCanvas(sw, sh);
    cell
      .getContext('2d')
      .drawImage(
        sheet,
        (mobile ? frame : n % 4) * sw,
        (mobile ? row : Math.floor(n / 4)) * sh,
        sw,
        sh,
        0,
        0,
        sw,
        sh,
      );
    image = houseArt(cell, house);
    art.frames.set(key, image);
  }
  if (castShadow) {
    const shadowKey = 'shadow:' + n + ':' + (row === undefined ? 0 : frame);
    let shadow = art.frames.get(shadowKey);
    if (!shadow) {
      shadow = makeCanvas(image.width, image.height);
      const ctx = shadow.getContext('2d');
      ctx.filter = 'blur(' + Math.max(1, image.width * 0.013) + 'px)';
      ctx.drawImage(image, 0, 0);
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = '#352a26';
      ctx.fillRect(0, 0, shadow.width, shadow.height);
      art.frames.set(shadowKey, shadow);
    }
    g.save();
    g.translate(x + w * 0.11, y + h * 0.16);
    g.transform(1, 0, -0.23, 0.79, 0, 0);
    g.globalAlpha = 0.25;
    g.drawImage(shadow, -w / 2, -h / 2, w, h);
    g.restore();
  }
  g.drawImage(image, x - w / 2, y - h / 2, w, h);
  if (buildingFrames.has(kind)) buildingMotion(g, art, kind, house, x, y, w, h, state, sprite);
}
// Переносим пыль вдоль поверхности к заборному гребню перед машиной.
function drawIntake(g, u, time) {
  g.save();
  g.translate(u.x, u.y);
  g.rotate(u.angle - Math.PI);
  const plume = g.createRadialGradient(0, -0.49, 0.04, 0, -0.56, 0.61);
  plume.addColorStop(0, '#63371655');
  plume.addColorStop(0.48, '#a8663250');
  plume.addColorStop(1, '#b5753900');
  g.fillStyle = plume;
  g.beginPath();
  g.ellipse(0, -0.59, 0.47, 0.41, 0, 0, Math.PI * 2);
  g.fill();
  g.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1,
      phase = (time * 0.92 + i * 0.382) % 1;
    const x = side * (0.14 + Math.floor(i / 2) * 0.1),
      y = -0.9 - 0.12 * Math.sin(i * 2.6);
    g.strokeStyle = 'rgba(97,52,26,' + (0.09 + 0.2 * Math.sin(phase * Math.PI)) + ')';
    g.lineWidth = 0.018 + 0.019 * phase;
    g.beginPath();
    g.moveTo(x * (1 - 0.43 * phase), y + 0.37 * phase);
    g.quadraticCurveTo(
      x * (0.91 - 0.46 * phase),
      y + 0.4 * phase + 0.07,
      x * (0.67 - 0.43 * phase),
      y + 0.4 * phase + 0.13,
    );
    g.stroke();
  }
  g.restore();
}
function drawDocked(g, art, b, u, time, still) {
  const d = u.docking,
    front = d.dy === 1,
    x = front ? b.x + Math.floor(b.w / 2) + 0.5 : d.x;
  g.save();
  g.translate(x, d.y);
  g.rotate(Math.atan2(-d.dx, d.dy));
  // Крыша и боковые стойки естественно перекрывают кабину, когда машина заезжает в ворота.
  const lintel = front ? -1.21 : -0.66,
    apron = front ? -0.5 : -0.49;
  g.beginPath();
  g.moveTo(-2.3, 1.4);
  g.lineTo(-2.3, apron);
  g.lineTo(-0.43, apron);
  g.lineTo(-0.43, lintel);
  g.lineTo(0.43, lintel);
  g.lineTo(0.43, apron);
  g.lineTo(2.3, apron);
  g.lineTo(2.3, 1.4);
  g.closePath();
  g.clip();
  const depth = (u.x - d.x) * d.dx + (u.y - d.y) * d.dy;
  const receiving =
    d.phase === 'unload' && b.unloading?.unit === u.id && time - b.unloading.at < 0.3;
  if (receiving) {
    // Под выпускным люком видна короткая непрерывная осыпь и пыль на решётке.
    const lip = front ? -0.92 : -0.66;
    const sway = still ? 0 : Math.sin(time * 9) * 0.025;
    const fall = g.createLinearGradient(0, lip, 0, lip + 0.28);
    fall.addColorStop(0, '#593418e0');
    fall.addColorStop(0.48, '#be7846bb');
    fall.addColorStop(1, '#bf865000');
    g.fillStyle = fall;
    g.beginPath();
    g.moveTo(-0.11, lip);
    g.lineTo(0.11, lip);
    g.quadraticCurveTo(0.12, lip + 0.13, 0.22 + sway, lip + 0.26);
    g.lineTo(-0.22 + sway, lip + 0.26);
    g.quadraticCurveTo(-0.08, lip + 0.12, -0.11, lip);
    g.fill();
    const glow = g.createRadialGradient(0, lip + 0.23, 0.02, 0, lip + 0.23, 0.42);
    glow.addColorStop(
      0,
      'rgba(188,112,53,' + (still ? 0.31 : 0.32 + 0.09 * Math.sin(time * 6)) + ')',
    );
    glow.addColorStop(1, '#a66e3400');
    g.fillStyle = glow;
    g.fillRect(-0.44, -1.2, 0.88, 0.94);
    g.fillStyle = '#21180f66';
    for (let slat = 0; slat < 4; slat++) g.fillRect(-0.32, -0.68 - slat * 0.06, 0.64, 0.018);
  }
  // Рисуем машину в мировом курсе даже у бокового сервисного въезда.
  g.rotate(-Math.atan2(-d.dx, d.dy));
  sprite(
    g,
    art,
    u.kind,
    u.house,
    u.x - x,
    u.y - d.y,
    1.32 * 1.06,
    1.32 * 1.08,
    u.angle - Math.PI,
    true,
  );
  g.rotate(Math.atan2(-d.dx, d.dy));
  const shadow = g.createLinearGradient(0, lintel, 0, apron);
  shadow.addColorStop(0, '#1b160fe0');
  shadow.addColorStop(1, '#25190e00');
  if (depth < -0.3) {
    g.fillStyle = shadow;
    g.fillRect(-0.43, lintel, 0.86, apron - lintel);
  }
  g.restore();
}
export class Field {
  constructor(canvas, mini, art) {
    this.el = canvas;
    this.g = canvas.getContext('2d');
    this.mini = mini;
    this.art = art;
    this.zoom = 1;
    this.fog = makeCanvas(1, 1);
    this.fogBrush = makeFogBrush();
    this.contact = makeCanvas(96, 96);
    const shadow = this.contact.getContext('2d'),
      falloff = shadow.createRadialGradient(48, 48, 2, 48, 48, 46);
    falloff.addColorStop(0, '#24180f8c');
    falloff.addColorStop(0.54, '#291c1266');
    falloff.addColorStop(1, '#36281e00');
    shadow.fillStyle = falloff;
    shadow.fillRect(0, 0, 96, 96);
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.reset();
  }
  reset() {
    this.seed = null;
    this.terrain = null;
    this.fogKey = '';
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
      w / s.width,
      h / s.height,
      Math.min(70, Math.max(33, Math.min(w / 15, h / 10.5))) * this.zoom,
    );
    const cw = w / cell,
      ch = h / cell;
    s.camera.x = Math.max(cw / 2, Math.min(s.width - cw / 2, s.camera.x));
    s.camera.y = Math.max(ch / 2, Math.min(s.height - ch / 2, s.camera.y));
    Object.assign(this, { w, h, cell, scale, left: s.camera.x - cw / 2, top: s.camera.y - ch / 2 });
  }
  edgePointer(x, y, previous, now) {
    const r = this.el.getBoundingClientRect();
    if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
    const band = Math.min(12, r.width / 8, r.height / 8);
    if (!band) return null;
    const axis = (offset, extent) =>
      Math.max(0, 1 - (extent - offset) / band) - Math.max(0, 1 - offset / band);
    const dx = axis(x - r.left, r.width),
      dy = axis(y - r.top, r.height);
    if (!dx && !dy) return null;
    const sameEdge =
      previous &&
      Math.sign(dx) === Math.sign(previous.dx) &&
      Math.sign(dy) === Math.sign(previous.dy);
    return { x, y, dx, dy, since: sameEdge ? previous.since : now };
  }
  panAtEdge(s, pointer, now, seconds) {
    const ramp = Math.min(1, (now - pointer.since - 300) / 180);
    if (ramp <= 0 || !this.cell) return null;
    this.pan(s, pointer.dx, pointer.dy, seconds * ramp);
    return this.point(pointer.x, pointer.y);
  }
  pan(s, dx, dy, seconds) {
    const step = (620 * seconds) / (this.cell * Math.max(1, Math.hypot(dx, dy)));
    s.camera.x += dx * step;
    s.camera.y += dy * step;
    this.layout(s);
  }
  point(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    return {
      x: (clientX - r.left) / this.cell + this.left,
      y: (clientY - r.top) / this.cell + this.top,
    };
  }
  draw(s, selection, hover, placing, boxStart, remainder = 0) {
    this.layout(s);
    if (!this.w) return;
    if (!this.terrain || this.terrain.seed !== s.seed)
      this.terrain = new Terrain(s, this.art.terrain);
    else this.terrain.update(s);
    const key = s.seen.join('');
    if (this.fog.width !== s.width * FOG_SCALE || this.fog.height !== s.height * FOG_SCALE) {
      this.fog.width = s.width * FOG_SCALE;
      this.fog.height = s.height * FOG_SCALE;
      this.fogKey = '';
    }
    if (this.fogKey !== key) {
      this.fogKey = key;
      const f = this.fog.getContext('2d');
      f.clearRect(0, 0, this.fog.width, this.fog.height);
      f.fillStyle = FOG_COLOR;
      const radius = this.fogBrush.width / 2;
      for (let i = 0; i < s.seen.length; i++) {
        if (s.seen[i]) continue;
        const x = i % s.width,
          y = Math.floor(i / s.width);
        f.fillRect(x * FOG_SCALE, y * FOG_SCALE, FOG_SCALE, FOG_SCALE);
        if (
          ring.some(
            ([dx, dy]) => inBounds(s, x + dx, y + dy) && s.seen[cellIndex(s, x + dx, y + dy)],
          )
        ) {
          f.drawImage(
            this.fogBrush,
            (x + 0.5) * FOG_SCALE - radius,
            (y + 0.5) * FOG_SCALE - radius,
          );
        }
      }
    }
    const g = this.g,
      cell = this.cell;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.save();
    g.scale(cell, cell);
    g.translate(-this.left, -this.top);
    g.imageSmoothingQuality = 'high';
    this.terrain.draw(g, s, this.left, this.top, this.w / cell, this.h / cell, cell * this.scale);
    drawFoundations(
      g,
      this.art,
      s,
      this.left,
      this.top,
      this.left + this.w / cell,
      this.top + this.h / cell,
    );
    if (placing) {
      g.lineWidth = 0.017;
      g.strokeStyle = '#e4d6ae55';
      for (
        let y = Math.max(0, Math.floor(this.top));
        y < Math.min(s.height, this.top + this.h / cell + 1);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(this.left));
          x < Math.min(s.width, this.left + this.w / cell + 1);
          x++
        )
          if (s.seen[cellIndex(s, x, y)] && s.cells[cellIndex(s, x, y)] === 'rock')
            g.strokeRect(x, y, 1, 1);
    }
    const docked = new Map(s.objects.filter((e) => e.docking).map((u) => [u.docking.ref, u]));
    for (const e of [...s.objects].sort((a, b) => a.y + a.h - b.y - b.h)) {
      if (e.docking && s.objects.some((b) => b.id === e.docking.ref)) continue;
      const p = center(e);
      if (
        p.x < this.left - 3 ||
        p.x > this.left + this.w / cell + 3 ||
        p.y < this.top - 3 ||
        p.y > this.top + this.h / cell + 3
      )
        continue;
      if (!inBounds(s, p.x, p.y) || !s.seen[cellIndex(s, p.x, p.y)]) continue;
      const selected = selection.includes(e.id);
      const w = e.w || { infantry: 0.66, trike: 0.85, harvester: 1.32 }[e.kind] || 1.06,
        h = e.h || w;
      if (
        e.kind === 'harvester' &&
        e.order === 'harvest' &&
        !e.path.length &&
        s.clock - e.intakeAt < 0.35
      )
        drawIntake(g, e, this.reducedMotion.matches ? 0 : s.clock);
      if (!this.reducedMotion.matches && !e.w && !flying(e.kind) && !foot(e.kind)) {
        const ground = s.cells[cellIndex(s, e.x, e.y)];
        if ((ground === 'sand' || ground === 'spice') && e.path.length) {
          const heading = e.angle + (e.kind === 'harvester' ? Math.PI : 0);
          for (let i = 0; i < 3; i++) {
            const phase = (s.clock * 0.95 + e.id * 0.37 + i / 3) % 1;
            const behind = 0.3 + phase * 0.9;
            const spread = Math.sin(e.id + i * 2.6 + phase * 2) * (0.1 + 0.14 * phase);
            const x = e.x - Math.sin(heading) * behind + Math.cos(heading) * spread;
            const y = e.y + Math.cos(heading) * behind + Math.sin(heading) * spread;
            g.beginPath();
            g.fillStyle = 'rgba(226,187,125,' + (1 - phase) * 0.36 + ')';
            g.ellipse(x, y, 0.09 + phase * 0.21, 0.06 + phase * 0.12, 0, 0, 2 * Math.PI);
            g.fill();
          }
        }
      }
      // Мягкая полутень и плотная контактная тень лежат на поверхности при любом курсе.
      g.drawImage(this.contact, p.x - w * 0.47 + 0.06, p.y - h * 0.34 + 0.09, w * 0.94, h * 0.71);
      sprite(
        g,
        this.art,
        e.kind,
        e.house,
        p.x,
        p.y,
        w * 1.06,
        h * 1.08,
        (e.angle || 0) - (e.kind === 'harvester' ? Math.PI : 0),
        true,
        e.w
          ? {
              time:
                this.reducedMotion.matches ||
                (e.kind === 'radar' && e.house === s.house && !power(s).online)
                  ? 0
                  : s.clock + remainder + e.id * 0.19,
              job: e.job,
              working: e.working,
            }
          : null,
      );
      if (e.kind === 'refinery' && docked.has(e.id)) {
        const truck = docked.get(e.id);
        drawDocked(g, this.art, e, truck, s.clock, this.reducedMotion.matches);
        if (selection.includes(truck.id))
          this.brackets(g, truck.x - 0.63, truck.y - 0.6, 1.26, 1.2, '#ffdc8d');
      }
      if (selected || e.hp / e.max < 0.99) {
        const bw = Math.min(w, 1.55);
        g.fillStyle = '#191c19';
        g.fillRect(p.x - bw / 2, p.y - h * 0.59, bw, 0.065);
        g.fillStyle = e.hp / e.max < 0.4 ? '#ef8b58' : sideColor(e.house);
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
    for (const depot of s.objects) {
      const delivery = depot.unloading;
      if (!delivery || s.clock - delivery.at > 1.15 || !s.seen[cellIndex(s, depot.x, depot.y)])
        continue;
      const p = center(depot);
      if (depot.house === s.house) {
        g.save();
        g.translate(p.x, depot.y - 0.18);
        g.scale(1 / cell, 1 / cell);
        g.font = 'bold 12px system-ui';
        g.textAlign = 'center';
        g.fillStyle = '#26221cee';
        g.fillRect(-32, -17, 64, 20);
        g.fillStyle = '#ffcf77';
        g.fillText('+' + Math.floor(delivery.delivered) + ' кр.', 0, -3);
        g.fillRect(-30, 0, 60 * Math.min(1, delivery.delivered / delivery.total), 2);
        g.restore();
      }
    }
    for (const run of s.deliveries || []) {
      const r = s.objects.find((e) => e.id === run.ref);
      if (!r) continue;
      const f = Math.max(0, Math.min(1, (s.clock - run.start) / (run.at - run.start))),
        p = center(r);
      const x = p.x + 1.8 - (1 - f) * 8,
        y = p.y + 1.5 - (1 - f) * 4;
      if (inBounds(s, x, y) && s.seen[cellIndex(s, x, y)])
        sprite(g, this.art, 'carryall', run.house, x, y, 1.8, 1.8, 2);
    }
    for (const port of s.objects) {
      if (port.kind !== 'starport' || port.hp <= 0) continue;
      const remaining = port.freightAt - s.clock;
      if (remaining <= 7) this.drawFrigate(s, port, -Math.max(0, remaining) / 7);
      const elapsed = s.clock - port.departedAt;
      if (elapsed >= 0 && elapsed < 3) this.drawFrigate(s, port, elapsed / 3);
    }
    if (s.worm && s.seen[cellIndex(s, s.worm.x, s.worm.y)]) {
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
      if (!s.seen[cellIndex(s, f.b.x, f.b.y)]) continue;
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
    for (const e of s.objects) {
      if (
        !e.w ||
        (!e.job && !e.completed?.length) ||
        e.hp <= 0 ||
        e.house !== s.house ||
        !s.seen[cellIndex(s, e.x, e.y)]
      )
        continue;
      const width = Math.min(82, Math.max(48, e.w * cell * 0.74));
      const progress = e.job?.progress ?? 1;
      g.save();
      g.translate(e.x + e.w / 2, e.y - e.h * 0.09);
      g.scale(1 / cell, 1 / cell);
      g.fillStyle = '#20211df2';
      g.fillRect(-width / 2, -20, width, 15);
      g.fillStyle = progress >= 1 ? '#9cce95' : '#e1ad5e';
      g.fillRect(1 - width / 2, -8, (width - 2) * progress, 2);
      g.fillStyle = '#fff0ce';
      g.font = 'bold 10px system-ui';
      g.textAlign = 'center';
      const label = !e.job
        ? 'Готово · ' + e.completed.length
        : e.kind === 'starport'
          ? progress >= 1
            ? 'Разгрузка'
            : 'Рейс · ' + Math.ceil(e.freightAt - s.clock) + ' с'
          : Math.floor(progress * 100) + '%';
      g.fillText(label, 0, -10);
      g.restore();
    }
    g.drawImage(this.fog, 0, 0, s.width, s.height);
    const producer =
      selection.length === 1 && s.objects.find((e) => e.id === selection[0] && e.house === s.house);
    if (producer?.rally) this.drawRally(g, producer);
    if (hover && inBounds(s, hover.x, hover.y)) {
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
    if (boxStart && hover) {
      const dx = hover.x - boxStart.x,
        dy = hover.y - boxStart.y;
      g.fillStyle = '#a9d9bc27';
      g.fillRect(boxStart.x, boxStart.y, dx, dy);
      g.strokeStyle = '#c3ecc6';
      g.lineWidth = 1.3 / cell;
      g.strokeRect(boxStart.x, boxStart.y, dx, dy);
    }
    g.restore();
    this.drawMini(s);
  }
  drawFrigate(s, port, offset) {
    const p = center(port),
      x = p.x + offset * 11,
      y = p.y + offset * 6;
    if (!inBounds(s, x, y) || !s.seen[cellIndex(s, x, y)]) return;
    const g = this.g,
      image = this.art.frigate,
      altitude = Math.abs(offset);
    g.fillStyle = 'rgba(29,23,19,0.28)';
    g.beginPath();
    g.ellipse(x + 0.2 + altitude, y + 0.22 + altitude, 1.1, 0.65, 0.35, 0, 2 * Math.PI);
    g.fill();
    const w = 2.85,
      h = (w * image.height) / image.width;
    g.drawImage(image, x - w / 2, y - h / 2, w, h);
  }
  drawRally(g, building) {
    const from = center(building),
      { x, y } = building.rally;
    g.save();
    g.strokeStyle = '#ffda86';
    g.lineWidth = 1.5 / this.cell;
    g.setLineDash([0.13, 0.11]);
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(x, y);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 2 / this.cell;
    g.strokeStyle = '#2b281f';
    g.fillStyle = '#ffda86';
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - 0.56);
    g.lineTo(x + 0.38, y - 0.44);
    g.lineTo(x, y - 0.32);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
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
    g.setTransform(w / s.width, 0, 0, h / s.height, 0, 0);
    for (let k = 0; k < s.cells.length; k++) {
      g.fillStyle = s.seen[k] ? miniColor[biome[s.cells[k]]] : '#222a24';
      g.fillRect(k % s.width, Math.floor(k / s.width), 1.02, 1.02);
    }
    g.drawImage(this.fog, 0, 0, s.width, s.height);
    const radar =
      s.objects.some((e) => e.house === s.house && e.kind === 'radar') && power(s).online;
    for (const e of s.objects) {
      const p = center(e);
      if (!s.seen[cellIndex(s, p.x, p.y)] || (e.house !== s.house && !radar)) continue;
      g.fillStyle = sideColor(e.house);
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
