import { distance } from './navigation.mjs';
import { doorAt, visible } from './world.mjs';

export const maxBoardHits = 9;

export function isOpening(target) {
  return target?.kind === 'window' || target?.kind === 'door';
}

export function openingSide(position, opening) {
  const coordinate = opening.axis === 'x' ? 'y' : 'x';
  return Number(position[coordinate] >= opening[coordinate]);
}

export function canUseOpening(position, opening, obstacle) {
  const stance = opening.sides[openingSide(position, opening)];
  return distance(position, stance) <= 0.75 && visible(position, stance, 0, obstacle);
}

const openDoor = Object.freeze({ mode: 'open', locked: false, hits: 0 });

export function doorState(game, door) {
  return game.doors.get(door) || openDoor;
}

export function barricadeHits(game, opening) {
  return game.barricades.get(opening) || 0;
}

export function barricadeCommands(game, opening) {
  const hits = barricadeHits(game, opening);
  const { hammer, nails, boards, crowbar } = game.inventory;
  const commands = [];
  if (hits < maxBoardHits) {
    commands.push({
      id: 'barricade',
      label: `${hits ? 'Укрепить' : 'Заколотить'} · ${hammer ? 'доска и гвозди' : 'нужен молоток'}`,
      disabled: !hammer || !nails || !boards,
    });
  }
  if (hits) {
    commands.push({
      id: 'unbar',
      label: crowbar ? 'Снять доску ломом' : 'Снять доску молотком',
      disabled: !crowbar && !hammer,
    });
  }
  return commands;
}

export function doorCommands(game, door) {
  const brace = game.doorBraces.get(door);
  if (brace) return [{ id: 'braced-door', label: 'Дверь подпёрта мебелью', disabled: true }];
  const state = doorState(game, door);
  const inside = openingSide(game.player, door) === 0;
  const boards = barricadeCommands(game, door);
  const barred = barricadeHits(game, door);
  if (barred || state.mode === 'closed') {
    boards.push({ id: 'door-chop', label: 'Рубить топором', disabled: !game.inventory.axe });
  }
  if (barred) return boards;
  if (state.mode === 'broken') return boards;
  if (state.mode === 'open') {
    const actions = [{ id: 'door-close', label: 'Закрыть дверь' }];
    if (inside) actions.push({ id: 'door-lock', label: 'Закрыть и запереть изнутри' });
    return [...actions, ...boards];
  }
  if (state.locked) {
    const action = inside
      ? { id: 'door-unlock', label: 'Отпереть дверь' }
      : { id: 'door-open', label: 'Дверь заперта изнутри', disabled: true };
    const pry = { id: 'door-pry', label: 'Вскрыть ломом', disabled: !game.inventory.crowbar };
    return [action, pry, ...boards];
  }
  const actions = [{ id: 'door-open', label: 'Открыть дверь' }];
  if (inside) actions.push({ id: 'door-lock', label: 'Запереть изнутри' });
  return [...actions, ...boards];
}

export function doorBlocks(game, x, y, radius) {
  const door = doorAt(Math.floor(x), Math.floor(y));
  return (
    door &&
    Math.abs(y - door.y) < 0.1 + radius &&
    (doorState(game, door).mode === 'closed' ||
      barricadeHits(game, door) ||
      game.doorBraces.has(door))
  );
}
