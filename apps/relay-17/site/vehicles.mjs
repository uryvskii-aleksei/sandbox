import { distance } from './navigation.mjs';
import { blocked, parkedCars, visible } from './world.mjs';

const models = [
  { body: 'sedan', name: 'Седан' },
  { body: 'wagon', name: 'Универсал' },
  { body: 'pickup', name: 'Пикап' },
];

export function makeVehicles() {
  return parkedCars.map((spec, index) => ({
    ...spec,
    ...models[index % models.length],
    angle: Math.PI / 2,
    curvature: 0,
    speed: 0,
    durability: 100,
    locked: index % 3 !== 1,
    doorOpen: false,
    glassBroken: false,
    glassOpen: false,
    glassHits: 0,
    running: false,
    moving: false,
    bump: 0,
    nextNoise: 0,
  }));
}

export function carHeading(angle) {
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

export function carPoint(car, side, ahead, heading = carHeading(car.angle)) {
  return {
    x: car.x + side * heading.y + ahead * heading.x,
    y: car.y - side * heading.x + ahead * heading.y,
  };
}

function carOffset(car, x, y) {
  const heading = carHeading(car.angle);
  const dx = x - car.x;
  const dy = y - car.y;
  return {
    side: Math.abs(dx * heading.y - dy * heading.x) - car.solid[0] / 2,
    ahead: Math.abs(dx * heading.x + dy * heading.y) - car.solid[1] / 2,
  };
}

export function carDistance(car, { x, y }) {
  const { side, ahead } = carOffset(car, x, y);
  return Math.hypot(Math.max(0, side), Math.max(0, ahead));
}

export function worldCollision(vehicles, terrainBlocks = blocked) {
  return (x, y, radius = 0.2, except) =>
    terrainBlocks(x, y, radius) ||
    vehicles.some((car) => {
      const reach = 1.1 + radius * Math.SQRT2;
      if (car === except || Math.abs(x - car.x) > reach || Math.abs(y - car.y) > reach)
        return false;
      const { side, ahead } = carOffset(car, x, y);
      return side < radius && ahead < radius;
    });
}

export function carStances(car) {
  const [width, length] = car.solid;
  const side = width / 2 + 0.38;
  const ahead = length / 2 + 0.38;
  const heading = carHeading(car.angle);
  return [
    carPoint(car, -side, 0, heading),
    carPoint(car, side, 0, heading),
    carPoint(car, 0, -ahead, heading),
    carPoint(car, 0, ahead, heading),
  ];
}

export function canUseCar(player, car, obstacle) {
  return carStances(car).some(
    (stand) =>
      distance(player, stand) <= 0.7 &&
      !obstacle(stand.x, stand.y) &&
      visible(player, stand, 0, obstacle),
  );
}

export function carCommands(game, car) {
  if (game.vehicle === car) {
    const actions = [
      !car.durability
        ? { id: 'car-start', label: 'Двигатель сломан', disabled: true }
        : car.running
          ? { id: 'car-stop', label: 'Заглушить двигатель' }
          : { id: 'car-start', label: 'Завести двигатель' },
      car.doorOpen
        ? { id: 'car-close', label: 'Закрыть дверцу' }
        : { id: 'car-open', label: 'Открыть дверцу' },
    ];
    if (!car.glassBroken) {
      actions.push(
        car.glassOpen
          ? { id: 'car-window-close', label: 'Поднять стекло' }
          : { id: 'car-window-open', label: 'Опустить стекло' },
      );
    }
    actions.push({ id: 'car-exit', label: 'Выйти из машины' });
    return actions;
  }

  const actions = [];
  if (car.doorOpen) {
    actions.push({ id: 'car-enter', label: 'Сесть в машину' });
    actions.push({ id: 'car-close', label: 'Закрыть дверцу' });
  } else if (car.glassBroken || car.glassOpen) {
    actions.push({ id: 'car-enter', label: 'Забраться в салон' });
    actions.push({ id: 'car-open', label: 'Открыть дверцу' });
  } else {
    actions.push({ id: 'car-open', label: 'Попробовать открыть дверцу' });
  }
  if (!car.glassBroken && !car.glassOpen)
    actions.push({ id: 'car-break', label: 'Разбить стекло' });
  return actions;
}

function carFits(game, car, position, angle) {
  const [width, length] = car.solid;
  const cols = Math.ceil(width / 0.28);
  const rows = Math.ceil(length / 0.28);
  const heading = carHeading(angle);
  for (let row = 0; row <= rows; row++) {
    const ahead = length * (row / rows - 0.5);
    for (let col = 0; col <= cols; col++) {
      const side = width * (col / cols - 0.5);
      const { x, y } = carPoint(position, side, ahead, heading);
      if (game.blocked(x, y, 0.14, car)) return false;
    }
  }
  return true;
}

function advanceCar(game, car, travel, curvature) {
  const turn = travel * curvature;
  const angle = car.angle + turn;
  const heading = carHeading(car.angle + turn / 2);
  const position = { x: car.x + heading.x * travel, y: car.y + heading.y * travel };
  if (!carFits(game, car, position, angle)) return false;

  car.x = position.x;
  car.y = position.y;
  car.angle = Math.atan2(Math.sin(angle), Math.cos(angle));
  car.curvature = curvature;
  car.moving = true;
  return true;
}

export function drive(game, input, delta) {
  const car = game.vehicle;
  car.moving = false;
  car.bump = Math.max(0, car.bump - delta);
  if (!car.running || !car.durability || delta <= 0) return null;

  const throttle = -Math.sign(input.y);
  const steering = Math.max(-1, Math.min(1, input.x));
  const targetSpeed = throttle * (throttle < 0 ? 2.8 : car.bump ? 4.7 : 6.9);
  let struck = null;

  // Малые шаги проверяют кузов и заражённых вдоль всей дуги поворота.
  const steps = Math.ceil(delta * 48);
  const dt = delta / steps;
  for (let step = 0; step < steps; step++) {
    const previousSpeed = car.speed;
    const braking = throttle && previousSpeed * throttle < 0;
    const goal = braking ? 0 : targetSpeed;
    const rate = braking ? 11 : throttle ? 7 : 3.5;
    car.speed += Math.max(-rate * dt, Math.min(rate * dt, goal - previousSpeed));
    const travel = ((previousSpeed + car.speed) / 2) * dt;
    if (!travel) continue;

    const radius = 2.1 + Math.abs(car.speed) * 0.18;
    const curvature = steering / radius;
    const lastCurvature = car.curvature;
    // У стены можно выпрямить колёса или отъехать по последней свободной дуге.
    const moved =
      advanceCar(game, car, travel, curvature) ||
      (curvature && advanceCar(game, car, travel, 0)) ||
      (lastCurvature &&
        lastCurvature !== curvature &&
        advanceCar(game, car, travel, lastCurvature));
    if (!moved) {
      car.speed = 0;
      break;
    }

    for (const zombie of game.zombies) {
      if (
        zombie.health &&
        Math.abs(car.x - zombie.x) < 1.25 &&
        Math.abs(car.y - zombie.y) < 1.25 &&
        carDistance(car, zombie) <= 0.13
      ) {
        (struck ??= new Set()).add(zombie);
      }
    }
  }
  if (struck) {
    car.bump = 0.24;
    car.speed *= 0.72;
  }
  return struck;
}
