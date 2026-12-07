import {
  cutsToFell,
  weatherVisibility,
  districts,
  doors,
  isDoorTile,
  landmarks,
  noise,
  props,
  roadFlags,
  size,
  spawn,
  supplies,
  terrain,
  treesNear,
  walls,
  openingsNear,
} from './world.mjs';
import { snowOnTile, weatherAt, gridAt, gridSchedule } from './weather.mjs';
import { fridgeStatus, gameMinute } from './simulation.mjs';
import { daylightAt } from './daylight.mjs';
import { windowState } from './windows.mjs';
import { barricadeHits, doorState } from './openings.mjs';
import { items } from './items.mjs';
import { carHeading, carPoint } from './vehicles.mjs';
import { woundEffects } from './wounds.mjs';
import { roadsideStops, winterPlaces, railTile } from './region.mjs';
import { allFires, fireLit, outdoor } from './camp.mjs';
import { originalFurniture, roomFurniture } from './furniture.mjs';

const tileX = 32;
const tileY = 17;
const font = 'ui-monospace, Menlo, monospace';

const palettes = {
  grass: ['#3b4433', '#3e4935', '#434b36', '#414833', '#394432', '#454d37', '#4b5038'],
  road: ['#444541', '#474743', '#464743', '#42443f', '#494944', '#4b4b45'],
  gravel: ['#565442', '#504e3d', '#595641', '#5b5744', '#525344'],
  yard: ['#646057', '#625e54', '#5e5b51', '#676359'],
  shop: ['#68665c', '#717066', '#737165', '#66675e', '#6c6b60'],
  clinic: ['#8b866c', '#857f69', '#8e896f', '#938d72', '#847f68'],
  house: ['#785e46', '#745940', '#6e553e', '#7e6247', '#755c45'],
  store: ['#807968', '#827d69', '#8b826e', '#777765'],
  water: ['#3a5550', '#3c5854', '#405c55', '#3b5656', '#38534d'],
  bank: ['#5d5f45', '#666647', '#555b43', '#606147'],
  bridge: ['#5f5f57', '#62605a', '#5a5e55'],
  field: ['#6b6444', '#65603f', '#746949', '#706449'],
};
const wallPaint = { shop: '#687274', clinic: '#96947b', house: '#886e53', store: '#7e866d' };

function point(x, y, z = 0) {
  return [(x - y) * tileX, (x + y) * tileY - z];
}

