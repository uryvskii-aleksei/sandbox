import assert from 'node:assert/strict';
import test from 'node:test';
import {
  furnitureCommands,
  createGame,
  gameMinute,
  interact,
  nearby,
  placeFurniture,
  quickInteract,
  tick,
} from '../site/simulation.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { doors, furniture, furnitureBoards } from '../site/world.mjs';
import { doorState } from '../site/openings.mjs';

const idle = { x: 0, y: 0 };
const bed = furniture.find((prop) => prop.kind === 'bed' && prop.x === 7.55);
const atBed = { x: bed.x, y: bed.y + 0.93 };
const roundtrip = (game) => restoreGame(JSON.parse(JSON.stringify(captureGame(game))));

function play() {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  game.zombies = [];
  return game;
}

test('E у кровати начинает и прерывает сон с ускоренными игровыми часами', () => {
  let game = play();
  Object.assign(game.player, atBed, { stamina: 20 });
  assert.equal(nearby(game), bed);
  assert.equal(furnitureCommands(game, bed)[0].id, 'bed-sleep');
  const minute = gameMinute(game);

  quickInteract(game);
  assert.equal(game.sleep.bed, bed);
  for (let frame = 0; frame < 20; frame++) tick(game, 0.05, { x: 1, y: 0 });
  assert.equal(game.player.x, atBed.x);
  assert.equal(game.player.y, atBed.y);
  assert.equal(gameMinute(game) - minute, 61);
  assert.ok(game.elapsed < 2);
  assert.ok(game.player.stamina > 40);

  game = roundtrip(game);
  assert.equal(game.sleep.bed, bed);
  assert.equal(game.sleep.remaining, 300);
  quickInteract(game);
  assert.equal(game.sleep, null);
  const wakeMinute = gameMinute(game);
  tick(game, 0.05, idle);
  assert.equal(gameMinute(game), wakeMinute);
});

test('сон сам завершается, а близкий заражённый мешает уснуть и будит', () => {
  const game = play();
  const [zombie] = createGame().zombies;
  Object.assign(game.player, atBed);
  Object.assign(zombie, { x: atBed.x, y: atBed.y + 1.5 });
  game.zombies = [zombie];
  interact(game, bed, 'bed-sleep');
  assert.equal(game.sleep, null);
  game.zombies = [];
  interact(game, bed, 'bed-sleep');
  game.zombies = [zombie];
  tick(game, 0.05, idle);
  assert.equal(game.sleep, null);
  assert.equal(game.sleepMinutes, 0);

  game.zombies = [];
  interact(game, bed, 'bed-sleep');
  for (let frame = 0; frame < 120; frame++) tick(game, 0.05, idle);
  assert.equal(game.sleep, null);
  assert.equal(game.sleepMinutes, 360);
  assert.ok(game.player.food < 83 && game.player.water < 76);
});

test('шесть часов сна восстанавливают здоровье и снимают усталость с малым расходом запасов', () => {
  const game = play();
  Object.assign(game.player, atBed, { health: 60, fatigue: 80, stamina: 15, food: 50, water: 50 });
  quickInteract(game);
  for (let i = 0; i < 120; i++) tick(game, 0.05, idle);
  assert.equal(game.sleep, null);
  assert.ok(Math.abs(game.player.health - 78) < 0.001);
  assert.equal(game.player.fatigue, 0);
  assert.equal(game.player.stamina, 100);
  assert.ok(Math.abs(game.player.food - 48.2) < 0.001);
  assert.ok(Math.abs(game.player.water - 48.56) < 0.001);
});

test('голод и жажда будят спящего до истощения запасов, включая старые сохранения', () => {
  for (const key of ['food', 'water']) {
    let game = play();
    Object.assign(game.player, atBed, { health: 1, [key]: 5.01 });
    quickInteract(game);
    tick(game, 0.05, idle);
    assert.equal(game.sleep, null);
    assert.equal(game.player[key], 5);
    assert.ok(game.player.health > 1);
    quickInteract(game);
    assert.equal(game.sleep, null);
    game.player[key] = 20;
    quickInteract(game);
    game = roundtrip(game);
    game.player[key] = 0;
    const health = game.player.health;
    tick(game, 0.05, idle);
    assert.equal(game.sleep, null);
    assert.equal(game.player[key], 0);
    assert.equal(game.player.health, health);
    tick(game, 0.05, idle);
    assert.ok(game.player.health < health);
  }
});

