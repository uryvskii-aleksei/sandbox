import { center, inBounds, groundRoute, cellIndex } from './map.js';
import { types, canScout } from './data.js';

// У каждого двора своя стройплощадка. Главный въезд завода должен оставаться проезжим.
export function constructionSite(s, yard, kind, buildings, check) {
  const t = types[kind],
    home = center(yard);
  const gates = buildings
    .filter((b) => b.kind === 'refinery')
    .map((b) => ({ x: b.x + Math.floor(b.w / 2), y: b.y + b.h }));
  for (let radius = 0; radius <= 13; radius++)
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const x = Math.floor(home.x) + dx,
          y = Math.floor(home.y) + dy;
        if (!inBounds(s, x, y) || !inBounds(s, x + t.w - 1, y + t.h - 1)) continue;
        if (gates.some((g) => g.x >= x && g.x < x + t.w && g.y >= y && g.y < y + t.h + 1)) continue;
        if (
          !buildings.some(
            (b) => b.w && b.x <= x + t.w && b.x + b.w >= x && b.y <= y + t.h && b.y + b.h >= y,
          )
        )
          continue;
        if (check(s, kind, x, y, yard.house).ok) return { x, y };
      }
  return null;
}
export function survey(s, army, plan) {
  const scout = army.find((u) => canScout(u.kind) && u.order === 'guard' && !u.path.length);
  const yard = army.find((b) => b.kind === 'yard');
  if (!scout || !yard) return;
  // Один разведчик проверяет соседние сектора и открывает карту союзникам.
  const turn = plan.survey ?? 0,
    angle = turn * 2.4 + yard.id;
  const distance = 8 + (turn % 6);
  const x = Math.max(0, Math.min(s.width - 1, Math.floor(yard.x + Math.cos(angle) * distance)));
  const y = Math.max(0, Math.min(s.height - 1, Math.floor(yard.y + Math.sin(angle) * distance)));
  const route = groundRoute(
    s,
    scout,
    (i, j) => cellIndex(s, i, j) === cellIndex(s, x, y),
    (i, j) => Math.hypot(i - x - 0.5, j - y - 0.5),
  );
  plan.survey = turn + 1;
  if (route?.path.length) {
    scout.path = route.path;
    scout.order = 'move';
    scout.dest = route.point;
    scout.target = 0;
  }
}
