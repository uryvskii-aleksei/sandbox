import assert from 'node:assert/strict';
import test from 'node:test';
import { groundCommands, rainAt, waterStands } from '../site/camp.mjs';
import { hostWorld, guestWorld } from '../site/coop-world.mjs';
import { hotbarItem, bindItem, bagCapacity, bagUsed, itemCommands } from '../site/items.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import {
  createGame,
  gameMinute,
  interact,
  swing,
  tick,
  travel,
  useItem,
} from '../site/simulation.mjs';

const idle = { x: 0, y: 0 };
const roundtrip = (game) => restoreGame(JSON.parse(JSON.stringify(captureGame(game))));
function play() {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  game.zombies = [];
  return game;
}

function advance(game, seconds) {
  for (let frame = 0; frame < Math.ceil(seconds / 0.05); frame++) tick(game, 0.05, idle);
}

test('охота расходует стрелу, а добыча сохраняется и жарится на костре', () => {
  let game = play();
  const rabbit = game.wildlife[0];
  Object.assign(game.player, { x: rabbit.x + 0.8, y: rabbit.y });
  Object.assign(game.inventory, { huntingBow: 1, arrows: 2, lighter: 1, boards: 1 });
  useItem(game, 'huntingBow');
  interact(game, rabbit, 'hunt');
  assert.equal(game.inventory.arrows, 1);
  assert.ok(rabbit.returnAt > game.elapsed);
  interact(game, rabbit, 'hunt');
  assert.equal([...game.pickups].filter((item) => item.key === 'rawMeat').length, 1);
  game = roundtrip(game);
  assert.equal(game.equipment.weapon, 'huntingBow');
  assert.ok(game.wildlife[0].returnAt > game.elapsed);
  const meat = [...game.pickups].find((item) => item.key === 'rawMeat');
  interact(game, meat);
  assert.equal(game.inventory.rawMeat, 1);
  interact(game, { ...game.player, x: game.player.x + 0.65, kind: 'ground' }, 'fire-build');
  const [fire] = game.campfires;
  assert.ok(fire);
  interact(game, fire, 'rawMeat');
  assert.equal(game.inventory.rawMeat, 0);
  advance(game, 2);
  game = roundtrip(game);
  advance(game, 4.1);
  const meal = [...game.pickups].find((item) => item.key === 'cookedMeat');
  assert.ok(meal);
  interact(game, meal);
  useItem(game, 'cookedMeat');
  assert.equal(game.inventory.cookedMeat, 0);
  assert.equal(game.player.food, 100);
});

test('бутылку заполняют у берега или под дождём, кипятят и используют повторно', () => {
  const game = play();
  const river = { x: 19.5, y: 37.5, kind: 'river' };
  const [shore] = waterStands(river, game.blocked);
  Object.assign(game.player, shore);
  assert.equal(groundCommands(game, river, gameMinute(game))[0].disabled, true);
  game.inventory.bottle = 1;
  travel(game, river, { target: river, action: 'collect-river' });
  assert.equal(game.inventory.bottle, 0);
  assert.equal(game.inventory.untreatedWater, 1);

  game.elapsed = 30;
  const ground = { x: 14.85, y: 14.5, kind: 'ground' };
  Object.assign(game.player, { x: 14.2, y: 14.5, water: 30 });
  assert.equal(rainAt(gameMinute(game)), true);
  Object.assign(game.inventory, { lighter: 1, boards: 1, water: 0 });
  interact(game, ground, 'fire-build');
  const [fire] = game.campfires;
  interact(game, fire, 'untreatedWater');
  advance(game, 6.1);
  const drink = [...game.pickups].find((item) => item.key === 'water');
  assert.ok(drink);
  interact(game, drink);
  useItem(game, 'water');
  assert.equal(game.inventory.bottle, 1);
  assert.equal(game.inventory.untreatedWater, 0);
  interact(game, ground, 'collect-rain');
  assert.equal(game.inventory.bottle, 0);
  assert.equal(game.inventory.untreatedWater, 1);
});