function polygon(ctx, points, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const vertex of points.slice(1)) ctx.lineTo(...vertex);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function line(ctx, from, to, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(...from);
  ctx.lineTo(...to);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function oval(ctx, x, y, w, h, color) {
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function rect(ctx, x, y, w, h, color, z = 0) {
  polygon(
    ctx,
    [point(x, y, z), point(x + w, y, z), point(x + w, y + h, z), point(x, y + h, z)],
    color,
  );
}

function shade(hex, amount) {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift) => Math.min(255, Math.max(0, ((value >> shift) & 255) + amount));
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}

function box(ctx, x, y, w, h, bottom, height, color) {
  const z = bottom + height;
  const a = point(x, y, z);
  const b = point(x + w, y, z);
  const c = point(x + w, y + h, z);
  const d = point(x, y + h, z);
  polygon(ctx, [b, c, point(x + w, y + h, bottom), point(x + w, y, bottom)], shade(color, -27));
  polygon(ctx, [c, d, point(x, y + h, bottom), point(x + w, y + h, bottom)], shade(color, -13));
  polygon(ctx, [a, b, c, d], shade(color, 15));
  line(ctx, d, c, '#161b1780', 0.65);
}

function paintTile(ctx, x, y) {
  const kind = terrain(x, y);
  const palette = palettes[kind];
  rect(ctx, x, y, 1.008, 1.008, palette[Math.floor(noise(x, y) * palette.length)]);
  if (isDoorTile(x, y)) {
    rect(ctx, x + 0.13, y + 0.62, 0.74, 0.38, '#b3a287');
    rect(ctx, x + 0.17, y + 0.65, 0.66, 0.32, '#776b57');
  }
  if (kind === 'water') {
    for (let ripple = 0; ripple < 5; ripple++) {
      const u = 0.08 + noise(x, y, 44 + ripple) * 0.62;
      const v = 0.12 + noise(y, x, 66 + ripple) * 0.77;
      line(ctx, point(x + u, y + v), point(x + u + 0.24, y + v), '#96aba24a', 1);
    }
    return;
  }
  if (kind === 'road' || kind === 'bridge') {
    const road = roadFlags(x, y);
    if (road & 4 && !(road & 2) && y % 3 === 1) {
      rect(ctx, x + 0.46, y + 0.15, 0.08, 0.78, '#9e8b60');
      rect(ctx, x + 0.46, y + 0.44, 0.04, 0.13, '#4a4a41');
    }
    if (road & 8 && !(road & 1) && x % 3 === 1) {
      rect(ctx, x + 0.12, y + 0.46, 0.81, 0.08, '#9e8b60');
      rect(ctx, x + 0.52, y + 0.5, 0.12, 0.04, '#4a4a41');
    }
    if (kind === 'bridge') {
      rect(ctx, x, y + 0.44, 1, 0.04, '#343b36');
      if (x === 13 || x === 15) rect(ctx, x + (x === 13 ? 0.04 : 0.9), y, 0.08, 1, '#b9ad8296');
    }
    if (y === 11 && x >= 13 && x <= 15) {
      for (const stripe of [0.2, 0.58]) rect(ctx, x + stripe, y + 0.2, 0.19, 0.44, '#a4a18a9e');
    }
    if (noise(x, y, 7) > 0.72) {
      const at = point(x + 0.41, y + 0.44);
      oval(ctx, ...at, 14 + noise(y, x) * 6, 3.5, '#292d2a61');
      const bend = point(x + 0.47, y + 0.47);
      line(ctx, point(x + 0.2, y + 0.27), bend, '#282b268e', 1.1);
      line(ctx, bend, point(x + 0.8, y + 0.35), '#282b2677');
      line(ctx, bend, point(x + 0.54, y + 0.75), '#282b2690');
    }
    if ((x === 15 || y === 13) && noise(x, y, 15) > 0.44) {
      const drain = point(x + 0.82, y + 0.79);
      oval(ctx, ...drain, 8, 4, '#2a302b');
      for (let grate = -4; grate <= 4; grate += 2) {
        line(
          ctx,
          [drain[0] + grate - 1, drain[1] - 2],
          [drain[0] + grate + 1, drain[1] + 2],
          '#727569',
          0.7,
        );
      }
    }
  } else if (kind === 'field') {
    for (const slot of [0.22, 0.55, 0.88]) {
      line(ctx, point(x + slot, y), point(x + slot, y + 1), '#45452d', 2);
      line(ctx, point(x + slot + 0.04, y), point(x + slot + 0.04, y + 1), '#82785283', 1);
    }
  } else if (kind === 'house') {
    for (let strip = 0; strip < 3; strip++) {
      line(ctx, point(x, y + strip / 3), point(x + 1, y + strip / 3), '#33271e5c', 0.8);
    }
    line(ctx, point(x, y + ((x + y) % 3) / 3), point(x, y + (((x + y) % 3) + 1) / 3), '#382c235d');
  } else if (kind === 'clinic' || kind === 'shop' || kind === 'yard' || kind === 'store') {
    line(ctx, point(x + 1, y), point(x + 1, y + 1), '#2729224a', 0.75);
    line(ctx, point(x, y + 1), point(x + 1, y + 1), '#2729224a', 0.75);
    if (kind === 'store' && (x + y) % 2 === 0)
      rect(ctx, x + 0.04, y + 0.04, 0.92, 0.92, '#52584857');
    if (kind === 'yard' && y >= 21 && y < 24 && x >= 42 && x < 49 && x % 2 === 0) {
      rect(ctx, x + 0.11, y + 0.1, 0.035, 0.83, '#b4a77897');
    }
  }

  const grassy = kind === 'grass';
  for (let speck = 0; speck < (grassy ? 15 : 8); speck++) {
    const [px, py] = point(x + noise(x, y, speck + 10), y + noise(y, x, speck + 27));
    const length = 1 + noise(x, y, speck + 45) * (grassy ? 7 : 3);
    ctx.fillStyle = grassy ? ['#9594624e', '#212b2655', '#bbb0753b'][speck % 3] : '#20231e28';
    ctx.fillRect(px, py, length, speck % 3 ? 1 : 2);
    if (grassy && speck % 3 === 0) {
      line(ctx, [px + length / 2, py], [px + length / 2 - 2, py - 3], '#9893665e', 0.8);
    }
  }
}

const chunkSize = 16;
const chunkColumns = Math.ceil(size.width / chunkSize);
const chunkRows = Math.ceil(size.height / chunkSize);
const chunkIndex = (x, y) => y * chunkColumns + x;

function unproject(x, y) {
  return { x: (x / tileX + y / tileY) / 2, y: (y / tileY - x / tileX) / 2 };
}

function* chunksIn({ left, top, right, bottom }) {
  const firstX = Math.max(0, Math.floor(unproject(left, top).x / chunkSize));
  const lastX = Math.min(chunkColumns - 1, Math.floor(unproject(right, bottom).x / chunkSize));
  const firstY = Math.max(0, Math.floor(unproject(right, top).y / chunkSize));
  const lastY = Math.min(chunkRows - 1, Math.floor(unproject(left, bottom).y / chunkSize));
  for (let y = firstY; y <= lastY; y++) {
    for (let x = firstX; x <= lastX; x++) {
      const [px, py] = point(x * chunkSize, y * chunkSize);
      if (
        px + chunkSize * tileX >= left &&
        px - chunkSize * tileX <= right &&
        py + chunkSize * 2 * tileY >= top &&
        py <= bottom
      )
        yield { x, y };
    }
  }
}

function makeGroundChunk(x, y, snow) {
  const firstX = x * chunkSize;
  const firstY = y * chunkSize;
  const [left, top] = point(firstX, firstY);
  const offset = chunkSize * tileX + 2;
  const canvas = document.createElement('canvas');
  canvas.width = offset * 2;
  canvas.height = chunkSize * 2 * tileY + 4;
  const ctx = canvas.getContext('2d');
  ctx.translate(offset - left, 2 - top);
  for (let row = firstY; row < Math.min(size.height, firstY + chunkSize); row++) {
    for (let column = firstX; column < Math.min(size.width, firstX + chunkSize); column++) {
      paintTile(ctx, column, row);
      const kind = terrain(column, row);
      if (
        snowOnTile(snow, column, row) &&
        ['grass', 'field', 'bank', 'gravel', 'yard', 'road', 'bridge'].includes(kind)
      ) {
        const bare = kind === 'road' || kind === 'bridge';
        rect(ctx, column, row, 1.005, 1.005, bare ? '#b9c5c547' : '#cad6d1b8');
        if (noise(column, row) > 0.4) rect(ctx, column + 0.1, row + 0.19, 0.46, 0.07, '#f0f6eb9a');
      }
      if (railTile(column, row)) {
        rect(ctx, column + 0.12, row + 0.04, 0.18, 0.92, '#655848');
        for (const off of [0.23, 0.74]) rect(ctx, column, row + off, 1, 0.055, '#b2b6ac');
      }
    }
  }
  return { canvas, x: left - offset, y: top - 2 };
}

function groundCache() {
  const cache = new Map();
  return (x, y, snow) => {
    const key = chunkIndex(x, y) * 5 + snow;
    const chunk = cache.get(key) || makeGroundChunk(x, y, snow);
    cache.delete(key);
    cache.set(key, chunk);
    if (cache.size > 26) cache.delete(cache.keys().next().value);
    return chunk;
  };
}

function paintBoards(ctx, at, hits, bottom) {
  const count = Math.ceil(hits / 3);
  for (let index = 0; index < count; index++) {
    const z = bottom + index * 7;
    const tilt = index % 2 ? -2 : 2;
    const color = ['#a27d4e', '#8c6844', '#b4915e'][index];
    polygon(
      ctx,
      [at(0.075, z), at(0.93, z + tilt), at(0.93, z + tilt + 5), at(0.075, z + 5)],
      color,
      '#544433',
    );
    line(ctx, at(0.16, z + 2), at(0.84, z + tilt + 2), '#d1ab7080', 1);
    for (const offset of [0.13, 0.87])
      oval(ctx, ...at(offset, z + tilt * offset + 3), 1, 1, '#514939');
  }
}

function paintDoor(ctx, door, game) {
  const { x, y } = door;
  const state = doorState(game, door);
  const at = (offset, z) => point(x - 0.5 + offset, y + 0.095, z);
  const painted = state.mode === 'open' ? (offset, z) => point(x - 0.4, y - offset, z) : at;
  box(ctx, x - 0.5, y - 0.1, 0.1, 0.2, 0, 37, '#6c5941');
  box(ctx, x + 0.4, y - 0.1, 0.1, 0.2, 0, 37, '#6c5941');
  line(ctx, at(0.06, 37), at(0.94, 37), '#8f7b5c', 2);
  if (state.mode !== 'broken') {
    polygon(
      ctx,
      [painted(0.1, 1), painted(0.9, 1), painted(0.9, 35), painted(0.1, 35)],
      '#6e5942',
      '#3d362b',
    );
    for (const offset of [0.27, 0.48, 0.69]) {
      line(ctx, painted(offset, 2), painted(offset, 34), '#493c2d', 1);
    }
    oval(ctx, ...painted(0.79, 15), 2, 1.6, state.locked ? '#d1a568' : '#a8a28a');
    if (state.hits) line(ctx, painted(0.65, 21), painted(0.29, 11), '#b69a6f', 1.4);
  } else {
    line(ctx, at(0.15, 4), at(0.58, 0), '#967653', 2.8);
    line(ctx, at(0.43, 0), at(0.89, 6), '#766047', 2.8);
  }
  paintBoards(ctx, at, barricadeHits(game, door), 8);
  if (door.alarmed) {
    const until = game.shopAlarms.get(door);
    const ringing = until > game.elapsed;
    const light =
      ringing && Math.floor(game.elapsed * 4) % 2
        ? '#fff0a3'
        : until === undefined || ringing
          ? '#e85c44'
          : '#615756';
    box(ctx, x + 0.28, y - 0.06, 0.24, 0.15, 36, 6, '#51494a');
    oval(ctx, ...at(0.91, 40), 2.4, 1.8, light);
  }
}

function paintWall(ctx, wall, game) {
  const { x, y, axis, kind, back, window } = wall;
  const horizontal = axis === 'x';
  const w = horizontal ? 1 : 0.19;
  const h = horizontal ? 0.19 : 1;
  const height = back ? 57 : 12;
  const left = x - w / 2;
  const top = y - h / 2;
  const color = wallPaint[kind];
  const at = (offset, z) =>
    horizontal
      ? point(left + offset, top + h + 0.012, z)
      : point(left + w + 0.012, top + offset, z);
  if (window) {
    const { mode, rattleAt } = windowState(game, window);
    const sill = back ? 19 : 13;
    const head = back ? 43 : 36;
    const strip = (from, to, z, rise, color) => {
      if (horizontal) box(ctx, left + from, top, to - from, h, z, rise, color);
      else box(ctx, left, top + from, w, to - from, z, rise, color);
    };
    strip(0, 1, 0, sill, color);
    strip(0, 0.16, sill, head - sill, color);
    strip(0.84, 1, sill, head - sill, color);
    strip(0, 1, head, back ? 14 : 2, color);
    if (mode === 'closed') {
      polygon(ctx, [at(0.16, sill), at(0.84, sill), at(0.84, head), at(0.16, head)], '#3d504a');
      polygon(
        ctx,
        [at(0.23, sill + 3), at(0.77, sill + 3), at(0.77, head - 4), at(0.23, head - 4)],
        '#87998a',
      );
      line(ctx, at(0.24, sill + 5), at(0.65, head - 5), '#c0c8a48a', 1.8);
      line(ctx, at(0.5, sill + 1), at(0.5, head - 1), '#46564a', 1.7);
    } else if (mode === 'open') {
      const flap = (offset, z) =>
        horizontal
          ? point(left + offset, top + (offset - 0.16) * 0.62, z)
          : point(left + (offset - 0.16) * 0.62, top + offset, z);
      const openColor = rattleAt ? '#d39c60' : '#a9b38a';
      polygon(
        ctx,
        [flap(0.16, sill), flap(0.58, sill), flap(0.58, head), flap(0.16, head)],
        '#7b8b746d',
        openColor,
      );
    } else if (mode === 'broken') {
      polygon(ctx, [at(0.17, sill), at(0.35, sill), at(0.19, sill + 11)], '#b8c4a1', '#d7d4b5');
      polygon(ctx, [at(0.82, head), at(0.65, head), at(0.83, head - 12)], '#98ae99', '#d7d4b5');
      const [px, py] = point(x, y);
      for (const [dx, dy] of [
        [-7, 4],
        [4, 7],
        [9, 2],
      ]) {
        polygon(
          ctx,
          [
            [px + dx, py + dy],
            [px + dx + 4, py + dy + 1],
            [px + dx + 2, py + dy - 2],
          ],
          '#c4caa4b0',
        );
      }
    }
    line(ctx, at(0.13, sill), at(0.87, sill), '#c5b38d', 2.4);
    line(ctx, at(0.16, head), at(0.84, head), '#b3af8c', 1.75);
    line(ctx, at(0.16, sill), at(0.16, head), '#afa388', 1.65);
    line(ctx, at(0.84, sill), at(0.84, head), '#afa388', 1.65);
    const drawCurtain = (from, to) => {
      polygon(
        ctx,
        [at(from, sill + 1.5), at(to, sill + 1.5), at(to, head - 1), at(from, head - 1)],
        '#755749',
        '#4d3d31',
      );
      for (const fold of [0.25, 0.55, 0.82]) {
        const offset = from + (to - from) * fold;
        line(ctx, at(offset, sill + 2), at(offset, head - 1.5), '#a17a62', 0.8);
      }
    };
    if (game.curtains.has(window)) {
      drawCurtain(0.165, 0.494);
      drawCurtain(0.506, 0.835);
    } else {
      drawCurtain(0.165, 0.242);
      drawCurtain(0.758, 0.835);
    }
    line(ctx, at(0.13, head), at(0.87, head), '#bd9d72', 1);
    paintBoards(ctx, at, barricadeHits(game, window), sill + 1);
    return;
  }

  box(ctx, left, top, w, h, 0, height, color);
  box(ctx, left - 0.025, top - 0.025, w + 0.05, h + 0.05, height - 1, 3, '#483e31');
  if (!back) return;
  const [ax, ay] = at(0, 0);
  const finish = ctx.createLinearGradient(ax, ay - height, ax, ay);
  finish.addColorStop(0, '#f2d7a11c');
  finish.addColorStop(0.78, '#27302808');
  finish.addColorStop(1, '#211f1a66');
  polygon(ctx, [at(0, 0), at(1, 0), at(1, height - 1), at(0, height - 1)], finish);
  if (kind === 'house') {
    for (let level = 26; level <= 47; level += 6)
      line(ctx, at(0, level), at(1, level), '#392b2375', 0.66);
  } else {
    for (let level = 8; level <= 19; level += 5) {
      line(ctx, at(0, level), at(1, level), '#25272056', 0.75);
      const seam = (level % 2) * 0.22;
      for (const edge of [0.11 + seam, 0.59 + seam])
        line(ctx, at(edge, level), at(edge, level + 5), '#25272056', 0.65);
    }
  }
  for (const level of [9, 16, 47]) {
    line(ctx, at(0, level), at(1, level), '#25272063', 0.85);
  }
  line(ctx, at(0.68, 10), at(0.68, 25), '#c8b8963f', 1.35);
}

// Тени рисуются на земле до сортировки стен, предметов и персонажей.
function castShadows(ctx, nodes, minute, darkness, treeCuts) {
  if (darkness > 0.96) return;
  const azimuth = (((minute % 1440) - 720) * Math.PI) / 880;
  const dx = Math.sin(azimuth) * 0.92,
    dy = 0.16 + Math.abs(dx) * 0.16;
  ctx.save();
  ctx.fillStyle = 'rgba(33,38,35,' + (1 - darkness) * 0.2 + ')';
  ctx.beginPath();
  for (const { x, y, type, item } of nodes) {
    let height, width;
    if (type === 'wall') {
      if (!item.back) continue;
      const ox = item.axis === 'x' ? 0.5 : 0,
        oy = 0.5 - ox;
      const a = point(x - ox, y - oy),
        b = point(x + ox, y + oy);
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.lineTo(b[0] + dx * 45, b[1] + dy * 45);
      ctx.lineTo(a[0] + dx * 45, a[1] + dy * 45);
      ctx.closePath();
      continue;
    }
    if (item.kind === 'tree') {
      if (treeCuts.get(item) === cutsToFell) continue;
      height = 76 * item.scale;
      width = 14 * item.scale;
    } else if (type === 'player' || type === 'companion' || type === 'zombie') {
      height = 39;
      width = 3.7;
    } else if (item.kind === 'lamp' || item.kind === 'roadSign') {
      height = 40;
      width = 2.1;
    } else continue;
    const [px, py] = point(x, y);
    const sx = dx * height,
      sy = dy * height,
      angle = Math.atan2(sy, sx);
    const rx = Math.hypot(sx, sy) / 2 + width;
    ctx.moveTo(px + sx / 2 + rx * Math.cos(angle), py + sy / 2 + rx * Math.sin(angle));
    ctx.ellipse(px + sx / 2, py + sy / 2, rx, width, angle, 0, 2 * Math.PI);
  }
  ctx.fill();
  ctx.restore();
}

// Небольшой атлас хранит варианты крон и насечек. Масштаб и прозрачность задаёт сама сцена.
const treeSprites = new Map();
function paintTree(ctx, prop, cuts = 0) {
  const variant = Math.floor(prop.shade * 12);
  const key = [prop.broadleaf, variant, cuts].join('/');
  let sprite = treeSprites.get(key);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = 208;
    sprite.height = 260;
    const ink = sprite.getContext('2d');
    ink.scale(2, 2);
    ink.translate(48, 118);
    drawTree(ink, prop.broadleaf, variant, cuts);
    treeSprites.set(key, sprite);
  }
  const [x, y] = point(prop.x, prop.y);
  ctx.drawImage(
    sprite,
    x - 48 * prop.scale,
    y - 118 * prop.scale,
    104 * prop.scale,
    130 * prop.scale,
  );
}