test('разбор мебели освобождает проход и оставляет лишние доски на полу', () => {
  let game = play();
  Object.assign(game.player, atBed);
  interact(game, bed, 'furniture-break');
  assert.equal(game.brokenFurniture.size, 0);
  Object.assign(game.inventory, { crowbar: 1, food: 22 });
  assert.equal(game.blocked(bed.x, bed.y), true);
  interact(game, bed, 'furniture-break');
  assert.equal(game.blocked(bed.x, bed.y), false);
  assert.equal(game.inventory.boards, 2);
  assert.equal([...game.pickups].filter(({ key }) => key === 'boards').length, 1);
  game = roundtrip(game);
  assert.ok(game.brokenFurniture.has(bed));
  assert.deepEqual(furnitureCommands(game, bed), []);
  interact(game, bed, 'bed-sleep');
  assert.equal(game.sleep, null);
  interact(game, bed, 'furniture-break');
  assert.equal(game.inventory.boards, 2);

  for (const kind of ['table', 'chair']) {
    const room = play();
    const prop = furniture.find((candidate) => candidate.kind === kind && candidate.x === 9.4);
    Object.assign(room.player, { x: prop.x - 0.75, y: prop.y });
    room.inventory.axe = 1;
    interact(room, prop, 'furniture-break');
    assert.equal(room.inventory.boards, furnitureBoards[kind]);
    assert.equal(room.blocked(prop.x, prop.y), false);
  }
});

const chair = furniture.find((prop) => prop.kind === 'chair' && prop.x === 9.4);
const house = doors.find((door) => door.x === 8.5 && door.y < 9);
const besideChair = { x: 8.6, y: 7.05 };

test('стул перемещается по полу, сохраняется и не проходит сквозь стену', () => {
  let game = play();
  Object.assign(game.player, besideChair);
  interact(game, chair, 'furniture-move');
  placeFurniture(game, { x: 10.95, y: 7.05 });
  assert.equal(game.movingFurniture, chair);
  assert.equal(game.movedFurniture.size, 0);
  placeFurniture(game, { x: 8.7, y: 7.75 });
  assert.equal(game.movingFurniture, null);
  game = roundtrip(game);
  const relocated = game.movedFurniture.get(chair);
  assert.deepEqual([relocated.x, relocated.y], [8.7, 7.75]);
  assert.equal(game.blocked(chair.x, chair.y), false);
  assert.equal(game.blocked(relocated.x, relocated.y), true);
});

test('заражённый проламывает сохранённый упор, затем закрытую дверь', () => {
  let game = play();
  Object.assign(game.player, house.sides[0]);
  interact(game, house, 'door-close');
  Object.assign(game.player, besideChair);
  interact(game, chair, 'furniture-move');
  placeFurniture(game, house, house);
  assert.equal(game.doorBraces.get(house)?.hits, 3);
  game = roundtrip(game);
  Object.assign(game.player, house.sides[1]);
  quickInteract(game);
  assert.equal(doorState(game, house).mode, 'closed');

  const [zombie] = createGame().zombies;
  Object.assign(game.player, { x: 8.5, y: 6.85 });
  Object.assign(zombie, house.sides[1], { lastSeen: { ...game.player }, alerted: true });
  game.zombies = [zombie];
  tick(game, 0.05, idle);
  assert.equal(game.doorBraces.get(house)?.hits, 2);
  for (let frame = 0; frame < 80; frame++) tick(game, 0.05, idle);
  assert.equal(game.doorBraces.has(house), false);
  assert.equal(game.brokenFurniture.has(chair), true);
  assert.equal(doorState(game, house).mode, 'closed');
  for (let frame = 0; frame < 120; frame++) tick(game, 0.05, idle);
  assert.equal(doorState(game, house).mode, 'broken');
});
