import assert from 'node:assert/strict';
import test from 'node:test';
import { bagCapacity, bagUsed } from '../site/items.mjs';
import { distance } from '../site/navigation.mjs';
import { doorCommands, doorState, barricadeHits, openingSide } from '../site/openings.mjs';
import {
  applyTreatment,
  createGame,
  interact,
  quickInteract,
  swing,
  tick,
  travel,
  transferItem,
  useItem,
} from '../site/simulation.mjs';
import { addWound } from '../site/wounds.mjs';
import { doors, supplies, windows } from '../site/world.mjs';
import { windowState } from '../site/windows.mjs';

const idle = { x: 0, y: 0 };
const workshop = doors.find(({ x, y }) => x === 18.5 && y < 11);
const workshopWindow = windows.find(({ x, y }) => x === 20.5 && Math.abs(y - 10.66) < 0.01);

function play(random = () => 0.1) {
  const game = createGame({ random });
  game.phase = 'playing';
  return game;
}

function advance(game, seconds, condition = () => false) {
  for (let frame = 0; frame < Math.ceil(seconds / 0.05) && !condition(); frame++)
    tick(game, 0.05, idle);
}

test('бродячая группа выбирает маршрут и перемещается вдали от игрока', () => {
  const east = play(() => 0.03);
  const north = play(() => 0.85);
  const group = east.hordes[1];
  const member = east.zombies.find((zombie) => zombie.horde === group);
  const origin = { x: member.x, y: member.y };

  advance(east, 20);
  advance(north, 20);

  assert.ok(distance(east.player, member) > 24);
  assert.ok(distance(origin, member) > 7);
  assert.ok(distance(group.anchor, member) < 3);
  assert.notDeepEqual(group.destination, north.hordes[1].destination);
});

test('E открывает и закрывает дверь, замок и баррикада удерживают проём', () => {
  const game = play();
  game.zombies = [];
  Object.assign(game.player, workshop.sides[0]);

  quickInteract(game);
  assert.equal(doorState(game, workshop).mode, 'closed');
  assert.equal(game.blocked(workshop.x, workshop.y), true);
  quickInteract(game);
  assert.equal(doorState(game, workshop).mode, 'open');
  assert.equal(game.blocked(workshop.x, workshop.y), false);

  interact(game, workshop, 'door-lock');
  Object.assign(game.player, workshop.sides[1]);
  quickInteract(game);
  assert.equal(doorState(game, workshop).locked, true);
  assert.equal(game.blocked(workshop.x, workshop.y), true);

  Object.assign(game.player, workshop.sides[0]);
  interact(game, workshop, 'door-unlock');
  Object.assign(game.inventory, { boards: 1, hammer: 1, nails: 1 });
  interact(game, workshop, 'barricade');
  quickInteract(game);
  assert.equal(doorState(game, workshop).mode, 'closed');
  assert.equal(barricadeHits(game, workshop), 3);
});

test('дверь запирается изнутри, а орда проламывает доски и затем выбивает дверь', () => {
  const game = play();
  const horde = game.hordes[0];
  const attackers = game.zombies.filter((zombie) => zombie.horde === horde).slice(0, 2);
  game.zombies = [];
  Object.assign(game.player, workshop.sides[1]);
  interact(game, workshop, 'door-lock');
  assert.equal(doorState(game, workshop).mode, 'open');

  Object.assign(game.player, workshop.sides[0]);
  interact(game, workshop, 'door-lock');
  assert.equal(doorState(game, workshop).locked, true);
  assert.equal(game.blocked(workshop.x, workshop.y), true);
  Object.assign(game.player, workshop.sides[1]);
  assert.ok(doorCommands(game, workshop).find(({ id }) => id === 'door-open').disabled);
  interact(game, workshop, 'door-open');
  assert.equal(doorState(game, workshop).locked, true);

  Object.assign(game.player, workshop.sides[0]);
  Object.assign(game.inventory, { boards: 1, hammer: 1, nails: 1 });
  interact(game, workshop, 'barricade');
  assert.equal(game.inventory.boards, 0);
  assert.equal(barricadeHits(game, workshop), 3);

  Object.assign(horde.anchor, workshop.sides[1]);
  for (const [index, zombie] of attackers.entries()) {
    const formation = { x: index * 0.18, y: index * 0.13 };
    Object.assign(zombie, {
      x: horde.anchor.x + formation.x,
      y: horde.anchor.y + formation.y,
      formation,
    });
  }
  game.zombies = attackers;
  game.inventory.alarm = 1;
  useItem(game, 'alarm');
  advance(game, 8, () => barricadeHits(game, workshop) === 0);
  assert.equal(barricadeHits(game, workshop), 0);
  assert.equal(doorState(game, workshop).mode, 'closed');
  assert.equal(game.player.health, 100);
  advance(game, 12, () => attackers.some((zombie) => openingSide(zombie, workshop) === 0));
  assert.equal(doorState(game, workshop).mode, 'broken');
  assert.equal(game.blocked(workshop.x, workshop.y), false);
  assert.ok(attackers.some((zombie) => openingSide(zombie, workshop) === 0));
});

