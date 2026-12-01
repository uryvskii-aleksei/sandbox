import assert from 'node:assert/strict';
import test from 'node:test';
import { itemCommands, items } from '../site/items.mjs';
import { distance } from '../site/navigation.mjs';
import {
  createGame,
  dropItem,
  interact,
  nearby,
  quickInteract,
  swing,
  tick,
  travel,
  useItem,
} from '../site/simulation.mjs';
import { windows } from '../site/world.mjs';

const idle = { x: 0, y: 0 };

function start() {
  const game = createGame();
  game.phase = 'playing';
  const [zombie] = game.zombies;
  game.zombies = [];
  return { game, zombie };
}

function advance(game, seconds) {
  for (let step = 0; step < Math.ceil(seconds / 0.05); step++) tick(game, 0.05, idle);
}

test('E подбирает фонарь один раз, меню отражает состояние, а брошенный предмет можно вернуть', () => {
  const { game } = start();
  const flashlight = nearby(game);
  assert.equal(flashlight.key, 'flashlight');

  quickInteract(game);
  interact(game, flashlight);
  assert.equal(game.inventory.flashlight, 1);
  assert.equal(game.pickups.has(flashlight), false);
  assert.equal(itemCommands(game, 'flashlight')[0].label, 'Включить фонарь');
  useItem(game, 'flashlight');
  assert.equal(game.equipment.flashlight, true);
  assert.equal(itemCommands(game, 'flashlight')[0].label, 'Выключить фонарь');

  dropItem(game, 'flashlight');
  assert.equal(game.equipment.flashlight, false);
  assert.equal(game.inventory.flashlight, 0);
  quickInteract(game);
  assert.equal(game.inventory.flashlight, 1);
});

test('выбранный на земле батончик можно подобрать по маршруту и съесть', () => {
  const { game } = start();
  const bar = [...game.pickups].find((target) => target.key === 'bar');
  travel(game, bar, { target: bar });
  advance(game, 4);
  assert.equal(game.inventory.bar, 1);
  assert.equal(itemCommands(game, 'bar')[0].label, 'Съесть батончик');
  Object.assign(game.player, { stamina: 25, food: 50 });
  useItem(game, 'bar');
  assert.equal(game.inventory.bar, 0);
  assert.equal(game.player.stamina, 59);
  assert.equal(game.player.food, 66);
});

test('аптечка лечит и останавливает кровь', () => {
  const { game } = start();
  game.inventory.medkit = 1;
  Object.assign(game.player, { health: 20, bleeding: 15 });
  useItem(game, 'medkit');
  assert.equal(game.player.health, 85);
  assert.equal(game.player.bleeding, 0);
  assert.equal(game.inventory.medkit, 0);
});

test('надетые перчатки защищают при перелезании через разбитое окно', () => {
  const { game } = start();
  const window = windows.find(({ x, y }) => x === 22.5 && Math.abs(y - 10.66) < 0.01);
  Object.assign(game.player, window.sides[1]);
  game.inventory.gloves = 1;
  useItem(game, 'gloves');
  interact(game, window, 'break');
  interact(game, window, 'climb');
  advance(game, 1);
  assert.equal(game.player.health, 100);
  assert.equal(game.player.bleeding, 0);
  assert.ok(distance(game.player, window.sides[0]) < 0.01);
});

test('будильник звенит с задержкой, ведёт заражённого к месту установки и остаётся на земле', () => {
  const { game, zombie } = start();
  game.inventory.alarm = 1;
  const position = { x: game.player.x, y: game.player.y };
  useItem(game, 'alarm');
  assert.equal(game.inventory.alarm, 0);
  Object.assign(game.player, { x: 20, y: 13.5 });
  advance(game, 4.95);
  assert.equal(game.sounds.length, 0);
  Object.assign(zombie, { x: 14.3, y: 18.6 });
  game.zombies = [zombie];
  const before = distance(zombie, position);
  advance(game, 0.15);
  assert.ok(
    game.sounds.some(
      (sound) => sound.kind === 'alarm' && sound.x === position.x && sound.y === position.y,
    ),
  );
  assert.ok(distance(zombie, position) < before);
  game.zombies = [];
  advance(game, 6.1);
  assert.ok(
    [...game.pickups].some((entry) => entry.key === 'alarm' && distance(entry, position) < 0.01),
  );
});

test('герой выбирает одно из восьми направлений по движению и сохраняет его в покое', () => {
  const { game } = start();
  const inputs = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  for (const [heading, [x, y]] of inputs.entries()) {
    tick(game, 0.05, { x, y });
    assert.equal(game.player.heading, heading);
  }
  tick(game, 0.05, idle);
  assert.equal(game.player.heading, 7);
});

test('герой и заражённый поворачиваются друг к другу при атаке', () => {
  const { game, zombie } = start();
  Object.assign(zombie, { x: game.player.x + 0.4, y: game.player.y });
  game.zombies = [zombie];
  tick(game, 0.05, idle);
  assert.equal(zombie.heading, 5);
  swing(game);
  assert.equal(game.player.heading, 1);
});
