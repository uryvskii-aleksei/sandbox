import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, routeTo } from '../site/navigation.mjs';
import { createGame, interact, nearby, quickInteract, tick, travel } from '../site/simulation.mjs';
import { carCommands, carPoint, carStances } from '../site/vehicles.mjs';

const idle = { x: 0, y: 0 };
const gas = { x: 0, y: -1 };
const reverse = { x: 0, y: 1 };
const advance = (game, time, input = idle) => {
  for (let i = 0; i < Math.ceil(time / 0.05); i++) tick(game, 0.05, input);
};

function play() {
  const game = createGame();
  game.phase = 'playing';
  const [zombie] = game.zombies;
  game.zombies = [];
  return { game, zombie, locked: game.vehicles[0], unlocked: game.vehicles[1] };
}

test('E пробует открыть запертую дверцу, разбитие стекла привлекает заражённого к машине', () => {
  const { game, zombie, locked } = play();
  travel(game, locked, { target: locked, action: 'car-open' });
  advance(game, 2);
  assert.equal(nearby(game), locked);
  quickInteract(game);
  assert.equal(locked.doorOpen, false);
  assert.equal(locked.glassBroken, false);
  assert.equal(game.vehicle, null);
  assert.ok(game.log.at(-1).text.includes('заперта'));

  Object.assign(zombie, { x: 19, y: locked.y });
  game.zombies = [zombie];
  const previous = distance(zombie, locked);
  quickInteract(game, 'F');
  assert.ok(locked.glassBroken);
  assert.equal(game.sounds[0].kind, 'glass');
  assert.deepEqual([game.sounds[0].x, game.sounds[0].y], [locked.x, locked.y]);
  advance(game, 0.3);
  assert.ok(distance(zombie, locked) < previous);
  assert.equal(zombie.alerted, false);
});

test('после F у машины можно залезть на E и завести двигатель следующим E', () => {
  const { game, locked } = play();
  Object.assign(game.player, carStances(locked)[1]);
  quickInteract(game);
  assert.equal(game.vehicle, null);
  assert.equal(locked.running, false);

  quickInteract(game, 'F');
  assert.equal(locked.glassBroken, true);
  assert.ok(carCommands(game, locked).some(({ id }) => id === 'car-enter'));
  quickInteract(game);
  assert.equal(game.vehicle, locked);
  assert.equal(locked.running, false);
  quickInteract(game);
  assert.ok(locked.running);
  assert.ok(game.sounds.some((sound) => sound.kind !== 'glass' && sound.radius >= 9.5));
});

test('E открывает дверцу, сажает в машину и запускает двигатель, F выводит из салона', () => {
  const { game, unlocked } = play();
  Object.assign(game.player, carStances(unlocked)[1]);
  quickInteract(game);
  assert.ok(unlocked.doorOpen);
  assert.equal(game.vehicle, null);

  quickInteract(game);
  assert.equal(game.vehicle, unlocked);
  assert.equal(unlocked.doorOpen, false);
  assert.equal(unlocked.running, false);
  quickInteract(game);
  assert.equal(unlocked.running, true);
  quickInteract(game);
  assert.equal(unlocked.running, false);

  interact(game, unlocked, 'car-window-open');
  assert.ok(unlocked.glassOpen);
  interact(game, unlocked, 'car-window-close');
  assert.equal(unlocked.glassOpen, false);
  quickInteract(game, 'F');
  assert.equal(game.vehicle, null);
  assert.equal(unlocked.glassBroken, false);
});

