import { flying, foot } from './data.js';
export const W = 52,
  H = 40;
export const index = (x, y) => Math.floor(y) * W + Math.floor(x);
export const cellIndex = (s, x, y) => Math.floor(y) * s.width + Math.floor(x);
export const inBounds = (s, x, y) => x >= 0 && y >= 0 && x < s.width && y < s.height;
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
export const mapSizes = [
  { width: 52, height: 40, label: 'Маленькая' },
  { width: 72, height: 56, label: 'Средняя' },
  { width: 96, height: 72, label: 'Большая' },
  { width: 112, height: 84, label: 'Обширная' },
  { width: 128, height: 96, label: 'Огромная' },
  { width: 144, height: 108, label: 'Гигантская' },
];
export const landscapes = {
  classic: { name: 'Дюны', desc: 'Открытые пески и отдельные скальные острова.' },
  ridges: { name: 'Каменные гряды', desc: 'Вытянутые гряды образуют проходы для бронетехники.' },
  basin: {
    name: 'Пряный бассейн',
    desc: 'Богатые залежи в центре притягивают харвестеры соперников.',
  },
  islands: {
    name: 'Скальные острова',
    desc: 'Группы плато дают место для передовых баз среди песка.',
  },
  belt: { name: 'Пряный пояс', desc: 'Месторождения тянутся по диагонали через весь сектор.' },
  passes: {
    name: 'Три перевала',
    desc: 'Цепь скал разделяет сектор. Три широких прохода ведут на другую сторону.',
  },
};
function startGrid(width, height, count, rand) {
  const cols = Math.min(count, Math.ceil(Math.sqrt((count * width) / height))),
    rows = Math.ceil(count / cols);
  const pool = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++)
      pool.push({
        x: Math.floor(((col + 0.5) * width) / cols),
        y: Math.floor(((row + 0.5) * height) / rows),
      });
  const starts = pool.splice(Math.floor(rand() * pool.length), 1);
  while (starts.length < count) {
    const distance = (p) => Math.min(...starts.map((q) => near(p, q)));
    pool.sort((a, b) => distance(b) - distance(a));
    starts.push(pool.shift());
  }
  return starts;
}
export function makeMap(seed, level, route, size = mapSizes[0], bases = 0, landscape = 'classic') {
  const { width, height } = size;
  const rand = random(seed),
    cells = [],
    spice = [];
  const variation = level === 1 ? 0 : Math.floor(rand() * 4) - 2;
  let home = { x: (route ? 8 : 9) + variation, y: (route ? 10 : H - 10) - variation },
    enemy = { x: W - 10 + variation, y: route ? H - 9 : 8 },
    ally = { x: W - 12, y: route ? 8 : H - 8 },
    throne = { x: 8, y: route ? H - 7 : 7 };
  const starts = bases ? startGrid(width, height, bases, rand) : null;
  if (starts) [home, enemy, ally = starts[0]] = starts;
  const plateaus = starts ?? [
    home,
    enemy,
    ...(level >= 8 ? [ally] : []),
    ...(level === 9 ? [throne] : []),
  ];
  // Оставляем песчаный проход между соседними стартами даже при 12 базах на маленькой карте.
  const radii = (p) => {
    const across = plateaus
      .filter((q) => q !== p && Math.abs(q.y - p.y) < 8)
      .map((q) => Math.abs(q.x - p.x));
    const along = plateaus
      .filter((q) => q !== p && Math.abs(q.x - p.x) < 9)
      .map((q) => Math.abs(q.y - p.y));
    return [
      Math.min(9.2, ...across.map((d) => (d - 2.5) / 2)),
      Math.min(7.5, ...along.map((d) => (d - 2.5) / 2)),
    ];
  };
  const shapes = starts
    ? [
        ...starts.map((p) => [p.x, p.y, 4.7, 4.1, 'rock']),
        ...starts.map((p) => [
          p.x + Math.sign(width / 2 - p.x || 1) * Math.round(radii(p)[0] * 0.83),
          p.y + Math.sign(height / 2 - p.y || 1) * Math.round(radii(p)[1] * 0.75),
          2.8,
          2.6,
          'spice',
        ]),
      ]
    : [
        [home.x, home.y, 6.8, 5.6, 'rock'],
        [enemy.x, enemy.y, 5.6, 4.8, 'rock'],
        [ally.x, ally.y, 5.8, 4.9, 'rock'],
        [ally.x - 5, ally.y + (route ? 5 : -5), 3.3, 2.8, 'spice'],
        [W / 2, H / 2, 4.4, 3.3, 'rock'],
        [home.x + 7, home.y + (route ? 4 : -3), 3.5, 3.0, 'spice'],
        [home.x - 5, home.y + (route ? 8 : -8), 3.4, 2.9, 'spice'],
        [enemy.x - 4, enemy.y + (route ? -5 : 5), 3.2, 3.2, 'spice'],
      ];
  shapes.push(...plateaus.map((p) => [p.x, p.y, ...radii(p), 'rock']));
  if (landscape === 'basin')
    shapes.push([width / 2, height / 2, width * 0.19, height * 0.16, 'spice']);
  if (landscape === 'islands') {
    for (let y = height * 0.16; y < height; y += height * 0.24)
      for (let x = width * 0.12; x < width; x += width * 0.22)
        shapes.push([x + rand() * 4, y + rand() * 4, 4 + rand() * 2, 3 + rand() * 2, 'rock']);
  }
  if (landscape === 'belt')
    for (let x = 0; x < width; x += 4)
      shapes.push([
        x,
        height * (0.18 + (0.65 * x) / width) + Math.sin(x * 0.15) * 2,
        4.6,
        3.4,
        'spice',
      ]);
  if (landscape === 'passes')
    for (let y = 0; y < height; y += 2) {
      if ([0.18, 0.5, 0.82].every((k) => Math.abs(y - height * k) > 3.5))
        shapes.push([width * 0.5 + Math.sin(y * 0.15) * 2, y, 2.7, 2.2, 'ridge']);
    }
  if (level === 9) shapes.unshift([throne.x, throne.y, 5, 4.8, 'rock']);
  for (let j = 0; j < ((20 + 2 * level) * width * height) / (W * H); j++)
    shapes.push([
      rand() * width,
      rand() * height,
      1 + rand() * 2,
      1 + rand() * 1.6,
      j % 3 ? 'ridge' : 'spice',
    ]);
  if (landscape === 'ridges') {
    for (let n = 0; n < Math.ceil((width * height) / 170); n++)
      shapes.push([rand() * width, rand() * height, 4 + rand() * 4, 1 + rand(), 'ridge']);
  }
  cells.length = width * height;
  cells.fill('sand');
  for (const [cx, cy, rx, ry, kind] of shapes) {
    const r = 1.13;
    for (
      let y = Math.max(0, Math.floor(cy - ry * r));
      y <= Math.min(height - 1, Math.ceil(cy + ry * r));
      y++
    )
      for (
        let x = Math.max(0, Math.floor(cx - rx * r));
        x <= Math.min(width - 1, Math.ceil(cx + rx * r));
        x++
      ) {
        const k = y * width + x;
        if (cells[k] !== 'sand') continue;
        if (
          ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <
          1 + 0.14 * Math.sin(2 * x + seed) + 0.12 * Math.cos(3 * y - x)
        )
          cells[k] = kind;
      }
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = cells[y * width + x];
      spice.push(
        t === 'spice'
          ? (landscape === 'basin' &&
            Math.hypot((x - width / 2) / width, (y - height / 2) / height) < 0.2
              ? 360
              : 140) + Math.floor(rand() * 160)
          : 0,
      );
    }
  return { width, height, cells, spice, home, enemy, ally, throne, ...(starts ? { starts } : {}) };
}
export function occupies(e, x, y) {
  return e.w && x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h;
}
export function blocked(s, x, y, foot = false) {
  return (
    !inBounds(s, x, y) ||
    (!foot && s.cells[cellIndex(s, x, y)] === 'ridge') ||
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
    start = cellIndex(s, sx, sy);
  const prev = new Int16Array(s.width * s.height).fill(-2),
    q = [start];
  prev[start] = -1;
  let best = start,
    min = Infinity,
    reached = false;
  const flies = flying(unit.kind),
    onFoot = foot(unit.kind);
  const occupied = new Uint8Array(s.width * s.height);
  if (!flies)
    for (const e of s.objects) {
      if (!e.w || e.hp <= 0) continue;
      for (let j = e.y; j < e.y + e.h; j++)
        occupied.fill(1, j * s.width + e.x, j * s.width + e.x + e.w);
    }
  const impassable = (x, y) =>
    !flies && (occupied[y * s.width + x] || (!onFoot && s.cells[y * s.width + x] === 'ridge'));
  const dirs = ring;
  for (let i = 0; i < q.length; i++) {
    const id = q[i],
      x = id % s.width,
      y = Math.floor(id / s.width),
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
        k = cellIndex(s, nx, ny);
      if (!inBounds(s, nx, ny) || prev[k] !== -2 || impassable(nx, ny)) continue;
      if (dx && dy && (impassable(nx, y) || impassable(x, ny))) continue;
      prev[k] = id;
      q.push(k);
    }
  }
  if (!reached && !fallbackDistance) return null;
  const result = [];
  for (let id = best; id !== start && id >= 0; id = prev[id])
    result.push({ x: (id % s.width) + 0.5, y: Math.floor(id / s.width) + 0.5 });
  return {
    path: result.reverse(),
    point: { x: (best % s.width) + 0.5, y: Math.floor(best / s.width) + 0.5 },
  };
}
export function reveal(s, x, y, r) {
  for (let j = Math.max(0, Math.floor(y - r)); j < Math.min(s.height, y + r + 1); j++)
    for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(s.width, x + r + 1); i++)
      if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) s.seen[cellIndex(s, i, j)] = 1;
}
export function freeNear(s, p) {
  const px = Math.floor(p.x),
    py = Math.floor(p.y);
  for (let r = 0; r < s.width; r++)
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