test('баррикада удерживает заражённого, затем он разбивает раму и лезет внутрь', () => {
  const game = play();
  const [zombie] = game.zombies;
  game.zombies = [];
  Object.assign(game.player, workshopWindow.sides[0]);
  Object.assign(game.inventory, { boards: 1, hammer: 1, nails: 1 });
  interact(game, workshopWindow, 'barricade');
  interact(game, workshopWindow, 'open');
  interact(game, workshopWindow, 'climb');
  assert.equal(windowState(game, workshopWindow).mode, 'closed');
  assert.equal(game.player.climb, null);

  Object.assign(zombie, workshopWindow.sides[1]);
  game.zombies = [zombie];
  game.inventory.alarm = 1;
  useItem(game, 'alarm');
  advance(game, 8.4);
  assert.equal(barricadeHits(game, workshopWindow), 0);
  assert.equal(windowState(game, workshopWindow).mode, 'closed');
  advance(game, 6, () => zombie.climb);
  assert.equal(windowState(game, workshopWindow).mode, 'broken');
  assert.ok(zombie.climb);
  advance(game, 1.5);
  assert.equal(openingSide(zombie, workshopWindow), 0);
});

test('смена рюкзака учитывает фактическую загрузку и оставляет лишние припасы в ящике', () => {
  const game = play();
  game.zombies = [];
  game.inventory.daypack = 1;
  game.inventory.water = 23;
  useItem(game, 'daypack');
  assert.equal(bagCapacity(game), 28);
  assert.equal(game.equipment.pack, 'satchel');

  const crate = supplies[0];
  Object.assign(game.player, { x: crate.x - 0.82, y: crate.y });
  interact(game, crate);
  assert.equal(game.searchTarget, crate);
  assert.equal(transferItem(game, crate, 'food', 'take'), true);
  assert.equal(transferItem(game, crate, 'boards', 'take'), false);
  assert.equal(bagUsed(game), 28);
  assert.deepEqual(game.containerItems.get(crate), { boards: 2 });
  assert.equal(game.opened.has(crate), false);

  game.inventory.hikingpack = 1;
  game.inventory.water--;
  useItem(game, 'hikingpack');
  assert.equal(game.equipment.pack, 'hikingpack');
  assert.equal(game.inventory.satchel, 1);
  assert.equal(bagCapacity(game), 46);
  interact(game, crate);
  transferItem(game, crate, 'boards', 'take');
  transferItem(game, crate, 'boards', 'take');
  assert.equal(game.inventory.boards, 2);
  assert.equal(game.opened.has(crate), true);

  game.inventory.workcoat = 1;
  useItem(game, 'workcoat');
  assert.equal(game.equipment.coat, 'workcoat');
  assert.equal(game.inventory.scoutcoat, 1);
});

test('удалось перелезть через осколки без пореза при удачном исходе', () => {
  const game = play(() => 0.95);
  game.zombies = [];
  Object.assign(game.player, workshopWindow.sides[1]);
  interact(game, workshopWindow, 'break');
  interact(game, workshopWindow, 'climb');
  advance(game, 1);
  assert.equal(openingSide(game.player, workshopWindow), 0);
  assert.equal(game.player.health, 100);
  assert.equal(game.player.wounds.length, 0);
});

function bitten() {
  const game = play(() => 0.01);
  const [zombie] = game.zombies;
  Object.assign(zombie, { x: game.player.x + 0.42, y: game.player.y });
  game.zombies = [zombie];
  advance(game, 0.05);
  game.zombies = [];
  return game;
}

test('антисептик до перевязки обрабатывает укус, а повязка останавливает кровь', () => {
  const game = bitten();
  const [wound] = game.player.wounds;
  assert.equal(wound.type, 'bite');
  assert.equal(wound.part, 'head');
  assert.ok(game.player.bleeding > 0);
  game.inventory.antiseptic = 1;

  applyTreatment(game, wound, 'antiseptic');
  assert.equal(game.inventory.antiseptic, 0);
  assert.equal(wound.clean, true);
  assert.ok(game.player.bleeding > 0);
  applyTreatment(game, wound, 'med');
  assert.equal(wound.bandaged, true);
  assert.equal(game.player.bleeding, 0);
  advance(game, 48);
  assert.equal(game.player.infection, null);
  assert.equal(game.player.turned, false);
});

