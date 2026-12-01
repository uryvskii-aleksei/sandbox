import { distance, routeTo } from './navigation.mjs';

import { roadColumns as columns, roadRows as rows } from './region.mjs';

const junction = (col, row) => ({ x: columns[col] + 0.5, y: rows[row] + 0.5, col, row });

export function makeHordes(random) {
  const starts = [
    [0, 1],
    [1, 0],
    [2, 1],
    [4, 0],
    [6, 1],
    [0, 2],
    [3, 2],
    [5, 2],
    [1, 3],
    [4, 3],
    [6, 3],
    [0, 4],
    [2, 4],
    [5, 4],
    [1, 5],
    [3, 5],
    [6, 5],
  ];
  return starts.map(([col, row], index) => {
    const point = junction(col, row);
    if (index === 0) point.y = 35.5;
    const anchor = { x: point.x, y: point.y };
    return {
      index,
      anchor,
      point,
      destination: null,
      previous: null,
      count: 5 + Math.floor(random() * 5),
      travelAt: (index === 0 ? 18 : 3) + random() * 11,
    };
  });
}

export function advanceHordes(game, delta) {
  for (const horde of game.hordes) {
    if (game.elapsed < horde.travelAt) continue;
    if (!horde.destination) {
      const { col, row } = horde.point;
      const neighbors = [
        [col - 1, row],
        [col + 1, row],
        [col, row - 1],
        [col, row + 1],
      ]
        .filter(([c, r]) => c >= 0 && c < columns.length && r >= 0 && r < rows.length)
        .map(([c, r]) => junction(c, r))
        .filter(
          (point) =>
            !horde.previous || point.col !== horde.previous.col || point.row !== horde.previous.row,
        );
      // Первая группа подходит к стартовому району по дороге от моста.
      horde.destination =
        horde.index === 0 && !horde.previous
          ? junction(0, 0)
          : neighbors[Math.floor(game.random() * neighbors.length)];
    }
    const remaining = distance(horde.anchor, horde.destination);
    const stride = Math.min(remaining, delta * 0.72);
    if (remaining <= stride) {
      Object.assign(horde.anchor, horde.destination);
      horde.previous = horde.point;
      horde.point = horde.destination;
      horde.destination = null;
      horde.travelAt = game.elapsed + 2 + game.random() * 6;
    } else {
      horde.anchor.x += ((horde.destination.x - horde.anchor.x) * stride) / remaining;
      horde.anchor.y += ((horde.destination.y - horde.anchor.y) * stride) / remaining;
    }
  }
}

export function followHorde(game, zombie, speed, moveToward) {
  const { anchor } = zombie.horde;
  const offset = zombie.formation;
  const flank = { x: anchor.x + offset.x, y: anchor.y + offset.y };
  const target = game.blocked(flank.x, flank.y) ? anchor : flank;
  if (distance(zombie, target) <= 0.18) {
    zombie.hordeRoute = null;
    return;
  }
  const route = zombie.hordeRoute;
  if (route?.length && distance(zombie, route[0]) < 0.15) route.shift();
  moveToward(zombie, route?.[0] || target, speed, game.blocked);
  if (zombie.moving) {
    zombie.hordeStall = 0;
    return;
  }
  if (!zombie.moving) zombie.hordeStall = (zombie.hordeStall || 0) + speed;
  if (zombie.hordeStall > 0.3 && game.elapsed >= (zombie.hordeReroute || 0)) {
    zombie.hordeRoute = routeTo(zombie, target, false, game.blocked);
    zombie.hordeReroute = game.elapsed + 2 + (zombie.index % 7) * 0.22;
    zombie.hordeStall = 0;
  }
}
