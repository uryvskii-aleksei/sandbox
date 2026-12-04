import { blocked, directions, navigationTerrainBlocked, size, visible } from './world.mjs';

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function canApproach(from, target, obstacle = blocked) {
  const margin = target.kind === 'bed' ? 0.63 : 0.43;
  return distance(from, target) <= 1.35 && visible(from, target, margin, obstacle);
}

function clearWalk(from, to, obstacle = blocked) {
  const steps = Math.ceil(distance(from, to) * 12);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (obstacle(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t)) return false;
  }
  return true;
}

const cellCount = size.width * size.height;
const cellIndex = (x, y) => y * size.width + x;
const inside = (x, y) => x >= 0 && x < size.width && y >= 0 && y < size.height;
const center = (index) => ({
  x: (index % size.width) + 0.5,
  y: Math.floor(index / size.width) + 0.5,
});
const walkableCache = new Uint8Array(cellCount);
const edgeCache = new Uint8Array(cellCount);

function walkable(index) {
  if (!walkableCache[index]) {
    const { x, y } = center(index);
    walkableCache[index] = navigationTerrainBlocked(x, y) ? 1 : 2;
  }
  return walkableCache[index] === 2;
}

function edges(index) {
  if (edgeCache[index]) return edgeCache[index];
  const position = center(index);
  const x = Math.floor(position.x);
  const y = Math.floor(position.y);
  let mask = 16;
  for (const [i, [dx, dy]] of directions.entries()) {
    if (!inside(x + dx, y + dy)) continue;
    const next = cellIndex(x + dx, y + dy);
    if (walkable(next) && clearWalk(position, center(next), navigationTerrainBlocked))
      mask |= 1 << i;
  }
  edgeCache[index] = mask;
  return mask;
}

function cellsAround(point, radius) {
  const originX = Math.floor(point.x);
  const originY = Math.floor(point.y);
  const cells = [];
  for (let y = originY - radius; y <= originY + radius; y++) {
    for (let x = originX - radius; x <= originX + radius; x++) {
      if (!inside(x, y)) continue;
      const index = cellIndex(x, y);
      if (walkable(index)) cells.push(index);
    }
  }
  return cells;
}

export function routeTo(from, to, approach = false, obstacle = blocked) {
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y) || !inside(to.x, to.y)) return null;
  if (approach && canApproach(from, to, obstacle)) return [];
  if (!approach && clearWalk(from, to, obstacle)) return distance(from, to) < 0.03 ? [] : [to];

  const near = cellsAround(to, 2).filter((index) => {
    const cell = center(index);
    return distance(cell, to) <= 1.65 && !obstacle(cell.x, cell.y);
  });
  if (approach) {
    return findPath(
      from,
      to,
      near.filter((index) => canApproach(center(index), to, obstacle)),
      obstacle,
    );
  }

  const exact = near.filter((index) => clearWalk(center(index), to, obstacle));
  const path = findPath(from, to, exact, obstacle);
  if (path) {
    if (distance(path.at(-1), to) > 0.03) path.push(to);
    return path;
  }
  return findPath(from, to, near, obstacle);
}

function findPath(from, to, goals, obstacle) {
  if (!goals.length) return null;
  const finish = new Set(goals);
  const toX = Math.floor(to.x);
  const toY = Math.floor(to.y);
  const estimate = (index) =>
    Math.abs((index % size.width) - toX) + Math.abs(Math.floor(index / size.width) - toY);
  const pending = [];
  const cost = new Int32Array(cellCount).fill(-1);
  const previous = new Int32Array(cellCount);
  let priority = Infinity;

  function enqueue(index, length, parent) {
    cost[index] = length;
    previous[index] = parent;
    const score = length + estimate(index);
    (pending[score] ??= []).push(index);
    priority = Math.min(priority, score);
  }

  for (const index of cellsAround(from, 1)) {
    if (clearWalk(from, center(index), obstacle)) enqueue(index, 0, -1);
  }

  while (priority < pending.length) {
    const bucket = pending[priority];
    if (!bucket?.length) {
      priority++;
      continue;
    }
    const index = bucket.pop();
    const current = cost[index];
    if (current + estimate(index) !== priority) continue;
    if (finish.has(index)) {
      const path = [];
      for (let step = index; step !== -1; step = previous[step]) path.push(center(step));
      return path.reverse();
    }
    const mask = edges(index);
    for (const [i, [dx, dy]] of directions.entries()) {
      if (!(mask & (1 << i))) continue;
      const next = index + dy * size.width + dx;
      if (cost[next] !== -1 && cost[next] <= current + 1) continue;
      if (!clearWalk(center(index), center(next), obstacle)) continue;
      enqueue(next, current + 1, index);
    }
  }
  return null;
}
