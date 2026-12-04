import assert from 'node:assert/strict';
import test from 'node:test';
import { itemCommands } from '../site/items.mjs';
import { barricadeHits, doorState } from '../site/openings.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import {
  craftItem,
  createGame,
  dropItem,
  interact,
  swing,
  tick,
  useItem,
} from '../site/simulation.mjs';
import { cutsToFell, doors, treesNear } from '../site/world.mjs';

const idle = { x: 0, y: 0 };
const workshop = doors.find(({ x, y }) => x === 18.5 && y < 11);

function play() {
  const game = createGame();
  game.phase = 'playing';
  return game;
}

test('молоток и гвозди усиливают биту, экипировка и урон обновляются', () => {
  const game = play();
  const [zombie] = game.zombies;
  game.zombies = [zombie];
  Object.assign(zombie, { x: game.player.x + 1.5, y: game.player.y });
  game.inventory.bat = 1;
  useItem(game, 'bat');
  assert.equal(game.equipment.weapon, 'bat');
  assert.ok(itemCommands(game, 'bat').find(({ id }) => id === 'item-craft').disabled);
  craftItem(game, 'bat');
  assert.equal(game.inventory.bat, 1);
  swing(game);
  assert.ok(zombie.health > 0 && zombie.health < 1);

  Object.assign(game.inventory, { hammer: 1, nails: 1 });
  craftItem(game, 'bat');
  assert.equal(game.inventory.bat, 0);
  assert.equal(game.inventory.nails, 0);
  assert.equal(game.inventory.hammer, 1);
  assert.equal(game.inventory.spikedBat, 1);
  assert.equal(game.equipment.weapon, 'spikedBat');
  tick(game, 0.43, idle);
  Object.assign(zombie, { x: game.player.x + 1.5, y: game.player.y, health: 2 });
  swing(game);
  assert.equal(zombie.health, 0);
  dropItem(game, 'spikedBat');
  assert.equal(game.equipment.weapon, null);
});

test('надрубы сохраняются, дерево даёт одно бревно для распила на доски', () => {
  let game = play();
  game.zombies = [];
  const tree = treesNear({ x: 11.5, y: 22.5 }, 0)[0];
  Object.assign(game.player, { x: tree.x, y: tree.y - 0.8 });
  const legacy = captureGame(game);
  delete legacy.treeCuts;
  delete legacy.equipment.weapon;
  game = restoreGame(JSON.parse(JSON.stringify(legacy)));
  assert.equal(game.treeCuts.size, 0);
  assert.equal(game.equipment.weapon, null);
  interact(game, tree, 'tree-chop');
  assert.equal(game.treeCuts.size, 0);

  Object.assign(game.inventory, { axe: 1, saw: 1 });
  interact(game, tree, 'tree-chop');
  assert.equal(game.treeCuts.get(tree), 1);
  game = restoreGame(JSON.parse(JSON.stringify(captureGame(game))));
  assert.equal(game.treeCuts.get(tree), 1);
  assert.equal(game.equipment.weapon, 'axe');
  for (let attempt = 0; attempt < cutsToFell; attempt++) {
    tick(game, 0.43, idle);
    interact(game, tree, 'tree-chop');
  }
  assert.equal(game.treeCuts.get(tree), cutsToFell);
  const logs = [...game.pickups].filter(({ key }) => key === 'log');
  assert.equal(logs.length, 1);
  assert.ok(game.sounds.some(({ kind }) => kind === 'wood'));
  interact(game, logs[0]);
  assert.equal(game.inventory.log, 1);
  // Пила должна освобождать место для результата перед списанием бревна.
  game.inventory.food = 8;
  craftItem(game, 'log');
  assert.equal(game.inventory.log, 1);
  game.inventory.food = 1;
  craftItem(game, 'log');
  assert.equal(game.inventory.log, 0);
  assert.equal(game.inventory.boards, 3);
});

test('доски требуют инструмента и гвоздей, а лом и топор по-разному вскрывают дверь', () => {
  const game = play();
  game.zombies = [];
  Object.assign(game.player, workshop.sides[0]);
  interact(game, workshop, 'door-lock');
  game.inventory.boards = 1;
  interact(game, workshop, 'barricade');
  assert.equal(barricadeHits(game, workshop), 0);
  assert.equal(game.inventory.boards, 1);

  Object.assign(game.inventory, { hammer: 1, nails: 1, crowbar: 1, axe: 1 });
  interact(game, workshop, 'barricade');
  assert.equal(barricadeHits(game, workshop), 3);
  assert.equal(game.inventory.boards, 0);
  assert.equal(game.inventory.nails, 0);
  Object.assign(game.player, workshop.sides[1]);
  interact(game, workshop, 'door-pry');
  assert.equal(doorState(game, workshop).locked, true);
  interact(game, workshop, 'unbar');
  assert.equal(game.inventory.boards, 1);
  assert.equal(barricadeHits(game, workshop), 0);
  interact(game, workshop, 'door-pry');
  assert.equal(doorState(game, workshop).mode, 'open');

  interact(game, workshop, 'door-close');
  interact(game, workshop, 'door-chop');
  assert.equal(doorState(game, workshop).hits, 2);
  tick(game, 0.43, idle);
  interact(game, workshop, 'door-chop');
  assert.equal(doorState(game, workshop).mode, 'broken');
  assert.equal(game.blocked(workshop.x, workshop.y), false);
});