function drawTree(ctx, broadleaf, variant, cuts) {
  if (cuts === cutsToFell) {
    oval(ctx, 2, 1, 10, 5, '#1e251d8e');
    line(ctx, [0, 0], [0, -7], '#60513b', 8);
    oval(ctx, 0, -7, 4.5, 2.7, '#bd9568');
    oval(ctx, 0, -7, 2.4, 1.4, '#97724c');

    return;
  }
  oval(ctx, 16, -1, 36, 10, '#17231e73');
  line(ctx, [0, 2], [1, -30], '#594b36', 7);
  line(ctx, [-2, 0], [-1, -26], '#786b4b', 2);
  for (let cut = 0; cut < cuts; cut++) {
    line(ctx, [-3, -5 - cut * 3], [1.5, -5.7 - cut * 3], '#caa876', 1.3);
  }
  if (broadleaf) {
    const foliage =
      variant % 3 === 0
        ? ['#364434', '#4b583c', '#64734a', '#86905a']
        : ['#324538', '#435c46', '#5e7451', '#829062'];
    for (let b = 0; b < 13; b++) {
      const angle = b * 2.39996;
      const reach = Math.sqrt(1 - b / 14);
      const px = Math.cos(angle) * 22 * reach;
      const py = -53 + Math.sin(angle) * 16 * reach - b * 0.75;
      line(ctx, [0, -23], [px, py], b % 3 ? '#645940' : '#8a7856', 2.4);
      const outline = [];
      for (let k = 0; k < 22; k++) {
        const theta = (k * 2 * Math.PI) / 22;
        const radius = 10 + noise(variant, b, k) * 6;
        outline.push([px + Math.cos(theta) * radius, py + Math.sin(theta) * radius * 0.88]);
      }
      polygon(ctx, outline, foliage[b % 2]);
      for (let k = 0; k < 36; k++) {
        const theta = noise(variant, b, k + 40) * 2 * Math.PI;
        const r = Math.sqrt(noise(b, k, variant + 61)) * 13;
        const ox = Math.cos(theta) * r,
          oy = Math.sin(theta) * r * 0.83;
        const tone = ox + oy < -8 ? 3 : ox + oy < 4 ? 2 : 1;
        const x = px + ox,
          y = py + oy;
        polygon(
          ctx,
          [
            [x - 2.4, y + 0.5],
            [x - 1, y - 1.6],
            [x + 1.6, y - 2],
            [x + 2.4, y],
            [x, y + 1],
          ],
          foliage[tone],
        );
      }
    }
    return;
  }
  const hue = variant >= 6 ? ['#33412e', '#45553a', '#5a6546'] : ['#2b4036', '#3c5141', '#50634a'];
  for (let tier = 0; tier < 5; tier++) {
    const base = -13 - tier * 14;
    const w = 33 - tier * 4.7;
    polygon(
      ctx,
      [
        [0, base - 46],
        [-w * 0.43, base - 21],
        [-w, base - 2],
        [-w * 0.58, base + 1],
        [-w * 0.71, base + 6],
        [0, base + 7],
        [w * 0.71, base + 4],
        [w * 0.56, base],
        [w, base - 3],
        [w * 0.45, base - 21],
      ],
      hue[0],
    );
    polygon(
      ctx,
      [
        [0, base - 45],
        [-w * 0.44, base - 20],
        [-w, base - 2],
        [-w * 0.41, base - 3],
        [-w * 0.57, base + 4],
        [0, base + 4],
        [w * 0.12, base - 7],
      ],
      hue[1],
    );
    for (let twig = 0; twig < 38; twig++) {
      const depth = 0.12 + noise(variant, tier, twig) * 0.86;
      const span = w * depth;
      const side = noise(twig, variant, tier + 10) * 2 - 1;
      const tx = span * side,
        ty = base - 39 + depth * 35;
      line(
        ctx,
        [tx, ty],
        [tx + side * (2 + depth * 3), ty + 2 + depth * 4],
        side < 0 && twig % 3 ? hue[2] : hue[0],
        0.85,
      );
    }
    line(ctx, [-w * 0.12, base - 28], [-w * 0.48, base - 12], hue[2], 1.5);
    line(ctx, [-w * 0.22, base - 10], [-w * 0.72, base - 3], hue[2], 1);
  }
}

