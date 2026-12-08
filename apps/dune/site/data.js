export const houses = {
  atreides: {
    name: 'Атрейдесы',
    gen: 'Атрейдесов',
    color: '#80b9ed',
    origin: 'Каладан',
    special: 'Звуковой танк',
    power: 'Фримены',
    desc: 'Союз с фрименами и звуковое оружие.',
    emblem: 0,
  },
  ordos: {
    name: 'Ордосы',
    gen: 'Ордосов',
    color: '#96cb88',
    origin: 'Драконис IV',
    special: 'Девиатор',
    power: 'Диверсант',
    desc: 'Скорость, диверсии и контроль техники.',
    emblem: 1,
  },
  harkonnen: {
    name: 'Харконнены',
    gen: 'Харконненов',
    color: '#ed8b77',
    origin: 'Гьеди Прайм',
    special: 'Опустошитель',
    power: 'Рука смерти',
    desc: 'Тяжёлая броня и ракетные удары.',
    emblem: 2,
  },
};
export const classicHouses = Object.keys(houses);
Object.assign(houses, {
  corrino: {
    name: 'Коррино',
    gen: 'Коррино',
    origin: 'Кайтайн',
    color: '#cf9dda',
    emblem: 3,
    special: 'Имперский танк',
    power: 'Десант сардаукаров',
    desc: 'Бронированная гвардия и имперский десант.',
  },
  ecaz: {
    name: 'Эказ',
    gen: 'Эказ',
    origin: 'Эказ',
    color: '#f1b464',
    emblem: 4,
    special: 'Кавалер',
    power: 'Полевой лазарет',
    desc: 'Быстрая кавалерия и полевой ремонт отрядов.',
  },
  vernius: {
    name: 'Верниус',
    gen: 'Верниус',
    origin: 'Икс',
    color: '#50cfc6',
    emblem: 5,
    special: 'Иксианский дрон',
    power: 'Орбитальная разведка',
    desc: 'Боевые дроны и глубокая разведка.',
  },
});
export const houseOrder = Object.keys(houses);
export const campaignHouses = houseOrder;
export const campaigns = {
  atreides: {
    name: 'Союз пустыни',
    brief: 'Закрепитесь в бассейне Хагга и вместе с фрименами откройте путь к Арракину.',
  },
  ordos: {
    name: 'Зелёная сделка',
    brief: 'Оплатите экспедицию пряностью и отнимите у соперников контроль над рынком.',
  },
  harkonnen: {
    name: 'Железная хватка',
    brief: 'Разверните тяжёлую промышленность и сломите оборону императорской столицы.',
  },
  corrino: {
    name: 'Императорский штандарт',
    brief: 'Восстановите поставки ко двору и отбейте Арракин у Харконненов.',
    titles: [
      'Имперская десятина',
      'Караван Кайтайна',
      'Высадка гвардии',
      'Стена наместника',
      'Патруль сардаукаров',
      'Мятеж в гарнизоне',
      'Оружие трона',
      'Сбор легионов',
      'Возвращение штандарта',
    ],
  },
  ecaz: {
    name: 'Сады под песком',
    brief:
      'Обеспечьте колонию водой и пряностью. Проведите кавалеров через скальные острова к столице.',
    titles: [
      'Зерно колонии',
      'Первые караваны',
      'Каменный сад',
      'Караул оазиса',
      'Дорога кавалеров',
      'Застава на плато',
      'Полевой лазарет',
      'Союз хранителей',
      'Цветок Арракина',
    ],
  },
  vernius: {
    name: 'Экспедиция Икса',
    brief: 'Восстановите исследовательские станции и проведите машины Икса через пряный пояс.',
    titles: [
      'Опытная скважина',
      'Цена экспедиции',
      'Горизонт радара',
      'Опытный полигон',
      'За линией скал',
      'Осадная машина',
      'Сигнал с Икса',
      'Последняя передача',
      'Звезда над Арракином',
    ],
  },
};
export const missionName = (house, level) =>
  campaigns[house]?.titles?.[level - 1] ?? missions[level - 1][0];