test('полная сумка сохраняет бутылку и её быструю ячейку при питье, наполнении и кипячении', () => {
  let game = play();
  game.inventory.boards = bagCapacity(game) - bagUsed(game);
  const river = { x: 19.5, y: 37.5, kind: 'river' };
  Object.assign(game.player, waterStands(river, game.blocked)[0]);
  useItem(game, hotbarItem(game, 0));
  assert.equal(hotbarItem(game, 0), 'bottle');
  assert.equal(bagUsed(game), bagCapacity(game));
  game = roundtrip(game);
  useItem(game, hotbarItem(game, 0));
  assert.equal(game.inventory.bottle, 0);
  assert.equal(hotbarItem(game, 0), 'untreatedWater');
  bindItem(game, 'untreatedWater', 8);
  assert.equal(hotbarItem(game, 0), 'water');
  const fire = { kind: 'campfire', x: 14.85, y: 14.5, until: 60, job: null };
  game.campfires.push(fire);
  Object.assign(game.player, { x: 14.2, y: 14.5, water: 40 });
  useItem(game, hotbarItem(game, 7));
  advance(game, 6.1);
  const boiled = [...game.pickups].find((p) => p.key === 'water');
  assert.ok(boiled);
  interact(game, boiled);
  useItem(game, hotbarItem(game, 0));
  assert.equal(game.inventory.bottle, 1);
  game.elapsed = 30;
  useItem(game, hotbarItem(game, 0));
  assert.equal(hotbarItem(game, 7), 'untreatedWater');
  assert.equal(game.inventory.untreatedWater, 1);
  assert.equal(game.inventory.bottle, 0);
  assert.equal(bagUsed(game), bagCapacity(game));
});

test('некипячёная вода утоляет жажду и возвращает бутылку при обоих исходах', () => {
  for (const [roll, poisoned] of [
    [0.249, true],
    [0.25, false],
  ]) {
    const game = play();
    game.inventory.untreatedWater = 1;
    const empty = game.inventory.bottle;
    game.player.water = 100;
    const command = () =>
      itemCommands(game, 'untreatedWater').find((c) => c.id === 'drink-untreated');
    assert.ok(command().disabled);
    useItem(game, 'untreatedWater', command().id);
    assert.equal(game.inventory.untreatedWater, 1);
    game.player.water = 40;
    game.random = () => roll;
    assert.equal(command().disabled, false);
    useItem(game, 'untreatedWater', command().id);
    assert.equal(game.inventory.untreatedWater, 0);
    assert.equal(game.inventory.bottle, empty + 1);
    assert.equal(game.player.water, 78);
    assert.equal(game.player.foodPoisoned, poisoned);
    const saved = roundtrip(game);
    assert.equal(saved.player.foodPoisoned, poisoned);
    saved.inventory.charcoal = 1;
    useItem(saved, 'charcoal');
    assert.equal(saved.player.foodPoisoned, false);
    assert.equal(saved.inventory.charcoal, poisoned ? 0 : 1);
    saved.random = () => 0;
    useItem(saved, 'water');
    assert.equal(saved.player.foodPoisoned, false);
  }
});

test('гость пьёт некипячёную воду один раз при повторной доставке команды', () => {
  const game = play();
  const frame = { world: captureGame(game), members: {} };
  const room = hostWorld(frame);
  const peer = { id: 2, login: 'Гость', input: { token: 'visit', commands: [] } };
  room.exchange([peer], true);
  const start = room.snapshot();
  start.members[2].save.inventory.untreatedWater = 2;
  start.members[2].save.player.water = 10;
  const host = hostWorld(start);
  host.game.random = () => 0;
  const guest = guestWorld(start, 2, 'Хозяин');
  guest.sendCommand = (command) => peer.input.commands.push({ ...command, seq: 1 });
  useItem(guest, 'untreatedWater', 'drink-untreated');
  host.exchange([peer], true);
  host.exchange([peer], true);
  const result = guestWorld(host.snapshot(), 2, 'Хозяин');
  assert.equal(result.player.foodPoisoned, true);
  assert.equal(result.player.water, 48);
  assert.equal(result.inventory.untreatedWater, 1);
  assert.equal(result.inventory.bottle, guest.inventory.bottle + 1);
  assert.equal(host.game.player.foodPoisoned, false);
});

test('дождевую воду нельзя собрать в помещении, а лук не стреляет сквозь стены', () => {
  const game = play();
  game.elapsed = 30;
  game.inventory.bottle = 1;
  const indoor = { x: 8.5, y: 6.85, kind: 'ground' };
  Object.assign(game.player, indoor);
  interact(game, indoor, 'collect-rain');
  assert.equal(game.inventory.bottle, 1);

  const [zombie] = createGame().zombies;
  Object.assign(zombie, { x: 8.5, y: 3.5 });
  game.zombies = [zombie];
  Object.assign(game.inventory, { huntingBow: 1, arrows: 2 });
  useItem(game, 'huntingBow');
  swing(game, 7);
  assert.equal(game.inventory.arrows, 1);
  assert.equal(zombie.health, 2);
  assert.ok(game.shot.to.y > zombie.y);
  tick(game, 0.6, { x: 0, y: 0 });
  Object.assign(zombie, { x: 8.5, y: 5.5 });
  swing(game, 7);
  assert.equal(game.inventory.arrows, 0);
  assert.equal(zombie.health, 0);
});
