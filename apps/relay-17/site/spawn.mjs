import { buildings, supplies, visible } from './world.mjs';
import { distance } from './navigation.mjs';

const floors = [];
for (const room of buildings) {
  for (let x = 1; x < room.w - 1; x++)
    for (let y = 1; y < room.h - 1; y++) floors.push({ x: room.x + x + 0.5, y: room.y + y + 0.5 });
}

export function indoorSpawn(game, near, occupied = []) {
  const free = (point) =>
    !game.blocked(point.x, point.y, 0.32) &&
    occupied.every((other) => distance(point, other) > 0.55) &&
    supplies.every((prop) => distance(point, prop) > 0.65) &&
    game.zombies.every((enemy) => !enemy.health || distance(point, enemy) >= 5);

  if (occupied.length) {
    const inside = (room, point) =>
      point.x > room.x + 0.7 &&
      point.x < room.x + room.w - 0.7 &&
      point.y > room.y + 0.7 &&
      point.y < room.y + room.h - 0.7;
    const room = buildings.find((building) => inside(building, near));
    if (room) {
      for (const radius of [0.8, 1.2, 1.7]) {
        for (let i = 0; i < 16; i++) {
          const angle = (i * Math.PI) / 8;
          const point = {
            x: near.x + radius * Math.cos(angle),
            y: near.y + radius * Math.sin(angle),
          };
          if (inside(room, point) && free(point) && visible(near, point, 0, game.blocked))
            return point;
        }
      }
    }
  }
  return floors.toSorted((a, b) => distance(a, near) - distance(b, near)).find(free);
}
