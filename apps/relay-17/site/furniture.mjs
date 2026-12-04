import { canApproach, distance } from './navigation.mjs';
import { doorState, openingSide } from './openings.mjs';
import { furnitureNear, isFurniture, openingsNear } from './world.mjs';

export const originalFurniture = (prop) => prop.origin ?? prop;

export function furnitureAt(game, prop) {
  return game.movedFurniture.get(prop) ?? prop;
}

export function roomFurniture(game, point) {
  return [
    ...furnitureNear(point).filter(
      (prop) => !game.brokenFurniture.has(prop) && !game.movedFurniture.has(prop),
    ),
    ...[...game.movedFurniture.values()].filter((prop) => distance(prop, point) < 4),
  ];
}

export function furnitureBlocks(game, x, y, radius, ignore) {
  for (const [prop, position] of game.movedFurniture) {
    if (
      prop !== ignore &&
      Math.abs(position.x - x) < prop.solid[0] / 2 + radius &&
      Math.abs(position.y - y) < prop.solid[1] / 2 + radius
    )
      return true;
  }
  return false;
}

export function braceDoor(game, prop) {
  for (const [door, brace] of game.doorBraces) if (brace.prop === prop) return door;
  return null;
}

export function bracePosition(door, prop) {
  return { x: door.x, y: door.y - 0.19 - prop.solid[1] / 2 };
}

export function furnitureMoveError(game, prop, destination, door) {
  const current = furnitureAt(game, prop);
  const { player, blocked } = game;
  if (
    !isFurniture(prop) ||
    game.brokenFurniture.has(prop) ||
    !canApproach(player, current, blocked)
  )
    return 'Подойдите к мебели.';
  if (
    door &&
    (openingSide(player, door) !== 0 ||
      openingSide(current, door) !== 0 ||
      doorState(game, door).mode !== 'closed' ||
      game.doorBraces.has(door))
  )
    return 'Подпереть можно закрытую дверь изнутри.';
  if (
    !Number.isFinite(destination.x) ||
    !Number.isFinite(destination.y) ||
    distance(current, destination) > 2.65 ||
    distance(player, destination) > 2.75
  )
    return 'Укажите место поближе к мебели.';
  if (!door && openingsNear(destination, 1).some((opening) => distance(opening, destination) < 0.7))
    return 'Освободите проём или выберите закрытую дверь.';
  const [width, height] = prop.solid;
  const occupied = (actor) =>
    Math.abs(actor.x - destination.x) < width / 2 + 0.23 &&
    Math.abs(actor.y - destination.y) < height / 2 + 0.23;
  if (occupied(player) || game.zombies.some((zombie) => zombie.health && occupied(zombie)))
    return 'Это место занято.';
  const steps = Math.ceil(distance(current, destination) / 0.14);
  for (let step = 1; step <= steps; step++) {
    const x = current.x + ((destination.x - current.x) * step) / steps;
    const y = current.y + ((destination.y - current.y) * step) / steps;
    for (const dx of [-width / 2, 0, width / 2]) {
      for (const dy of [-height / 2, 0, height / 2]) {
        if (blocked(x + dx, y + dy, 0.03, undefined, prop)) return 'Мебель здесь не пройдёт.';
      }
    }
  }
  return '';
}
