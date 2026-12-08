import { types, flying, foot, allied } from './data.js';
import { inBounds, cellIndex, blocked, groundRoute } from './map.js';
import { order } from './game.js';

export function controllable(s, ids) {
  const wanted = new Set(ids);
  return s.objects.filter((e) => wanted.has(e.id) && e.hp > 0 && e.house === s.house && !e.w);
}
export function unitsInBox(s, a, b) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return s.objects
    .filter(
      (e) =>
        !e.w &&
        e.hp > 0 &&
        e.house === s.house &&
        e.x >= x &&
        e.y >= y &&
        e.x <= Math.max(a.x, b.x) &&
        e.y <= Math.max(a.y, b.y),
    )
    .map((e) => e.id);
}
export function saveGroup(s, key, ids) {
  s.groups[key] = controllable(s, ids).map((e) => e.id);
}
// Разные клетки сбора сохраняют читаемость отряда после марша.
function destinations(s, units, point) {
  const taken = new Set(),
    assigned = new Map();
  for (const unit of units) {
    const valid = (x, y) =>
      inBounds(s, x, y) &&
      !taken.has(cellIndex(s, x, y)) &&
      (flying(unit.kind) || !blocked(s, Math.floor(x), Math.floor(y), foot(unit.kind)));
    const route = groundRoute(s, { ...unit, x: point.x, y: point.y }, valid);
    if (route) {
      taken.add(cellIndex(s, route.point.x, route.point.y));
      assigned.set(unit.id, route.point);
    }
  }
  return assigned;
}
export function commandUnits(s, units, mode, point = null, target = null) {
  const moves = [],
    others = [];
  const escort =
    !mode &&
    target?.kind === 'harvester' &&
    target.house === s.house &&
    units.some((u) => types[u.kind].damage);
  for (const unit of units) {
    if (escort && !types[unit.kind].damage) continue;
    let action = escort ? 'escort' : mode;
    if (!action) {
      if (target && !allied(s, target.house, s.house)) action = 'attack';
      else if (unit.kind === 'harvester' && target?.kind === 'refinery' && target.house === s.house)
        action = 'return';
      else if (
        unit.kind === 'harvester' &&
        point &&
        s.seen[cellIndex(s, point.x, point.y)] &&
        s.spice[cellIndex(s, point.x, point.y)] > 0
      )
        action = 'harvest';
      else action = 'move';
    }
    if (action === 'move') moves.push(unit);
    else others.push([unit, action]);
  }
  let count = 0;
  if (point && moves.length) {
    const spots = moves.length > 1 ? destinations(s, moves, point) : null;
    for (const unit of moves) {
      const dest = spots ? spots.get(unit.id) : point;
      if (dest && order(s, unit.id, 'move', dest)) count++;
    }
  }
  for (const [unit, action] of others) {
    if (action === 'attack' && !types[unit.kind].damage) continue;
    if (order(s, unit.id, action, point, target?.id || 0)) count++;
  }
  return count;
}