test('машина едет после запуска, освобождает старое место и остаётся препятствием после выхода', () => {
  const { game, unlocked } = play();
  Object.assign(game.player, carStances(unlocked)[1]);
  quickInteract(game);
  interact(game, unlocked, 'car-enter');
  const before = { x: unlocked.x, y: unlocked.y };
  advance(game, 0.4, gas);
  assert.equal(unlocked.y, before.y);

  interact(game, unlocked, 'car-start');
  advance(game, 0.9, gas);
  assert.ok(unlocked.y > before.y + 2);
  assert.equal(game.player.y, unlocked.y);
  intersectRoute();
  interact(game, unlocked, 'car-stop');
  interact(game, unlocked, 'car-exit');
  assert.equal(game.vehicle, null);
  assert.equal(unlocked.running, false);
  assert.equal(game.blocked(before.x, before.y), false);
  assert.equal(game.blocked(unlocked.x, unlocked.y), true);
  assert.equal(game.blocked(game.player.x, game.player.y), false);

  function intersectRoute() {
    const route = routeTo(
      { x: 14, y: unlocked.y - 1.65 },
      { x: 14, y: unlocked.y + 1.65 },
      false,
      game.blocked,
    );
    assert.ok(route?.length > 1);
    assert.ok(route.every(({ x, y }) => !game.blocked(x, y)));
  }
});

test('наезд сбивает заражённого, даёт шум и не повторяется на уже сбитом', () => {
  const { game, zombie, unlocked } = play();
  Object.assign(unlocked, { x: 14, y: 24 });
  Object.assign(game.player, carStances(unlocked)[1]);
  quickInteract(game);
  interact(game, unlocked, 'car-enter');
  interact(game, unlocked, 'car-start');
  Object.assign(zombie, { x: 14, y: 26.25, recoil: 10 });
  const offRoad = { ...zombie, x: 16.8, index: zombie.index + 1 };
  game.zombies = [zombie, offRoad];

  tick(game, 0.9, gas);

  assert.equal(zombie.health, 0);
  assert.equal(zombie.moving, false);
  assert.equal(offRoad.health, 2);
  assert.ok(unlocked.y > 26.25);
  assert.ok(unlocked.bump > 0);
  assert.equal(game.sounds.filter(({ kind }) => kind === 'impact').length, 1);

  advance(game, 0.2, reverse);
  assert.equal(game.sounds.filter(({ kind }) => kind === 'impact').length, 1);
});

test('стоящая машина не сбивает заражённого даже с работающим двигателем', () => {
  const { game, zombie, unlocked } = play();
  Object.assign(game.player, carStances(unlocked)[1]);
  quickInteract(game);
  interact(game, unlocked, 'car-enter');
  interact(game, unlocked, 'car-start');
  Object.assign(zombie, { x: unlocked.x, y: unlocked.y + 1.04, recoil: 10 });
  game.zombies = [zombie];

  advance(game, 0.25);

  assert.equal(zombie.health, 2);
  assert.ok(!game.sounds.some(({ kind }) => kind === 'impact'));
});

test('стена останавливает машину и защищает заражённого по другую сторону', () => {
  const { game, zombie, unlocked } = play();
  Object.assign(unlocked, { x: 13.55, y: 17.6, angle: Math.PI });
  Object.assign(game.player, carStances(unlocked)[1]);
  quickInteract(game);
  interact(game, unlocked, 'car-enter');
  interact(game, unlocked, 'car-start');
  Object.assign(zombie, { x: 11.03, y: 17.6, recoil: 10 });
  game.zombies = [zombie];

  tick(game, 0.9, gas);

  assert.ok(unlocked.x < 13.55);
  assert.ok(unlocked.x > 12.75);
  assert.equal(unlocked.speed, 0);
  assert.equal(zombie.health, 2);
  assert.ok(!game.sounds.some(({ kind }) => kind === 'impact'));
});