function lampGlow(ctx, x, y, radius, alpha) {
  const glow = ctx.createRadialGradient(x, y, 3, x, y, radius);
  glow.addColorStop(0, `rgba(248, 181, 86, ${alpha})`);
  glow.addColorStop(1, 'rgba(248, 181, 86, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

const cabins = {
  sedan: { bottom: [-0.55, 0.46], top: [-0.35, 0.13], height: 35 },
  wagon: { bottom: [-0.77, 0.44], top: [-0.67, 0.16], height: 36 },
  pickup: { bottom: [-0.27, 0.5], top: [-0.23, 0.19], height: 40 },
};

function carRing(width, rear, front, bevel, height) {
  return [
    [-width + bevel, rear, height],
    [width - bevel, rear, height],
    [width, rear + bevel, height],
    [width, front - bevel, height],
    [width - bevel, front, height],
    [-width + bevel, front, height],
    [-width, front - bevel, height],
    [-width, rear + bevel, height],
  ];
}

function loft(ctx, project, lower, upper, view, side, ends, lid) {
  const edge = '#272c25';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < lower.length; i++) {
    const next = (i + 1) % lower.length;
    const dx = lower[next][0] - lower[i][0];
    const dy = lower[next][1] - lower[i][1];
    if (dy * view.side - dx * view.ahead <= 0) continue;
    polygon(
      ctx,
      [lower[i], lower[next], upper[next], upper[i]].map((vertex) => project(...vertex)),
      Math.abs(dy) > Math.abs(dx) ? side : ends,
      edge,
    );
  }
  polygon(
    ctx,
    upper.map((vertex) => project(...vertex)),
    lid,
    edge,
  );
}

function paintCar(ctx, car, occupied, elapsed) {
  const heading = carHeading(car.angle);
  const view = { side: heading.y - heading.x, ahead: heading.x + heading.y };
  const direction = Math.sign(view.ahead) || 1;
  const side = Math.sign(view.side) || 1;
  const lift = Math.sin((car.bump / 0.24) * Math.PI) * 1.45;
  const p = (dx, dy, z = 0) => {
    const { x, y } = carPoint(car, dx, dy, heading);
    return point(x, y, z ? z + lift : 0);
  };
  const [px, py] = p(0, 0);
  const face = (points, color, outline) => {
    ctx.lineWidth = 0.72;
    polygon(
      ctx,
      points.map((item) => p(...item)),
      color,
      outline,
    );
  };
  const stroke = (from, to, color, width) => line(ctx, p(...from), p(...to), color, width);
  const near = ([x, y, z]) => [x * side, y, z];
  const panelLine = (from, to, color, width) => stroke(near(from), near(to), color, width);

  oval(ctx, px + 4, py + 5, 43, 12.5, '#141a147d');
  if (occupied) {
    ctx.beginPath();
    ctx.ellipse(px, py, 29, 14, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#efd098cb';
    ctx.lineWidth = 1.45;
    ctx.stroke();
  }

  const bump = carRing(0.455, -0.83, 0.85, 0.08, 5);
  const shoulder = carRing(0.475, -0.91, 0.92, 0.115, 16);
  const deck = carRing(0.44, -0.86, 0.87, 0.13, 19);
  for (const dx of [-0.43 * side, 0.43 * side]) {
    for (const dy of [-0.58, 0.58]) {
      oval(ctx, ...p(dx, dy, 5.5), 6.2, 7.7, '#212420');
      oval(ctx, ...p(dx + 0.018, dy, 6.4), 4.1, 5.0, '#363b32');
      oval(ctx, ...p(dx + 0.032, dy, 6.5), 2.6, 3.3, '#8c8b77');
      stroke([dx + 0.04, dy - 0.07, 6.4], [dx + 0.04, dy + 0.06, 6.4], '#c5b998', 0.9);
      oval(ctx, ...p(dx + 0.045, dy, 6.4), 0.9, 1.2, '#4a4e44');
    }
  }
  loft(
    ctx,
    p,
    bump,
    shoulder,
    view,
    shade(car.color, -24),
    shade(car.color, -17),
    shade(car.color, 4),
  );
  loft(
    ctx,
    p,
    shoulder,
    deck,
    view,
    shade(car.color, -9),
    shade(car.color, -5),
    shade(car.color, 19),
  );

  if (car.body === 'pickup') {
    face(
      [
        [-0.34, -0.78, 19.4],
        [0.34, -0.78, 19.4],
        [0.34, -0.31, 19.4],
        [-0.34, -0.31, 19.4],
      ],
      '#483e33',
      '#84725b',
    );
    for (const dx of [-0.22, -0.07, 0.08, 0.23]) {
      stroke([dx, -0.75, 19.6], [dx, -0.33, 19.6], '#786552', 1);
    }
    panelLine([0.38, -0.8, 20], [0.38, -0.29, 20], shade(car.color, 35), 1.5);
  }

  const shape = cabins[car.body];
  const [rear, front] = shape.bottom;
  const [roofRear, roofFront] = shape.top;
  const roof = shape.height;
  const glass = car.glassOpen || car.glassBroken ? '#2d3b32' : '#62767a';
  const sills = carRing(0.395, rear, front, 0.045, 19);
  const cap = carRing(0.346, roofRear, roofFront, 0.061, roof);
  loft(ctx, p, sills, cap, view, glass, '#4d6161', shade(car.color, 15));
  stroke(
    [-0.23, roofRear + 0.075, roof + 0.3],
    [-0.23, roofFront - 0.06, roof + 0.3],
    shade(car.color, 48),
    1.25,
  );
  panelLine([0.35, roofRear + 0.06, roof - 1], [0.35, roofFront - 0.055, roof - 1], '#9fa394', 1);
  panelLine([0.396, rear + 0.06, 20], [0.396, front - 0.065, 20], '#c0b39b', 1.15);
  const pillar = (roofRear + roofFront) / 2;
  if (car.glassOpen || car.glassBroken) {
    face(
      [
        [0.399, pillar - 0.13, 20.5],
        [0.366, pillar - 0.1, 26],
        [0.358, pillar + 0.05, 27],
        [0.399, pillar + 0.11, 20.5],
      ].map(near),
      '#8d785d',
    );
    if (car.glassBroken) {
      face(
        [
          [0.395, front - 0.07, 20.6],
          [0.395, front - 0.23, 20.6],
          [0.36, front - 0.14, 28.5],
        ].map(near),
        '#b5c4ac',
      );
      face(
        [
          [0.35, roofRear + 0.074, roof - 1.6],
          [0.35, roofRear + 0.2, roof - 1.6],
          [0.372, roofRear + 0.09, roof - 7.4],
        ].map(near),
        '#a6b6a1',
      );
    }
  } else {
    panelLine([0.391, front - 0.12, 21.9], [0.35, roofFront - 0.14, roof - 2], '#a8b6a88f', 1.2);
    panelLine([0.393, rear + 0.1, 21.1], [0.352, roofRear + 0.14, roof - 2.1], '#c1c8a6a3', 1.15);
  }
  panelLine([0.398, pillar, 20], [0.346, pillar - 0.04, roof - 0.1], '#343d35', 2);
  const nearEnd = direction > 0 ? front : rear;
  const nearRoof = direction > 0 ? roofFront : roofRear;
  stroke([-0.25, nearEnd, 20.4], [0.09, nearRoof, roof - 2.6], '#a2aba28c', 1.1);

  const trim = '#b4a98f';
  panelLine([0.476, -0.73, 13.3], [0.476, 0.72, 13.3], '#292b24ad', 1.2);
  for (const seam of [rear + 0.07, pillar, front - 0.06]) {
    panelLine([0.462, seam, 19.2], [0.465, seam - 0.025, 8.6], '#483f33c0', 0.9);
  }
  panelLine([0.476, pillar - 0.19, 16.5], [0.476, pillar - 0.08, 16.5], trim, 1.55);
  if (car.body === 'wagon')
    panelLine([0.476, rear + 0.17, 16.5], [0.476, rear + 0.28, 16.5], trim, 1.25);
  panelLine([0.435, front - 0.03, 21.9], [0.53, front - 0.04, 23.9], '#3a3c31', 2.2);
  panelLine([0.524, front - 0.11, 24.2], [0.535, front + 0.015, 24.2], '#8e9b8f', 1.65);
  stroke([-0.29, front + 0.05, 19.45], [-0.32, 0.77, 19.45], shade(car.color, 37), 0.9);
  stroke([0.24, front + 0.05, 19.45], [0.29, 0.77, 19.45], shade(car.color, -24), 0.85);
  panelLine([0.465, 0.53, 9.3], [0.465, 0.66, 8.9], '#58473578', 1.75);

  const end = direction > 0 ? 0.887 : -0.877;
  stroke([-0.31, end, 7.2], [0.31, end, 7.2], '#918f7c', 2.25);
  stroke([-0.146, end, 13.2], [0.146, end, 13.2], '#292f2b', 2.4);
  stroke([-0.135, end, 13.6], [0.135, end, 13.6], '#a09b89', 0.75);
  if (direction > 0) {
    const light = car.running ? '#ffe0a2' : '#bcb89a';
    for (const [left, right] of [
      [-0.34, -0.21],
      [0.21, 0.34],
    ]) {
      if (car.running) lampGlow(ctx, ...p((left + right) / 2, end, 12.8), 17, 0.35);
      stroke([left, end, 13.2], [right, end, 13.2], light, 3);
    }
  } else {
    const light = car.running ? '#df7663' : '#965447';
    stroke([-0.34, end, 13.3], [-0.22, end, 13.3], light, 3.3);
    stroke([0.22, end, 13.3], [0.34, end, 13.3], light, 3.3);
  }
  stroke([-0.07, end, 9.6], [0.07, end, 9.6], '#c6b89b', 1.9);

  if (car.doorOpen && side > 0) {
    face(
      [
        [0.43, 0.2, 8.5],
        [0.74, -0.24, 8.5],
        [0.74, -0.24, 19],
        [0.43, 0.2, 19],
      ],
      car.color,
      '#b5a684',
    );
    stroke([0.72, -0.21, 18], [0.72, -0.21, 27], '#797b6c', 1.15);
    stroke([0.72, -0.21, 27], [0.42, 0.19, 29], '#797b6c', 1.15);
  }
  if (car.durability <= 60) {
    panelLine([0.477, 0.26, 12], [0.475, 0.49, 15.6], '#251f1b', 1.6);
    panelLine([0.472, 0.24, 10.2], [0.472, 0.42, 12.1], '#bdac89', 1);
  }
  if (!car.durability) {
    for (let index = 0; index < 3; index++) {
      const rise = (elapsed * 0.85 + index / 3) % 1;
      const [x, y] = p(0, 0.63, 25 + 24 * rise);
      oval(
        ctx,
        x + 9 * rise,
        y,
        5 + 7 * rise,
        4 + 5 * rise,
        `rgba(59, 58, 46, ${0.7 * (1 - rise)})`,
      );
    }
  }
}

function paintProp(ctx, prop, game) {
  const { x, y, kind } = prop;
  if (kind === 'car') {
    paintCar(ctx, prop, game.vehicle === prop, game.elapsed);
    return;
  }
  const p = (dx, dy, z) => point(x + dx, y + dy, z);
  const [px, py] = p(0, 0);
  if (game.movingFurniture && originalFurniture(prop) === game.movingFurniture)
    oval(ctx, px, py + 2, 32, 9, '#d6bb7075');
  const block = (w, h, bottom, height, color, dx = 0, dy = 0) =>
    box(ctx, x - w / 2 + dx, y - h / 2 + dy, w, h, bottom, height, color);
  oval(ctx, px + 5, py + 4, kind === 'pickup' ? 10 : 23, kind === 'pickup' ? 3 : 7, '#1b211b67');
  switch (kind) {
    case 'serviceSign':
      line(ctx, p(-0.56, 0, 0), p(-0.56, 0, 36), '#44483a', 2.6);
      line(ctx, p(0.56, 0, 0), p(0.56, 0, 36), '#44483a', 2.6);
      box(ctx, x - 0.69, y, 1.38, 0.09, 25, 14, prop.color);
      ctx.save();
      ctx.translate(...p(0, 0.1, 31));
      ctx.transform(1, 0.5, 0, 1, 0, 0);
      ctx.fillStyle = '#fbebcf';
      ctx.textAlign = 'center';
      ctx.font = 'bold 8px sans-serif';
      ctx.fillText(
        {
          supermarket: 'МАРКЕТ',
          hardware: 'ИНСТРУМЕНТ',
          gunshop: 'ОРУЖИЕ',
          police: 'ПОЛИЦИЯ',
          fire: 'ПОЖАРНАЯ',
        }[prop.specialty],
        0,
        1,
        39,
      );
      ctx.restore();
      break;
    case 'campfire': {
      if (prop.stove) {
        block(0.7, 0.56, 0, 15, '#565951');
        line(ctx, p(0.14, -0.1, 13), p(0.14, -0.1, 35), '#66695e', 5);
      }
      oval(ctx, px, py + 1, 13, 5, '#302b26');
      for (let index = 0; index < 7; index++) {
        const angle = index * ((Math.PI * 2) / 7);
        const stone = p(Math.cos(angle) * 0.29, Math.sin(angle) * 0.29, 1.1);
        oval(ctx, ...stone, 3, 2, index % 2 ? '#8c897b' : '#68675b');
      }
      line(ctx, p(-0.2, 0.05, 2), p(0.16, -0.04, 3), '#79634b', 3);
      line(ctx, p(0.05, 0.2, 2), p(-0.03, -0.16, 4), '#624736', 3);
      if (!fireLit(prop, game.elapsed)) break;
      const flicker = Math.sin(game.elapsed * 12) * 2;
      polygon(
        ctx,
        [
          p(0.11, 0.08, 3),
          p(-0.17, 0, 5),
          p(-0.14, 0, 11),
          p(-0.04, 0, 8),
          p(0.06, 0, 17 + flicker),
          p(0.17, 0, 10),
        ],
        '#da783e',
      );
      polygon(
        ctx,
        [p(0.03, 0.05, 4), p(-0.07, 0, 8), p(0.08, 0, 13 + flicker), p(0.13, 0, 6)],
        '#f6c473',
      );
      break;
    }
    case 'rabbit':
      oval(ctx, px - 1, py - 3, 6, 3.7, '#ab9b7c');
      oval(ctx, px + 4, py - 5, 3.3, 3, '#bfad8e');
      oval(ctx, px - 6, py - 4, 2.2, 2, '#d1c6ae');
      line(ctx, [px + 3, py - 7], [px + 1, py - 13], '#a8987d', 2);
      line(ctx, [px + 4, py - 7], [px + 5, py - 12], '#c5b399', 1.5);
      oval(ctx, px + 5, py - 5.6, 0.7, 0.7, '#2b2821');
      break;
    case 'pickup': {
      const colors = {
        flashlight: '#8e9470',
        gloves: '#8c744d',
        alarm: '#a28367',
        bar: '#b09250',
        medkit: '#8b574c',
        water: '#7b9c94',
        bottle: '#b8c7be',
        untreatedWater: '#7d9779',
        food: '#a08a5a',
        med: '#b3a087',
        antiseptic: '#80a68c',
        boards: '#a6835a',
      };
      const color = colors[prop.key] || items[prop.key]?.color || '#88a288';
      if (prop.key === 'alarm') {
        oval(ctx, ...p(0, 0, 3), 7, 4.6, '#393d30');
        oval(ctx, ...p(0, 0, 5), 5.2, 3.6, color);
        line(ctx, p(0, 0, 5), p(0.03, -0.08, 5), '#ebd2a7', 1);
      } else if (['water', 'bottle', 'untreatedWater'].includes(prop.key)) {
        block(0.16, 0.16, 0, 6, color);
        block(0.08, 0.08, 6, 2, color);
        block(0.1, 0.1, 8, 1.5, '#d4d9ce');
      } else if (['pot', 'snowPot', 'meltPot', 'boiledPot'].includes(prop.key)) {
        oval(ctx, ...p(0, 0, 3), 7, 4.2, '#596362');
        oval(ctx, ...p(0, 0, 6), 7, 3.7, '#b6c3b8');
        const contents = {
          pot: '#484f4f',
          snowPot: '#e0e6de',
          meltPot: '#728e94',
          boiledPot: '#89aba6',
        };
        oval(ctx, ...p(0, 0, 6), 5.6, 2.6, contents[prop.key]);
        line(ctx, p(-0.16, 0, 7), p(0, 0, 11), '#a3aaa1', 1);
        line(ctx, p(0, 0, 11), p(0.16, 0, 7), '#a3aaa1', 1);
      } else if (prop.key === 'radio') {
        block(0.33, 0.17, 0, 7, '#596766');
        line(ctx, p(-0.09, 0, 7), p(-0.13, 0, 15), '#bdc6bb', 1);
        line(ctx, p(-0.06, 0.09, 4), p(0.1, 0.09, 4), '#c6be96', 1.5);
      } else if (prop.key === 'bedroll') {
        line(ctx, p(-0.2, 0, 4), p(0.18, 0, 4), '#788463', 7);
        oval(ctx, ...p(0.18, 0, 4), 3.6, 3.5, '#566246');
        for (const dx of [-0.11, 0.1]) line(ctx, p(dx, -0.045, 7), p(dx, 0.08, 1), '#554d3e', 2);
      } else if (prop.key === 'rags') {
        block(0.33, 0.24, 0, 2, '#b6a685');
        block(0.27, 0.22, 2, 1, '#c7baa1', 0.04, 0.03);
      } else if (prop.key === 'boards') {
        block(0.18, 0.54, 0, 3, color, -0.1);
        block(0.18, 0.5, 0, 3, '#866640', 0.1);
      } else if (items[prop.key]?.melee) {
        paintWeapon(ctx, prop.key, p(-0.14, 0.14, 2), p(0.23, -0.09, 4));
      } else if (prop.key === 'log') {
        line(ctx, p(-0.17, 0.1, 3), p(0.26, -0.16, 4), '#755336', 6.5);
        oval(ctx, ...p(-0.17, 0.1, 3), 3.3, 2.5, '#c3a276');
      } else if (items[prop.key]?.slot) {
        block(0.43, 0.36, 0, items[prop.key].slot === 'pack' ? 8 : 3, color);
      } else if (prop.key === 'gloves') {
        block(0.13, 0.34, 0, 3, color, -0.09, -0.04);
        block(0.13, 0.31, 0, 3, color, 0.1, 0.06);
      } else {
        block(prop.key === 'flashlight' ? 0.16 : 0.34, 0.36, 0, 4, color);
        line(ctx, p(-0.07, 0.12, 4.8), p(0.07, 0.12, 4.8), '#dbc6a1', 1.35);
        if (prop.key === 'medkit') line(ctx, p(0, 0.05, 4.8), p(0, 0.22, 4.8), '#e3d3ad', 1.35);
      }
      break;
    }
    case 'rubble':
      for (let chip = 0; chip < 7; chip++) {
        const dx = (noise(x, y, 30 + chip) - 0.5) * 0.9;
        const dy = (noise(y, x, 42 + chip) - 0.5) * 0.7;
        block(
          0.08 + chip * 0.013,
          0.1,
          0,
          1 + (chip % 3),
          ['#776d56', '#9e8f70', '#b6a484'][chip % 3],
          dx,
          dy,
        );
      }
      break;
    case 'bollard':
      block(0.12, 0.12, 0, 15, '#a89359');
      block(0.13, 0.13, 8, 4, '#c6b589');
      break;
    case 'roadSign':
      line(ctx, p(0, 0, 0), p(0, 0, 34), '#7e7d69', 2.2);
      block(0.45, 0.07, 23, 13, '#7e8867');
      line(ctx, p(-0.15, 0.04, 28), p(0.11, 0.04, 30), '#ddd7af', 1.5);
      break;
    case 'toolbox':
      block(0.31, 0.24, 0, 9, '#97634a');
      line(ctx, p(-0.06, 0.01, 10), p(0.08, 0.01, 10), '#564938', 2.1);
      break;
    case 'pump':
      block(0.53, 0.49, 0, 6, '#716d5c');
      block(0.39, 0.34, 6, 28, '#85644b');
      block(0.4, 0.34, 28, 8, '#b4a275');
      line(ctx, p(-0.13, 0.18, 28), p(0.13, 0.18, 28), '#303d34', 4.4);
      line(ctx, p(0.22, 0.02, 25), p(0.34, 0.07, 11), '#343832', 2);
      line(ctx, p(0.34, 0.07, 11), p(0.23, -0.05, 17), '#343832', 2);
      break;
    case 'logs':
      for (const [dy, z] of [
        [-0.22, 4],
        [0, 4],
        [0.23, 4],
        [-0.1, 12],
        [0.12, 12],
      ]) {
        block(1.05, 0.21, z - 3, 7, '#7a573d', 0, dy);
        const cut = p(0.54, dy, z);
        oval(ctx, ...cut, 4.5, 3.8, '#b59265');
        oval(ctx, ...cut, 2.3, 2, '#8e674b');
      }
      break;
    case 'railing':
      block(0.1, 0.1, 0, 17, '#686a58', 0, -0.46);
      block(0.07, 0.99, 14, 3, '#8a8b74');
      break;
    case 'lamp':
      line(ctx, p(0, 0, 1), p(0, 0, 69), '#302d25', 4);
      line(ctx, p(0, 0, 10), p(0, 0, 68), '#a49a75', 1);
      line(ctx, p(0, 0, 68), p(0.42, 0, 68), '#292c26', 3);
      if (gridAt(gridSchedule(prop, game.weatherSeed, game.gridSince), gameMinute(game)).down) {
        oval(ctx, ...p(0.42, 0, 65), 5, 2, '#77796c');
        break;
      }
      lampGlow(ctx, ...p(0.42, 0, 65), 52, 0.32);
      oval(ctx, ...p(0.42, 0, 65), 5, 2, '#ead090');
      break;
    case 'shelf':
      block(0.62, 0.75, 0, 38, '#56554a');
      for (const z of [11, 23, 35]) {
        line(ctx, p(-0.3, 0.38, z), p(0.3, 0.38, z), '#aa9471', 2);
        line(ctx, p(-0.27, 0.39, z + 4), p(0.16, 0.39, z + 4), z === 23 ? '#95734f' : '#788070', 4);
      }
      break;
    case 'bedroll': {
      block(0.57, 1.12, 0, 3, '#354239');
      block(0.51, 1.02, 3, 3, '#687251');
      block(0.46, 0.23, 5, 3, '#a5a78b', 0, -0.34);
      const sleeper =
        game.sleep?.bed === prop || game.companions?.some((peer) => peer.sleep?.bed === prop);
      if (sleeper) oval(ctx, ...p(0, -0.33, 9), 4.6, 3.4, '#c4a687');
      for (const dy of [-0.13, 0.08, 0.29])
        line(ctx, p(-0.21, dy, 6.3), p(0.21, dy, 6.3), '#959974', 1.25);
      break;
    }
    case 'bed':
      block(0.65, 1.14, 0, 9, '#625745');
      block(0.58, 1.05, 9, 7, '#9e9e85');
      block(0.49, 0.24, 16, 3, '#b9b29b', 0, -0.35);
      block(0.54, 0.68, 16, 2, '#777f6d', 0, 0.18);
      const sleeper =
        game.sleep?.bed === prop ? game : game.companions?.find((peer) => peer.sleep?.bed === prop);
      if (sleeper) {
        const head = p(0, -0.31, 23);
        line(ctx, p(0, -0.18, 22), p(0, 0.36, 23), '#454d40', 11);
        line(ctx, p(0, -0.18, 23), p(0, 0.03, 23), items[sleeper.equipment.coat].color, 8);
        oval(ctx, ...head, 5.2, 4.7, '#343a2f');
        oval(ctx, head[0] + 1.3, head[1] + 0.8, 3.4, 2.9, '#c6a382');
        line(ctx, p(-0.16, 0.03, 24), p(0.16, 0.03, 24), '#a7ae8b', 2);
      }
      break;
    case 'chair':
      for (const dx of [-0.14, 0.14]) {
        for (const dy of [-0.15, 0.15]) block(0.07, 0.07, 0, 12, '#6f5640', dx, dy);
      }
      block(0.37, 0.38, 11, 3, '#a07a55');
      block(0.37, 0.08, 13, 14, '#8c684a', 0, -0.15);
      break;
    case 'barrels':
      for (const [dx, dy] of [
        [-0.21, 0],
        [0.18, 0.18],
      ]) {
        block(0.34, 0.34, 0, 17, '#69564b', dx, dy);
        line(ctx, p(dx - 0.17, dy + 0.17, 9), p(dx + 0.17, dy + 0.17, 9), '#81775d', 2);
        oval(ctx, ...p(dx, dy, 18), 8, 4, '#89775f');
      }
      break;
    case 'cache':
    case 'crate':
    case 'cabinet':
      if (prop.fridge) {
        block(0.72, 0.62, 0, 37, '#93aaa4');
        block(0.62, 0.06, 4, 29, '#577775', 0, 0.32);
        line(ctx, p(-0.22, 0.36, 10), p(-0.22, 0.36, 21), '#d6e3db', 2);
        oval(
          ctx,
          ...p(0.19, 0.36, 32),
          2,
          1.3,
          fridgeStatus(game, prop) === 'охлаждает' ? '#a2edc1' : '#505652',
        );
        break;
      }
      if (prop.specialty) {
        const stockColors = {
          supermarket: ['#b16343', '#9b9b60', '#b9975a'],
          hardware: ['#b48b47', '#647373', '#80684d'],
          gunshop: ['#626e63', '#83664a', '#af995f'],
          police: ['#445763', '#68716c', '#aa9978'],
          fire: ['#b86c41', '#ceaa62', '#646c62'],
        };
        const colors = stockColors[prop.specialty];
        block(1.16, 0.14, 0, 35, '#50564c', 0, -0.2);
        for (const level of [3, 15, 28]) {
          block(1.18, 0.48, level, 2, '#858371');
          if (!game.opened.has(prop))
            for (let slot = 0; slot < 5; slot++) {
              const dx = (slot - 2) * 0.2;
              block(
                0.14,
                0.21,
                level + 2,
                3 + ((slot + level) % 4),
                colors[(level + slot) % 3],
                dx,
                0.03,
              );
            }
        }
        for (const dx of [-0.55, 0.55]) block(0.055, 0.06, 0, 35, '#747969', dx, 0.2);
        break;
      }
      block(
        0.64,
        0.59,
        0,
        kind === 'cabinet' ? 31 : 16,
        kind === 'cabinet' ? '#7b836e' : '#956d43',
      );
      line(ctx, p(-0.25, 0.3, 11), p(0.27, 0.3, 11), '#ba966a', 1.5);
      line(ctx, p(-0.18, 0.3, 5), p(-0.18, 0.3, 15), '#524632', 1.5);
      if (kind === 'cabinet') {
        line(ctx, p(-0.1, 0.3, 22), p(0.11, 0.3, 22), '#d9c5a1', 2);
        line(ctx, p(0, 0.3, 18), p(0, 0.3, 26), '#d9c5a1', 2);
      }
      break;
    case 'bench':
    case 'table':
      for (const [dx, dy] of [
        [-0.38, -0.22],
        [-0.38, 0.22],
        [0.38, -0.22],
        [0.38, 0.22],
      ]) {
        block(0.09, 0.09, 0, 19, '#51493a', dx, dy);
      }
      block(0.88, 0.58, 17, 4, kind === 'bench' ? '#9b7552' : '#75583e');
      if (kind === 'bench' && !game.opened.has(prop)) {
        block(0.3, 0.18, 21, 4, '#bd8d42', 0.12, 0);
      }
      break;
    case 'radio':
      block(0.58, 0.62, 0, 29, '#696b52');
      block(0.51, 0.45, 29, 6, '#444e41');
      line(ctx, p(-0.13, 0.2, 34), p(0.12, 0.2, 34), '#d0a65d', 3.5);
      break;
    case 'tower':
      block(1.2, 1.2, 0, 7, '#7b7866');
      for (const [dx, dy] of [
        [-0.52, -0.52],
        [0.52, -0.52],
        [-0.52, 0.52],
        [0.52, 0.52],
      ]) {
        line(ctx, p(dx, dy, 7), p(dx / 4, dy / 4, 139), '#9d8e70', 3);
      }
      for (let z = 15; z < 130; z += 21) {
        const d = 0.52 - z * 0.0028;
        line(ctx, p(-d, d, z), p(d, d, z), '#7e715d', 2);
        line(ctx, p(d, d, z), p(d, -d, z), '#777362', 2);
        line(ctx, p(-d, d, z), p(d - 0.06, d - 0.06, z + 21), '#817359', 1.3);
        line(ctx, p(d, -d, z), p(d - 0.06, d - 0.06, z + 21), '#817359', 1.3);
      }
      line(ctx, p(0, 0, 138), p(0, 0, 161), '#4d4e40', 3);
      line(ctx, p(-0.54, 0, 150), p(0.54, 0, 150), '#a99a77', 2);
      lampGlow(ctx, ...p(0, 0, 161), 25, 0.22);
      oval(ctx, ...p(0, 0, 161), 3.5, 3, '#e9a15e');
      break;
  }
}

const actorStyles = [
  {
    coat: '#858b64',
    shade: '#575e46',
    trim: '#a4a97e',
    pants: '#484b3b',
    skin: '#a8a589',
    hair: '#514b39',
    stripe: true,
  },
  {
    coat: '#78918a',
    shade: '#485d57',
    trim: '#a0b4a9',
    pants: '#566760',
    skin: '#b1a995',
    hair: '#6b5c45',
  },
  {
    coat: '#895f55',
    shade: '#553c37',
    trim: '#a9816f',
    pants: '#4c4d47',
    skin: '#afa58c',
    hair: '#3c3c32',
  },
  {
    coat: '#9a815b',
    shade: '#66563d',
    trim: '#b9ac74',
    pants: '#51574e',
    skin: '#aea087',
    hair: '#766d51',
    stripe: true,
  },
  {
    coat: '#647687',
    shade: '#434f5c',
    trim: '#8b9ca3',
    pants: '#414a47',
    skin: '#a6a895',
    hair: '#655a47',
  },
  {
    coat: '#96917b',
    shade: '#5f5e4d',
    trim: '#b8afa0',
    pants: '#565141',
    skin: '#a7ab8a',
    hair: '#595743',
  },
];

const survivorStyle = {
  coat: '#c18a50',
  shade: '#7d5837',
  trim: '#e1b077',
  pants: '#495b54',
  skin: '#d5ad82',
  hair: '#5d4733',
};
const horizontalFacing = [1, 1, 0, -1, -1, -1, 0, 1];
const actorOutline = '#272b23';

function spriteShape(ctx, vertices, color, outline = actorOutline) {
  ctx.lineWidth = 1;
  polygon(ctx, vertices, color, outline);
}

function paintWeapon(ctx, key, grip, tip) {
  if (items[key]?.ranged?.noise) {
    const length = key === 'pistol' ? 0.58 : 1.15;
    const end = [grip[0] + (tip[0] - grip[0]) * length, grip[1] + (tip[1] - grip[1]) * length];
    line(ctx, grip, end, key === 'shotgun' ? '#88745b' : '#6d7772', key === 'pistol' ? 3 : 3.8);
    line(ctx, grip, [grip[0] - 1, grip[1] + 3], '#433c33', 2.6);
    return;
  }
  if (key === 'huntingBow') {
    const middle = [(grip[0] + tip[0]) / 2 - 3, (grip[1] + tip[1]) / 2 - 2];
    const end = [grip[0] * 2 - tip[0], grip[1] * 2 - tip[1]];
    line(ctx, end, tip, '#cfc4a8', 0.65);
    line(ctx, end, middle, '#9e805b', 2);
    line(ctx, middle, tip, '#be9b67', 2);
    return;
  }
  if (key === 'machete') {
    line(ctx, grip, tip, '#47473c', 3.6);
    line(ctx, [(grip[0] + tip[0]) / 2, (grip[1] + tip[1]) / 2], tip, '#b9bbae', 2.4);
    return;
  }
  const metal = key === 'crowbar';
  line(ctx, grip, tip, '#392e26', 4.1);
  line(ctx, grip, tip, metal ? '#a77a69' : '#b28e63', 2.6);
  const head = [grip[0] + (tip[0] - grip[0]) * 0.58, grip[1] + (tip[1] - grip[1]) * 0.58];
  if (key === 'axe') {
    line(ctx, [tip[0] - 4, tip[1] - 2], [tip[0] + 5, tip[1] + 3], '#a09e8e', 4.4);
  } else if (key === 'hammer') {
    line(ctx, [tip[0] - 3, tip[1] - 1], [tip[0] + 3, tip[1] + 1], '#a5aba1', 3.8);
  } else if (key === 'saw') {
    line(ctx, head, tip, '#a5ada3', 4.2);
  } else if (metal) {
    line(ctx, tip, [tip[0] + 4.5, tip[1] + 1.5], '#af9180', 2.5);
  } else {
    line(ctx, head, tip, '#c39c6a', 4.2);
    if (key === 'spikedBat') {
      line(ctx, [head[0] - 2, head[1] - 3], [head[0] + 2, head[1] + 3], '#c8c5ad', 1.2);
      line(ctx, [tip[0] - 2, tip[1] - 3], [tip[0] + 2, tip[1] + 3], '#c8c5ad', 1.2);
    }
  }
}

function paintActor(ctx, actor, elapsed, equipment, crouching = false) {
  const [x, feet] = point(actor.x, actor.y);
  const player = Boolean(equipment) && !actor.turned;
  const gloves = equipment?.gloves;
  const style = equipment
    ? {
        ...survivorStyle,
        coat: items[equipment.coat].color,
        skin: actor.turned ? '#8c9982' : survivorStyle.skin,
      }
    : actorStyles[actor.index % actorStyles.length];
  if (!player && !actor.turned && !actor.health) {
    oval(ctx, x + 3, feet + 2, 18, 5.5, '#191f1680');
    line(ctx, [x - 12, feet + 2], [x - 2, feet - 0.5], style.pants, 5.2);
    line(ctx, [x - 11, feet + 5], [x - 2, feet + 1], style.pants, 3.8);
    spriteShape(
      ctx,
      [
        [x - 4, feet - 3],
        [x + 8, feet - 7],
        [x + 11, feet - 1],
        [x - 2, feet + 3],
      ],
      style.coat,
    );
    oval(ctx, x + 12, feet - 5, 4, 3.6, style.skin);
    return;
  }

  const heading = actor.heading;
  const side = horizontalFacing[heading];
  const rear = heading >= 5;
  const square = side === 0;
  const profile = heading === 0 || heading === 4;
  const shoulders = square ? 9.5 : profile ? 6.7 : 8.3;
  const gait = player && !actor.climb ? woundEffects(actor) : null;
  const leftLeg = gait?.leftLeg ?? 0;
  const rightLeg = gait?.rightLeg ?? 0;
  const frequency = player
    ? (crouching ? 9 : 14) * (gait?.walkPace ?? 1)
    : 9 + ((actor.index ?? 0) % 4);
  const stride = actor.moving ? Math.sin(elapsed * frequency + (actor.index ?? 0)) : 0;
  const limp = Math.max(0, stride) * leftLeg + Math.max(0, -stride) * rightLeg;
  const bob = Math.abs(stride) * (player ? 1.7 : 2.5) + limp * 3.8;
  const hunch = player ? (crouching ? 9 : 0) : 2 + ((actor.index ?? 0) % 3);
  const hipDrop = crouching ? 5 : 0;
  const kneeBend = crouching ? 3.3 : 0;
  const lift = actor.climb ? Math.sin(actor.climb.progress * Math.PI) * 17 : 0;

  oval(ctx, x + 4, feet + 2, 16.5, 6.2, '#131b18ad');
  if (player) {
    ctx.beginPath();
    ctx.ellipse(x, feet, 17, 8, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#eed08fbc';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(x, feet - lift);
  ctx.scale(side || 1, 1);

  for (const sign of [-1, 1]) {
    const hip = sign * (square ? 4.6 : 3.8);
    const leg = sign === (rear ? -1 : 1) ? leftLeg : rightLeg;
    const step = stride * sign * (1 - leg * 0.64);
    const extension = (square ? 1.5 : crouching ? 3.8 : 5.6) * step;
    const foot = [
      hip + extension,
      -2 + (square ? step * 3 : 0) + Math.max(0, stride * sign) * leg * 2,
    ];
    const knee = [
      hip + extension * 0.72 + (square ? sign : 1) * kneeBend,
      -9 - bob / 2 - Math.max(0, step) * 3 + hipDrop * 0.25,
    ];
    line(ctx, [hip, -17 - bob + hipDrop], knee, actorOutline, 6.2);
    line(ctx, knee, foot, actorOutline, 5.8);
    line(ctx, [hip - 0.5, -17 - bob + hipDrop], knee, style.pants, 4.5);
    line(ctx, knee, foot, style.pants, 4);
    line(ctx, [foot[0] - 2.3, foot[1]], [foot[0] + 3.3, foot[1]], '#252a24', 3.3);
    if (player) line(ctx, [foot[0] - 2, foot[1] + 1], [foot[0] + 2.4, foot[1] + 1], '#8e8262', 0.9);
  }

  const lean = square ? 0 : hunch * 0.8 + (actor.moving && player ? 1 : 0);
  const bodyY = -32 - bob + hunch;
  const waistY = -16 - bob + hipDrop;
  const armReach = actor.climb ? 7 : !player && actor.alerted ? 5.5 : player && actor.swing ? 8 : 0;
  const leftArm = [-shoulders - 0.8 + lean, bodyY + 4.5];
  const rightArm = [shoulders * 0.8 + lean, bodyY + 4.4];
  const nearElbow = [rightArm[0] + (square ? 1.6 : 3.5) + armReach * 0.35, bodyY + 11 - armReach];
  const nearHand = [
    nearElbow[0] + (square ? 0.7 : 4) + armReach * 0.35,
    nearElbow[1] + 5 - armReach * 0.55,
  ];
  const farHand = [
    leftArm[0] - (square ? 2 : 0.5) + stride * 3 + armReach * 0.35,
    bodyY + 14 - armReach,
  ];

  line(ctx, leftArm, farHand, actorOutline, 6.4);
  line(ctx, leftArm, farHand, style.shade, 4.7);
  oval(ctx, ...farHand, 2.1, 2.6, player && gloves ? '#505048' : style.skin);
  spriteShape(
    ctx,
    [
      [-shoulders + lean, bodyY + 3],
      [lean - 2.5, bodyY - 1],
      [shoulders + lean, bodyY + 3],
      [shoulders - 0.7, waistY - 2],
      [2, waistY + 1],
      [-shoulders + 1, waistY - 1],
    ],
    style.coat,
  );
  spriteShape(
    ctx,
    [
      [-shoulders + lean, bodyY + 4],
      [lean - 3, bodyY + 3],
      [-1.7, waistY],
      [-shoulders + 1, waistY - 1],
    ],
    style.shade,
    null,
  );
  line(ctx, [lean - 3, bodyY + 2], [lean + 3.5, bodyY + 3], style.trim, 1.25);

  if (player) {
    const bagX = rear && square ? 0 : -5.1;
    const bagWidth =
      items[equipment.pack].capacity > 14 ? 5.8 : items[equipment.pack].capacity < 14 ? 3.5 : 4.5;
    spriteShape(
      ctx,
      [
        [bagX - bagWidth, bodyY + 2.5],
        [bagX + 3.9, bodyY + 2],
        [bagX + bagWidth, waistY - 1.1],
        [bagX - 3.8, waistY + 1.2],
      ],
      items[equipment.pack].color,
    );
    line(ctx, [bagX - 3, bodyY + 6], [bagX + 3.3, bodyY + 5], '#7e9071', 1.25);
    line(ctx, [bagX - 1, waistY - 3.2], [bagX + 3.2, waistY - 3.8], '#a69c77', 1.05);
    if (!rear) {
      line(ctx, [lean + 1.4, bodyY + 3], [lean + 1.4, waistY - 1.1], '#4e3d2c', 1.05);
      line(ctx, [lean + 3.2, bodyY + 8], [lean + 6.1, bodyY + 8], '#e3b17d', 1.65);
    }
    const radioX = rear ? bagX + 3.8 : lean + 4.4;
    line(ctx, [radioX, bodyY + 1.5], [radioX + 0.5, bodyY - 3.5], '#333b33', 1.05);
    line(ctx, [radioX, bodyY + 1.5], [radioX + 0.9, bodyY + 8], '#333b33', 2.5);
    oval(ctx, radioX + 0.7, bodyY + 4, 0.55, 0.65, '#e3c27b');
  } else {
    const hem = -shoulders * 0.5;
    line(ctx, [hem, waistY - 4], [hem + 5.6, waistY - 5.2], style.shade, 2);
    line(
      ctx,
      [lean + 2, bodyY + 8],
      [lean + 5.5, bodyY + (style.stripe ? 8 : 10)],
      style.trim,
      1.35,
    );
    if (style.stripe) line(ctx, [lean - 5, bodyY + 11.5], [lean + 5, bodyY + 10.4], style.trim, 1);
  }

  const headX = square ? 0 : lean + (profile ? 3.8 : 1.7);
  const headY = bodyY - 5.8;
  spriteShape(
    ctx,
    [
      [headX - 4.8, headY - 5.8],
      [headX + 2.9, headY - 6.6],
      [headX + 5.5, headY - 3],
      [headX + (profile ? 6.8 : 5.4), headY + 0.8],
      [headX + 3.4, headY + 5],
      [headX - 2.6, headY + 4.4],
      [headX - 5.4, headY + 0.6],
    ],
    rear ? style.hair : style.skin,
  );
  if (player) {
    spriteShape(
      ctx,
      [
        [headX - 5.6, headY - 4],
        [headX - 2.9, headY - 8.4],
        [headX + 3.4, headY - 8.8],
        [headX + 5.7, headY - 5.1],
        [headX + 5.8, headY - 2.9],
        [headX - 4.7, headY - 2.6],
      ],
      '#575d48',
    );
    line(ctx, [headX - 3.9, headY - 6.1], [headX + 2.9, headY - 7.2], '#89906e', 1.05);
    if (!rear)
      line(
        ctx,
        [headX - 1.4, headY - 2.9],
        [headX + (square ? 5.7 : 7.2), headY - 3],
        '#343b30',
        1.7,
      );
  } else {
    spriteShape(
      ctx,
      [
        [headX - 4.8, headY - 2.4],
        [headX - 4.2, headY - 6.1],
        [headX + 2.8, headY - 6.8],
        [headX + 5, headY - 4.5],
        [headX + 3.2, headY - 2.9],
        [headX - 1.3, headY - 3.5],
      ],
      style.hair,
      null,
    );
  }
  if (!rear) {
    const eyeColor = !player && actor.alerted ? '#e1c595' : '#494637';
    oval(ctx, headX + (square ? 2.5 : 3.6), headY - 1, 0.95, 0.73, eyeColor);
    if (square) oval(ctx, headX - 2.4, headY - 0.9, 0.95, 0.73, eyeColor);
    line(
      ctx,
      [headX + (square ? -1.2 : 1.7), headY + 2.9],
      [headX + 3.2, headY + 2.8],
      '#735b48',
      0.83,
    );
  }

  line(ctx, rightArm, nearElbow, actorOutline, 6.7);
  line(ctx, nearElbow, nearHand, actorOutline, 5.6);
  line(ctx, rightArm, nearElbow, style.coat, 4.9);
  line(ctx, nearElbow, nearHand, style.shade, 4.1);
  oval(ctx, ...nearHand, 2.2, 2.5, player && gloves ? '#666659' : style.skin);
  if (player && !actor.climb) {
    if (equipment.weapon) {
      const tip = [nearHand[0] + (actor.swing ? 16 : 7), nearHand[1] - (actor.swing ? 9 : 15)];
      paintWeapon(ctx, equipment.weapon, nearHand, tip);
    }
    if (actor.swing) {
      ctx.beginPath();
      ctx.ellipse(6, -18, 27, 12, -0.24, -0.64, 1.52);
      ctx.strokeStyle = `rgba(251, 198, 119, ${actor.swing * 1.9})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function label(ctx, text, px, py) {
  ctx.font = `600 11px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 18;
  ctx.fillStyle = '#1c211be8';
  ctx.fillRect(px - width / 2, py - 10, width, 20);
  ctx.fillStyle = '#d9d1ae';
  ctx.fillText(text, px, py);
}

function itinerary(ctx, game) {
  const { order, player } = game;
  if (!order) return;
  ctx.save();
  ctx.setLineDash([4, 5]);
  const steps = order.route.slice(order.index, order.index + 7);
  let previous = point(player.x, player.y);
  for (const step of steps) {
    const next = point(step.x, step.y);
    line(ctx, previous, next, '#f4c48485', 1.25);
    previous = next;
  }
  ctx.restore();
  const destination = order.route.at(-1);
  const [x, y] = point(destination.x, destination.y);
  polygon(
    ctx,
    [
      [x, y - 5],
      [x + 9, y],
      [x, y + 5],
      [x - 9, y],
    ],
    '#bd8a4733',
    '#efbb6daa',
  );
}

function makeMapRaster() {
  const map = document.createElement('canvas');
  map.width = size.width;
  map.height = size.height;
  const ctx = map.getContext('2d');
  const pixels = ctx.createImageData(size.width, size.height);
  const rgb = {
    road: [131, 126, 107],
    bridge: [177, 166, 121],
    water: [73, 112, 107],
    bank: [81, 99, 78],
    yard: [122, 111, 87],
    shop: [163, 148, 112],
    clinic: [144, 153, 123],
    store: [171, 173, 128],
    house: [144, 119, 92],
    field: [113, 104, 71],
    gravel: [98, 94, 74],
  };
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const offset = (y * size.width + x) * 4;
      const color = rgb[terrain(x, y)];
      const green = Math.round(noise(x, y) * 13);
      pixels.data[offset] = color?.[0] ?? 50 + green;
      pixels.data[offset + 1] = color?.[1] ?? 60 + green;
      pixels.data[offset + 2] = color?.[2] ?? 45 + green;
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return map;
}

const regionPlaces = [{ ...spawn, label: 'Пост 17' }, ...winterPlaces, ...districts];

function createMap(canvas, raster, detailed = false) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  const margin = detailed ? 29 : 9;
  let horizontal;
  let vertical;
  let centerX;
  let centerY;
  const project = (x, y) => [centerX + (x - y) * horizontal, centerY + (x + y) * vertical];

  function render(game, local = !detailed) {
    const spanX = local ? (detailed ? 76 : 49) : size.width;
    const spanY = local ? (detailed ? 62 : 43) : size.height;
    const left = Math.max(0, Math.min(Math.floor(game.player.x - spanX / 2), size.width - spanX));
    const top = Math.max(0, Math.min(Math.floor(game.player.y - spanY / 2), size.height - spanY));
    const inBounds = (x, y) => x >= left && x < left + spanX && y >= top && y < top + spanY;
    horizontal = (width - margin * 2) / (spanX + spanY);
    vertical = Math.min(horizontal * 0.64, (height - margin * 2) / (spanX + spanY));
    centerX = width / 2 - (left + spanX / 2 - top - spanY / 2) * horizontal;
    centerY = height / 2 - (left + spanX / 2 + top + spanY / 2) * vertical;
    ctx.fillStyle = '#222820';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(horizontal, vertical, -horizontal, vertical, centerX, centerY);
    ctx.drawImage(raster, left, top, spanX, spanY, left, top, spanX, spanY);
    ctx.restore();

    const grid = detailed ? 42 : 28;
    for (let pixel = 0; pixel < width; pixel += grid)
      line(ctx, [pixel, 0], [pixel, height], '#d8c89e13');
    for (let pixel = 0; pixel < height; pixel += grid)
      line(ctx, [0, pixel], [width, pixel], '#d8c89e13');

    for (const peer of game.companions ?? []) {
      oval(ctx, ...project(peer.player.x, peer.player.y), 4, 4, '#81c9c3');
    }
    for (const marker of [...game.pins, ...game.caches]) {
      if (!inBounds(marker.x, marker.y)) continue;
      const [x, y] = project(marker.x, marker.y);
      const tint = marker.kind === 'cache' ? '#8de2ba' : '#f0b06b';
      polygon(
        ctx,
        [
          [x, y],
          [x - 4, y - 8],
          [x + 4, y - 8],
        ],
        tint,
        '#20251f',
      );
    }
    const player = project(game.player.x, game.player.y);
    const radius = detailed ? 6 : 5;
    if (game.order) {
      let previous = player;
      ctx.save();
      ctx.setLineDash([4, 4]);
      for (const step of game.order.route.slice(game.order.index)) {
        if (!inBounds(step.x, step.y)) {
          previous = null;
          continue;
        }
        const next = project(step.x, step.y);
        if (previous) line(ctx, previous, next, '#f1bf7999', 1.25);
        previous = next;
      }
      ctx.restore();
    }

    if (detailed) {
      for (const stop of roadsideStops) {
        if (!inBounds(stop.x, stop.y)) continue;
        const [x, y] = project(stop.x, stop.y);
        const dot = local ? 4 : 2.5;
        ctx.fillStyle = stop.cabin ? '#b7ae88' : '#969175';
        ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
      }
      const [playerX, playerY] = player;
      const occupied = [
        { left: playerX - 10, right: playerX + 10, top: playerY - 9, bottom: playerY + 9 },
      ];
      ctx.font = `600 ${local ? 16 : 13}px ${font}`;
      ctx.textAlign = 'center';
      for (const place of local ? [...landmarks, ...districts] : regionPlaces) {
        if (!inBounds(place.x, place.y)) continue;
        const [x, y] = project(place.x, place.y);
        const w = ctx.measureText(place.label).width + 10;
        for (const nudge of [-11, 25, -29, 43]) {
          const region = {
            left: x - w / 2,
            right: x + w / 2,
            top: y + nudge - 14,
            bottom: y + nudge + 4,
          };
          if (
            region.left < 3 ||
            region.right > width - 3 ||
            region.top < 3 ||
            region.bottom > height - 3
          )
            continue;
          const overlaps = occupied.some(
            (used) =>
              used.left < region.right + 3 &&
              used.right > region.left - 3 &&
              used.top < region.bottom + 2 &&
              used.bottom > region.top - 2,
          );
          if (overlaps) continue;
          occupied.push(region);
          ctx.fillStyle = '#242920eb';
          ctx.fillRect(region.left, region.top, w, 18);
          ctx.fillStyle = '#eadfc5';
          ctx.fillText(place.label, x, y + nudge);
          break;
        }
      }
      const viewport = canvas.parentElement;
      viewport.scrollLeft = (player[0] / width) * canvas.clientWidth - viewport.clientWidth / 2;
    }

    oval(ctx, ...player, radius + 1, radius + 1, '#24291e');
    oval(ctx, ...player, radius - 1, radius - 1, '#f0e4c4');
  }

  function worldAt(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    const u = (((clientX - bounds.left) / bounds.width) * width - centerX) / horizontal;
    const v = (((clientY - bounds.top) / bounds.height) * height - centerY) / vertical;
    return { x: (u + v) / 2, y: (v - u) / 2 };
  }

  return { render, worldAt };
}

export function createView(canvas, mapCanvas, atlasCanvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const raster = makeMapRaster();
  const mini = createMap(mapCanvas, raster);
  const atlas = createMap(atlasCanvas, raster, true);
  if (!mini || !atlas) return null;
  const ground = groundCache();
  const scene = new Map();
  function put(item, type) {
    const key = chunkIndex(Math.floor(item.x / chunkSize), Math.floor(item.y / chunkSize));
    if (!scene.has(key)) scene.set(key, []);
    scene.get(key).push({ x: item.x, y: item.y, item, type });
  }
  for (const prop of props) put(prop, 'prop');
  for (const wall of walls) put(wall, 'wall');
  for (const door of doors) put(door, 'door');
  for (const target of supplies) put(target, 'prop');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const camera = { ...spawn };
  let width = 1;
  let height = 1;
  let ratio = 1;
  let zoom = 1;
  let mobile = false;

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    ratio = Math.min(devicePixelRatio || 1, 2);
    mobile = width < 740;
    zoom = mobile
      ? Math.max(0.65, Math.min(0.9, width / 590))
      : Math.min(1.32, Math.max(0.84, width / 1360));
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
  }

  function anchor() {
    return { x: width * (mobile ? 0.52 : 0.49), y: height * (mobile ? 0.51 : 0.5) };
  }

  function worldAt(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    const origin = anchor();
    const [cameraX, cameraY] = point(camera.x, camera.y);
    const x = cameraX + (clientX - bounds.left - origin.x) / zoom;
    const y = cameraY + (clientY - bounds.top - origin.y) / zoom;
    return unproject(x, y);
  }

  function lookHeading(player, mouse) {
    const target = worldAt(mouse.x, mouse.y + zoom * 27);
    const dx = target.x - player.x,
      dy = target.y - player.y;
    if (Math.hypot(dx, dy) < 0.22) return player.heading;
    return (Math.round((Math.atan2(dx + dy, dx - dy) * 4) / Math.PI) + 8) % 8;
  }

  function objectAt(game, position) {
    const [px, py] = point(position.x, position.y);
    const heights = {
      cache: 17,
      cabinet: 32,
      bench: 25,
      crate: 17,
      toolbox: 13,
      bed: 30,
      table: 27,
      chair: 30,
      campfire: 19,
      rabbit: 14,
    };
    return [
      ...supplies,
      ...game.pickups,
      ...game.vehicles,
      ...openingsNear(position, 3),
      ...roomFurniture(game, position),
      ...allFires(game),
      ...game.caches,
      ...game.bedrolls,
      ...game.wildlife.filter((rabbit) => !rabbit.returnAt),
      ...game.zombies.filter((zombie) => zombie.kind === 'corpse'),
      ...treesNear(position),
    ]
      .filter((item) => {
        if (game.brokenFurniture.has(item)) return false;
        const [x, y] = point(item.x, item.y);
        if (item.kind === 'corpse') {
          return Math.abs(px - x) <= 17 && py >= y - 9 && py <= y + 8;
        }
        if (item.kind === 'pickup') {
          return Math.abs(px - x) <= 12 && py >= y - 10 && py <= y + 7;
        }
        if (item.kind === 'car') {
          return Math.abs(px - x) <= 49 && py >= y - 58 && py <= y + 24;
        }
        if (item.kind === 'door') {
          return Math.abs(px - x) <= 19 && py >= y - 42 && py <= y + 8;
        }
        if (item.kind === 'window') {
          return Math.abs(px - x) <= 16 && py >= y - (item.back ? 49 : 42) && py <= y - 7;
        }
        if (item.kind === 'tree') {
          return (
            (game.treeCuts.get(item) ?? 0) < cutsToFell &&
            Math.abs(px - x) <= 13 &&
            py >= y - 28 &&
            py <= y + 7
          );
        }
        if (item.kind === 'bedroll') return Math.abs(px - x) <= 27 && py >= y - 15 && py <= y + 14;
        if (item.kind === 'bed') return Math.abs(px - x) <= 24 && py >= y - 33 && py <= y + 13;
        return Math.abs(px - x) <= 16 && py >= y - heights[item.kind] && py <= y + 8;
      })
      .sort((a, b) => b.x + b.y - a.x - a.y)[0];
  }

  function render(game, delta = 0) {
    const { player, elapsed } = game;
    const minute = gameMinute(game);
    const weather = weatherAt(minute, game.weatherSeed);
    const exposure = !game.vehicle && outdoor(player);
    const cameraSpeed =
      reduced.matches || !delta || Math.hypot(player.x - camera.x, player.y - camera.y) > 12
        ? 1
        : Math.min(1, delta * 8);
    camera.x += (player.x - camera.x) * cameraSpeed;
    camera.y += (player.y - camera.y) * cameraSpeed;
    const [cameraX, cameraY] = point(camera.x, camera.y);
    const { x: anchorX, y: anchorY } = anchor();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#30372b';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.scale(zoom, zoom);
    ctx.translate(-cameraX, -cameraY);
    const screen = {
      left: cameraX - anchorX / zoom,
      right: cameraX + (width - anchorX) / zoom,
      top: cameraY - anchorY / zoom,
      bottom: cameraY + (height - anchorY) / zoom,
    };
    for (const { x, y } of chunksIn(screen)) {
      const chunk = ground(x, y, weather.snowDepth);
      ctx.drawImage(chunk.canvas, chunk.x, chunk.y);
    }
    itinerary(ctx, game);
    const area = {
      left: screen.left - 90,
      right: screen.right + 90,
      top: screen.top - 30,
      bottom: screen.bottom + 174,
    };
    const visibleScene = [];
    function within(item) {
      const [x, y] = point(item.x, item.y);
      return x > area.left && x < area.right && y > area.top && y < area.bottom;
    }
    for (const { x, y } of chunksIn(area)) {
      const items = scene.get(chunkIndex(x, y)) || [];
      for (const node of items) {
        if (
          within(node) &&
          !game.brokenFurniture.has(node.item) &&
          !game.movedFurniture.has(node.item)
        )
          visibleScene.push(node);
      }
    }
    for (const item of game.zombies) {
      if (
        !within(item) ||
        Math.hypot(item.x - player.x, item.y - player.y) >
          weatherVisibility(player, item, weather.sight)
      )
        continue;
      if (item.health) visibleScene.push({ x: item.x, y: item.y, item, type: 'zombie' });
      else paintActor(ctx, item, elapsed);
    }
    for (const item of [
      ...game.vehicles,
      ...game.pickups,
      ...game.movedFurniture.values(),
      ...allFires(game),
      ...game.caches,
      ...game.bedrolls,
      ...game.wildlife.filter((rabbit) => !rabbit.returnAt),
    ]) {
      if (within(item)) visibleScene.push({ x: item.x, y: item.y, item, type: 'prop' });
    }
    for (const alarm of game.alarms) {
      if (within(alarm))
        visibleScene.push({
          x: alarm.x,
          y: alarm.y,
          item: { ...alarm, kind: 'pickup', key: 'alarm' },
          type: 'prop',
        });
    }
    for (const peer of game.companions ?? []) {
      if (!peer.vehicle && !peer.sleep && within(peer.player))
        visibleScene.push({ x: peer.player.x, y: peer.player.y, item: peer, type: 'companion' });
    }
    if (!game.vehicle && !game.sleep)
      visibleScene.push({ x: player.x, y: player.y, item: player, type: 'player' });
    const { period, darkness, twilight } = daylightAt(minute);
    castShadows(ctx, visibleScene, minute, darkness, game.treeCuts);
    visibleScene.sort((a, b) => a.x + a.y - b.x - b.y);
    const [playerX, playerY] = point(player.x, player.y);
    for (const { item, type } of visibleScene) {
      if (type === 'wall') paintWall(ctx, item, game);
      else if (type === 'door') paintDoor(ctx, item, game);
      else if (type === 'player')
        paintActor(ctx, item, elapsed, game.equipment, game.crouching && !player.turned);
      else if (type === 'companion') {
        paintActor(ctx, item.player, elapsed, item.equipment);
        const [x, y] = point(item.player.x, item.player.y);
        label(ctx, item.login, x, y - 44);
      } else if (type === 'zombie') paintActor(ctx, item, elapsed);
      else if (item.kind === 'tree') {
        const cuts = game.treeCuts.get(item) ?? 0;
        const [treeX, treeY] = point(item.x, item.y);
        const coversPlayer =
          cuts < cutsToFell &&
          treeY > playerY &&
          treeY - playerY < 98 * item.scale &&
          Math.abs(treeX - playerX) < 36 * item.scale;
        ctx.globalAlpha = coversPlayer ? 0.36 : 1;
        paintTree(ctx, item, cuts);
        ctx.globalAlpha = 1;
      } else paintProp(ctx, item, game);
    }
    const shot = game.shot;
    if (shot?.until > elapsed)
      line(
        ctx,
        point(shot.from.x, shot.from.y, 16),
        point(shot.to.x, shot.to.y, 8),
        '#e5d7a9ae',
        1.1,
      );
    ctx.restore();

    if (twilight) {
      const tint = period === 'Утро' ? '213, 163, 132' : '198, 129, 78';
      ctx.fillStyle = `rgba(${tint}, ${twilight * 0.14})`;
      ctx.fillRect(0, 0, width, height);
    }
    if (darkness) {
      ctx.fillStyle = `rgba(19, 26, 47, ${darkness * 0.48})`;
      ctx.fillRect(0, 0, width, height);
      lampGlow(ctx, anchorX, anchorY, 130, darkness * 0.11);
      for (const fire of allFires(game)) {
        if (!fireLit(fire, elapsed) || !within(fire)) continue;
        const [x, y] = point(fire.x, fire.y, 5);
        lampGlow(
          ctx,
          anchorX + (x - cameraX) * zoom,
          anchorY + (y - cameraY) * zoom,
          86 * zoom,
          darkness * 0.54,
        );
      }
    }
    if (exposure && ['snow', 'blizzard', 'fog', 'wind'].includes(weather.kind)) {
      if (weather.kind === 'fog' || weather.kind === 'blizzard') {
        const fog = ctx.createRadialGradient(
          anchorX,
          anchorY,
          18,
          anchorX,
          anchorY,
          Math.max(90, weather.sight * 48 * zoom),
        );
        fog.addColorStop(0, '#c2cdcd12');
        fog.addColorStop(1, '#b6c4c4be');
        ctx.fillStyle = fog;
        ctx.fillRect(0, 0, width, height);
      }
      if (weather.kind !== 'fog') {
        const wind = weather.kind === 'wind';
        const count = weather.kind === 'blizzard' ? 145 : wind ? 22 : 70;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
          const t = reduced.matches
            ? 0
            : elapsed * (wind || weather.kind === 'blizzard' ? 142 : 43);
          const x = (i * 173 + t * (1 + (i % 3)) * 0.67) % width,
            y = (i * 131 + t * (wind ? 0.13 : 0.74)) % height;
          ctx.moveTo(x, y);
          ctx.lineTo(x + (wind ? 12 : 2), y + (wind ? 1 : 2));
        }
        ctx.lineWidth = wind ? 1 : 1.6;
        ctx.strokeStyle = wind ? '#e4d6ad5c' : '#f2f6f1c9';
        ctx.stroke();
      }
    }
    if (weather.kind === 'rain' && exposure) {
      ctx.fillStyle = '#51687826';
      ctx.fillRect(0, 0, width, height);
      ctx.beginPath();
      for (let index = 0; index < 95; index++) {
        const falling = reduced.matches ? 0 : elapsed * (370 + (index % 4) * 39);
        const x = (index * 193 + falling * 0.23) % width;
        const y = (index * 113 + falling) % height;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y + 11);
      }
      ctx.strokeStyle = '#b3c9c553';
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }
    if (game.equipment.flashlight && !game.vehicle && !game.sleep) {
      const originX = anchorX + (playerX - cameraX) * zoom;
      const originY = anchorY + (playerY - cameraY - (game.crouching ? 7 : 12)) * zoom;
      const heading = (player.heading * Math.PI) / 4;
      const angle = Math.atan2(Math.sin(heading) * 0.65, Math.cos(heading));
      const radius = 211 * zoom;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.arc(originX, originY, radius, angle - 0.37, angle + 0.37);
      ctx.closePath();
      const beam = ctx.createRadialGradient(originX, originY, 4, originX, originY, radius);
      beam.addColorStop(0, '#e7b5683a');
      beam.addColorStop(0.28, `rgba(233, 200, 142, ${0.38 + darkness * 0.19})`);
      beam.addColorStop(1, '#eace8c00');
      ctx.fillStyle = beam;
      ctx.fill();
      ctx.restore();
    }
    const corners = ctx.createRadialGradient(
      width * 0.52,
      height * 0.51,
      height * 0.25,
      width * 0.52,
      height * 0.51,
      width * 0.65 + height * 0.2,
    );
    corners.addColorStop(0, '#171b1600');
    corners.addColorStop(1, '#171b16c9');
    ctx.fillStyle = corners;
    ctx.fillRect(0, 0, width, height);
    if (player.hit) {
      const hurt = ctx.createRadialGradient(
        anchorX,
        anchorY,
        height * 0.28,
        anchorX,
        anchorY,
        Math.max(width, height) * 0.65,
      );
      hurt.addColorStop(0, '#8b352c00');
      const opacity = reduced.matches ? Math.min(player.hit, 0.23) : player.hit;
      hurt.addColorStop(1, `rgba(161, 46, 36, ${opacity})`);
      ctx.fillStyle = hurt;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.scale(zoom, zoom);
    ctx.translate(-cameraX, -cameraY);
    for (const place of [...landmarks, ...districts]) {
      const [x, y] = point(place.x, place.y);
      if (
        Math.abs(x - cameraX) > (width / zoom) * 0.65 ||
        Math.abs(y - cameraY) > (height / zoom) * 0.64
      )
        continue;
      const coversPlayer = Math.abs(x - playerX) < 78 && y > playerY - 46 && y < playerY + 16;
      label(ctx, place.label.toUpperCase(), x, coversPlayer ? playerY - 51 : y);
    }
    ctx.restore();

    mini.render(game);
  }

  return { resize, render, worldAt, objectAt, lookHeading, atlas };
}