export const allied = (s, a, b) => a === b || Boolean(s.teams?.[a] && s.teams[a] === s.teams[b]);
export const canScout = (kind) => kind === 'trike' || kind === 'quad';
export const emperor = 'corrino';
// Вторая экспедиция того же дома — отдельная сторона со своим бюджетом и приказами.
const expeditionColors = {
  atreides: '#4563df',
  ordos: '#c9df50',
  harkonnen: '#b9365b',
  corrino: '#945ce2',
  ecaz: '#dc782a',
  vernius: '#4a947d',
};
export const baseHouse = (side) => side.split('-')[0];
export function validSide(side) {
  if (typeof side !== 'string') return false;
  const [house, number, ...extra] = side.split('-');
  return (
    houseOrder.includes(house) &&
    !extra.length &&
    (number === undefined || /^(?:[2-9]|1[0-2])$/.test(number))
  );
}
export function sideColor(side) {
  const [house, number] = side.split('-');
  if (!number) return houses[house].color;
  if (number === '2') return expeditionColors[house];
  const hue = (Number(number) * 137 + houseOrder.indexOf(house) * 51) % 360;
  return (
    '#' +
    [0, 8, 4]
      .map((offset) => {
        const k = (offset + hue / 30) % 12;
        return Math.round(255 * (0.56 - 0.32 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}
const numerals = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const sideName = (side) =>
  houses[baseHouse(side)].name +
  (side.includes('-') ? ' ' + numerals[Number(side.split('-')[1])] : '');
export function assignSides(player, rivals) {
  const counts = new Map([[player, 1]]);
  return rivals.map((h) => {
    const n = (counts.get(h) ?? 0) + 1;
    counts.set(h, n);
    return n === 1 ? h : h + '-' + n;
  });
}
export const missions = [
  ['Первый урожай', 'Скальная гряда', 1000, 1000],
  ['Цена пряности', 'Бассейн Хагга', 1200, 2700],
  ['Линия фронта', 'Медный перевал', 1500, 0],
  ['Каменный щит', 'Стена Барьера', 1500, 0],
  ['Зубы пустыни', 'Красная впадина', 1600, 0],
  ['Осада', 'Разлом Арса', 1700, 0],
  ['Машины Икса', 'Плато Габб', 1800, 0],
  ['Великие дома', 'Имперский тракт', 2000, 0],
  ['Трон Арракиса', 'Арракин', 2200, 0],
];
function structure(name, sprite, cost, level, w, h, hp, time, needs, power = 0) {
  return {
    name,
    sprite,
    cost,
    level,
    w,
    h,
    hp,
    time,
    needs,
    power,
    producer: 'yard',
    building: true,
  };
}
function unit(name, sprite, cost, level, hp, time, speed, range, damage, cycle, producer) {
  return { name, sprite, cost, level, hp, time, speed, range, damage, cycle, producer, w: 1, h: 1 };
}
export const types = {
  yard: structure('Строительный двор', 0, 0, 1, 2, 2, 500, 0, null, 0),
  slab: structure('Бетонная плита', -1, 5, 1, 1, 1, 1, 0.7, null),
  wind: structure('Ветроловушка', 1, 300, 1, 2, 2, 200, 7, null, -100),
  refinery: structure('Завод пряности', 2, 400, 1, 3, 2, 450, 10, 'wind', 30),
  slab4: structure('Большая плита', -1, 20, 4, 2, 2, 1, 1.5, null),
  repairBay: structure('Ремонтный цех', 17, 700, 5, 3, 2, 400, 9, 'heavy', 20),
  airfield: structure('Авиазавод', 18, 500, 5, 3, 2, 400, 10, 'radar', 35),
  starport: structure('Космопорт', 16, 500, 6, 3, 3, 500, 12, 'refinery', 50),
  silo: structure('Хранилище', 3, 150, 2, 2, 2, 200, 5, 'refinery', 5),
  barracks: structure('Казармы', 4, 300, 2, 2, 2, 300, 6, 'wind', 10),
  light: structure('Лёгкая фабрика', 5, 400, 2, 2, 2, 350, 8, 'refinery', 20),
  radar: structure('Радарный пост', 6, 400, 2, 2, 2, 300, 7, 'wind', 30),
  heavy: structure('Тяжёлая фабрика', 20, 600, 3, 3, 2, 500, 11, 'light', 35),
  turret: structure('Орудийная башня', 7, 200, 4, 1, 1, 230, 6, 'radar', 10),
  wall: structure('Защитная стена', 31, 50, 4, 1, 1, 350, 2, 'radar'),
  rocketTurret: structure('Ракетная башня', 21, 350, 6, 1, 1, 330, 8, 'radar', 25),
  research: structure('Центр Икса', 19, 500, 7, 2, 2, 400, 10, 'heavy', 35),
  palace: structure('Дворец', 14, 999, 8, 3, 3, 800, 14, 'research', 80),
  infantry: unit('Пехота', 12, 60, 2, 75, 3, 1.25, 2.8, 9, 1.4, 'barracks'),
  trike: unit('Трайк', 9, 150, 2, 105, 4, 2.7, 3.2, 12, 1.25, 'light'),
  tank: unit('Боевой танк', 10, 300, 3, 260, 7, 1.45, 4, 31, 2, 'heavy'),
  siege: unit('Осадный танк', 11, 600, 5, 390, 9, 1.08, 4.8, 52, 2.4, 'heavy'),
  launcher: unit('Ракетная установка', 13, 450, 6, 165, 8, 1.5, 6.8, 46, 2.8, 'heavy'),
  special: unit('Особая машина', 10, 700, 7, 340, 10, 1.5, 5, 48, 2, 'heavy'),
  quad: unit('Квад', 22, 200, 3, 155, 5, 2.05, 3.2, 18, 1.4, 'light'),
  mcv: unit('МСЦ', 23, 900, 5, 270, 10, 1.05, 0, 0, 1, 'heavy'),
  troopers: unit('Ракетчики', 30, 120, 3, 100, 5, 1.05, 3.7, 20, 2, 'barracks'),
  ornithopter: unit('Орнитоптер', 25, 600, 7, 180, 9, 3.4, 4.7, 23, 1.7, 'airfield'),
  carryall: unit('Транспортник', 24, 800, 5, 290, 10, 2.8, 0, 0, 1, 'airfield'),
  saboteur: unit('Диверсант', 29, 0, 8, 65, 1, 2, 1, 650, 3, null),
  harvester: unit('Харвестер', 8, 300, 3, 300, 9, 1.55, 0, 0, 1, 'heavy'),
};
export const nameOf = (kind, house) =>
  kind === 'special'
    ? houses[baseHouse(house)].special
    : kind === 'trike' && baseHouse(house) === 'ordos'
      ? 'Рейдер'
      : types[kind].name;
export const pavement = (k) => k === 'slab' || k === 'slab4';
export const flying = (k) => k === 'ornithopter' || k === 'carryall';
export const foot = (k) => ['infantry', 'troopers', 'saboteur'].includes(k);
export function stats(kind, house) {
  if (kind === 'trike' && house === 'ordos') return { ...types.trike, speed: 3.3 };
  if (kind !== 'special') return types[kind];
  house = baseHouse(house);
  const extra =
    house === 'atreides'
      ? { range: 6.3, sprite: 26 }
      : house === 'ordos'
        ? { damage: 8, speed: 2.2, sprite: 28 }
        : house === 'ecaz'
          ? { speed: 2.55, range: 4.8, damage: 37, sprite: 22 }
          : house === 'vernius'
            ? { speed: 2.25, range: 6.8, damage: 32, hp: 215, sprite: 13 }
            : house === 'corrino'
              ? { speed: 1.15, range: 5.2, damage: 62, hp: 485, sprite: 11 }
              : { damage: 75, hp: 540, speed: 0.95, sprite: 27 };
  return { ...types.special, ...extra };
}
export function objective(level) {
  const quota = missions[level - 1][3];
  return quota
    ? level === 1
      ? 'Постройте завод и накопите 1 000 кредитов.'
      : 'Накопите 2 700 кредитов или уничтожьте базу противника.'
    : 'Уничтожьте все вражеские базы в секторе.';
}