test('руль поворачивает кузов по дуге только на ходу, задний ход меняет направление поворота', () => {
  const { game, unlocked: car } = play();
  Object.assign(car, { x: 89.5, y: 65.5 });
  Object.assign(game.player, carStances(car)[1]);
  quickInteract(game);
  interact(game, car, 'car-enter');
  interact(game, car, 'car-start');

  const start = { x: car.x, y: car.y, angle: car.angle };
  advance(game, 0.4, { x: 1, y: 0 });
  assert.equal(distance(start, car), 0);
  assert.equal(car.angle, start.angle);

  advance(game, 0.35, { ...gas, x: 1 });
  assert.ok(car.y > start.y);
  assert.ok(car.x < start.x && start.x - car.x < car.y - start.y);
  assert.ok(car.angle > start.angle && car.angle - start.angle < Math.PI / 4);
  const angle = car.angle;
  advance(game, 0.35, { ...gas, x: 1 });
  assert.ok(car.angle > angle && car.angle - start.angle < Math.PI / 2);

  const corner = carPoint(car, 0.4, 0.8);
  const beyond = carPoint(car, 0.82, 0);
  assert.ok(game.blocked(corner.x, corner.y));
  assert.equal(game.blocked(beyond.x, beyond.y), false);

  const beforeBrake = car.angle;
  const forwardSpeed = car.speed;
  advance(game, 0.2, reverse);
  assert.ok(car.speed > 0 && car.speed < forwardSpeed);
  advance(game, 0.3, reverse);
  assert.ok(car.speed < 0);
  assert.equal(car.angle, beforeBrake);
  advance(game, 0.4, { ...reverse, x: 1 });
  assert.ok(car.angle < beforeBrake);
});

test('заражённые ломают машину до того, как могут ранить человека в салоне', () => {
  for (const state of [{}, { glassOpen: true }, { glassBroken: true }, { doorOpen: true }]) {
    const { game, zombie, unlocked: car } = play();
    Object.assign(game.player, carStances(car)[1]);
    quickInteract(game);
    interact(game, car, 'car-enter');
    interact(game, car, 'car-start');
    Object.assign(car, state);
    Object.assign(zombie, carStances(car)[1]);
    game.zombies = [zombie];

    advance(game, 3.5);
    assert.equal(car.durability, 40);
    if (!state.glassOpen && !state.doorOpen) assert.equal(car.glassBroken, true);
    assert.equal(game.player.health, 100);
    assert.equal(game.player.wounds.length, 0);

    advance(game, 3.2);
    assert.equal(car.durability, 0);
    assert.equal(car.running, false);
    assert.equal(game.player.health, 100);
    assert.equal(carCommands(game, car).find(({ id }) => id === 'car-start').disabled, true);

    quickInteract(game);
    assert.equal(car.running, false);
    const before = { x: car.x, y: car.y };
    advance(game, 1.7, gas);
    assert.equal(distance(before, car), 0);
    assert.ok(game.player.health < 100);
    assert.equal(game.player.wounds.length, 1);
    interact(game, car, 'car-exit');
    assert.equal(game.vehicle, null);
  }
});

test('седан у медпункта отъезжает задним ходом после контакта со стеной в повороте', () => {
  const { game, locked: car } = play();
  Object.assign(game.player, carStances(car)[1]);
  quickInteract(game, 'F');
  quickInteract(game);
  quickInteract(game);

  advance(game, 1.8, { ...gas, x: -1 });
  assert.equal(car.speed, 0);
  const contact = { x: car.x, y: car.y };
  advance(game, 0.6, reverse);

  assert.ok(car.y < contact.y - 0.2);
  assert.ok(distance(car, contact) > 0.35);
  assert.equal(game.player.y, car.y);
});

test('пикап у склада может отъехать сразу после запуска', () => {
  const { game } = play();
  const pickup = game.vehicles[2];
  const stance = carStances(pickup).find(({ x, y }) => !game.blocked(x, y));
  assert.ok(stance);
  Object.assign(game.player, stance);
  quickInteract(game, 'F');
  quickInteract(game);
  quickInteract(game);
  assert.equal(game.vehicle, pickup);
  assert.equal(pickup.running, true);

  const parked = { x: pickup.x, y: pickup.y };
  advance(game, 0.5, reverse);
  assert.ok(distance(parked, pickup) > 0.4);
});
