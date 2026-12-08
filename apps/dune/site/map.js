import { flying, foot } from './data.js';
export const W = 34,
  H = 28;
export const index = (x, y) => Math.floor(y) * W + Math.floor(x);
export const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const center = (e) => ({ x: e.x + (e.w || 0) / 2, y: e.y + (e.h || 0) / 2 });
export const ring = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
export function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function makeMap(seed, level, route) {
  const rand = random(seed),
    cells = [],
    spice = [];
  const variation = level === 1 ? 0 : Math.floor(rand() * 4) - 2;
  const home = { x: (route ? 8 : 9) + variation, y: (route ? 9 : 18) - variation },
    enemy = { x: 26 + variation, y: route ? 19 : 7 },
    ally = { x: 25, y: route ? 5 : 21 },
    throne = { x: 6, y: route ? 22 : 5 };
  const shapes = [
    [home.x, home.y, 6.8, 5.6, 'rock'],
    [enemy.x, enemy.y, 5.6, 4.8, 'rock'],
    [ally.x, ally.y, 4.0, 3.5, 'rock'],
    [home.x + 7, home.y + (route ? 4 : -3), 3.5, 3.0, 'spice'],
    [home.x - 5, home.y + (route ? 8 : -8), 3.4, 2.9, 'spice'],
    [enemy.x - 4, enemy.y + (route ? -5 : 5), 3.2, 3.2, 'spice'],
  ];
  if (level === 9) shapes.unshift([throne.x, throne.y, 5, 4.8, 'rock']);
  for (let j = 0; j < 8 + level; j++)
    shapes.push([
      rand() * W,
      rand() * H,
      1 + rand() * 2,
      1 + rand() * 1.6,
      j % 3 ? 'ridge' : 'spice',
    ]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let t = 'sand';
      for (const [cx, cy, rx, ry, kind] of shapes) {
        const dx = (x - cx) / rx,
          dy = (y - cy) / ry;
        if (dx * dx + dy * dy < 1 + 0.14 * Math.sin(2 * x + seed) + 0.12 * Math.cos(3 * y - x)) {
          t = kind;
          break;
        }
      }
      cells.push(t);
      spice.push(t === 'spice' ? 140 + Math.floor(rand() * 160) : 0);
    }
  return { cells, spice, home, enemy, ally, throne };
}
export function occupies(e, x, y) {
  return e.w && x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h;
}
export function blocked(s, x, y, foot = false) {
  return (
    !inside(x, y) ||
    (!foot && s.cells[index(x, y)] === 'ridge') ||
    s.objects.some((e) => e.hp > 0 && occupies(e, x, y))
  );
}
// Маршрут до ближайшей достижимой клетки. Для здания целью служит его периметр.
export function pathTo(s, unit, goal, reach = 0.15) {
  if (flying(unit.kind)) return near(unit, center(goal)) <= reach ? [] : [center(goal)];
  const dist = (x, y) =>
    Math.hypot(
      x - Math.max(goal.x, Math.min(x, goal.x + (goal.w || 0))),
      y - Math.max(goal.y, Math.min(y, goal.y + (goal.h || 0))),
    );
  return (
    groundRoute(
      s,
      unit,
      (x, y) =>
        dist(x, y) <= reach ||
        (reach < 0.5 &&
          Math.floor(x) === Math.floor(goal.x) &&
          Math.floor(y) === Math.floor(goal.y)),
      dist,
    )?.path || []
  );
}
// Поиск общей волной позволяет выбрать ближайшее достижимое поле или место разгрузки.
export function groundRoute(s, unit, accepts, fallbackDistance) {
  const sx = Math.floor(unit.x),
    sy = Math.floor(unit.y),
    start = index(sx, sy);
  const prev = new Int16Array(W * H).fill(-2),
    q = [start];
  prev[start] = -1;
  let best = start,
    min = Infinity,
    reached = false;
  const dirs = ring;
  for (let i = 0; i < q.length; i++) {
    const id = q[i],
      x = id % W,
      y = Math.floor(id / W),
      d = fallbackDistance?.(x + 0.5, y + 0.5) ?? Infinity;
    if (d < min) {
      min = d;
      best = id;
    }
    if (accepts(x + 0.5, y + 0.5)) {
      reached = true;
      best = id;
      break;
    }
    for (const [dx, dy] of dirs) {
      const nx = x + dx,
        ny = y + dy,
        k = index(nx, ny);
      if (!inside(nx, ny) || prev[k] !== -2 || blocked(s, nx, ny, foot(unit.kind))) continue;
      if (dx && dy && (blocked(s, nx, y, foot(unit.kind)) || blocked(s, x, ny, foot(unit.kind))))
        continue;
      prev[k] = id;
      q.push(k);
    }
  }
  if (!reached && !fallbackDistance) return null;
  const result = [];
  for (let id = best; id !== start && id >= 0; id = prev[id])
    result.push({ x: (id % W) + 0.5, y: Math.floor(id / W) + 0.5 });
  return { path: result.reverse(), point: { x: (best % W) + 0.5, y: Math.floor(best / W) + 0.5 } };
}
export function reveal(s, x, y, r) {
  for (let j = Math.max(0, Math.floor(y - r)); j < Math.min(H, y + r + 1); j++)
    for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(W, x + r + 1); i++)
      if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) s.seen[index(i, j)] = 1;
}
export function freeNear(s, p) {
  const px = Math.floor(p.x),
    py = Math.floor(p.y);
  for (let r = 0; r < W; r++)
    for (let y = py - r; y <= py + r; y++)
      for (let x = px - r; x <= px + r; x++) {
        if (Math.max(Math.abs(x - px), Math.abs(y - py)) !== r || blocked(s, x, y)) continue;
        if (
          s.objects.some((e) => !e.w && e.hp > 0 && Math.floor(e.x) === x && Math.floor(e.y) === y)
        )
          continue;
        return { x: x + 0.5, y: y + 0.5 };
      }
  return null;
}