test('при заразном укусе одна повязка не останавливает превращение', () => {
  const game = bitten();
  const [wound] = game.player.wounds;
  applyTreatment(game, wound, 'med');
  game.inventory.antiseptic = 1;
  applyTreatment(game, wound, 'antiseptic');
  assert.equal(game.inventory.antiseptic, 1);
  advance(game, 13);
  assert.equal(game.player.infection.part, wound.part);
  assert.equal(game.player.turned, false);
  advance(game, 33);
  assert.equal(game.player.turned, true);
  assert.equal(game.phase, 'lost');
  assert.equal(game.deathCause, 'infection');
});

test('скрытный шаг замедляет движение и имеет приоритет над бегом', () => {
  const game = play();
  game.zombies = [];
  const start = { x: 14.5, y: 23.5 };
  Object.assign(game.player, start);

  tick(game, 0.5, { x: -1, y: 1, crouch: true, sprint: true });
  assert.equal(game.crouching, true);
  assert.equal(game.player.stamina, 100);
  const crawl = distance(start, game.player);
  assert.ok(crawl > 0);

  const next = { ...game.player };
  tick(game, 0.5, { x: -1, y: 1 });
  assert.equal(game.crouching, false);
  assert.ok(distance(next, game.player) > crawl);
});

test('зомби замечают и слышат пригнувшегося персонажа с меньшего расстояния', () => {
  function encounter(crouch, obstructed) {
    const game = play();
    game.elapsed = 4;
    Object.assign(game.player, { x: 7.5, y: 10.5 });
    const [zombie] = game.zombies;
    Object.assign(zombie, { x: game.player.x + 4, y: game.player.y, index: 0 });
    game.zombies = [zombie];
    if (obstructed) game.sightBlocked = () => true;
    tick(game, 0.05, { x: 1, y: 1, crouch });
    return zombie;
  }

  assert.ok(encounter(false, false).lastSeen);
  assert.equal(encounter(true, false).lastSeen, null);
  assert.equal(encounter(false, true).moving, true);
  assert.equal(encounter(true, true).moving, false);
});

test('рана на ноге замедляет бег по клавишам и мышью, повязка частично возвращает скорость', () => {
  for (const controls of ['keyboard', 'mouse']) {
    const runningDistance = (injury) => {
      const game = play(() => 0.6);
      game.zombies = [];
      const from = { x: 14.5, y: 23.5 };
      Object.assign(game.player, from);
      if (injury) {
        const wound = addWound(game, 'cut');
        assert.equal(wound.part, 'leftLeg');
        if (injury === 'bandaged') applyTreatment(game, wound, 'med');
      }
      if (controls === 'mouse') {
        travel(game, { x: 14.5, y: 30.5 }, { sprint: true });
        advance(game, 0.65);
      } else {
        for (let frame = 0; frame < 13; frame++) tick(game, 0.05, { x: -1, y: 1, sprint: true });
      }
      return distance(game.player, from);
    };

    const healthy = runningDistance();
    const limping = runningDistance('bare');
    const bandaged = runningDistance('bandaged');
    assert.ok(limping < bandaged && bandaged < healthy);
  }
});

test('рана на руке ослабляет удар и задерживает перелезание через окно', () => {
  const healthy = play();
  const injured = play();
  for (const game of [healthy, injured]) {
    const [zombie] = game.zombies;
    Object.assign(zombie, { x: game.player.x + 0.4, y: game.player.y });
    game.zombies = [zombie];
  }
  const wound = addWound(injured, 'cut');
  assert.equal(wound.part, 'leftArm');
  swing(injured);
  swing(healthy);
  assert.ok(injured.zombies[0].health > healthy.zombies[0].health);

  for (const game of [healthy, injured]) {
    game.zombies = [];
    Object.assign(game.player, workshopWindow.sides[1]);
    interact(game, workshopWindow, 'open');
    interact(game, workshopWindow, 'climb');
    advance(game, 1);
  }
  assert.equal(healthy.player.climb, null);
  assert.ok(injured.player.climb);
  advance(injured, 0.5);
  assert.equal(injured.player.climb, null);
  assert.equal(openingSide(injured.player, workshopWindow), 0);
});
