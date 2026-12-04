export const items = {
  water: {
    label: 'Вода',
    action: 'Выпить воду',
    effects: { water: 38 },
    description: 'Восстанавливает 38 единиц воды.',
  },
  food: {
    label: 'Консервы',
    action: 'Съесть консервы',
    effects: { food: 36 },
    description: 'Восстанавливают 36 единиц сытости.',
  },
  bottle: {
    label: 'Пустая бутылка',
    color: '#809f9a',
    description: 'Наполните её у реки или соберите дождевую воду под открытым небом.',
  },
  untreatedWater: {
    label: 'Некипячёная вода',
    color: '#7d9779',
    description: 'Её можно вскипятить на костре.',
  },
  rawMeat: {
    label: 'Сырое мясо',
    color: '#b17969',
    description: 'Пожарьте мясо на костре.',
  },
  cookedMeat: {
    label: 'Жареное мясо',
    color: '#b48759',
    action: 'Съесть жареное мясо',
    effects: { food: 49 },
    description: 'Восстанавливает 49 единиц сытости.',
  },
  lighter: {
    label: 'Зажигалка',
    color: '#ba7056',
    description: 'Разжигает костёр на открытом воздухе. Для топлива нужны доски или бревно.',
  },
  med: {
    label: 'Бинт',
    action: 'Использовать бинт',
    effects: { health: 39 },
    medical: true,
    description: 'Останавливает кровотечение и восстанавливает до 39 единиц здоровья.',
  },
  bar: {
    label: 'Энергобатончик',
    action: 'Съесть батончик',
    effects: { food: 16, stamina: 34 },
    description: 'Восстанавливает 16 единиц сытости и 34 единицы выносливости.',
  },
  medkit: {
    label: 'Аптечка',
    action: 'Оказать первую помощь',
    effects: { health: 65 },
    medical: true,
    description: 'Останавливает кровотечение и восстанавливает до 65 единиц здоровья.',
  },
  flashlight: { label: 'Фонарь', gear: true, description: 'Освещает путь в направлении взгляда.' },
  gloves: {
    label: 'Перчатки',
    gear: true,
    description: 'Защищают от порезов при перелезании через разбитые окна.',
  },
  sticks: { label: 'Хворост', description: 'Пучок сухих веток. Быстро сгорает в костре.' },
  boards: { label: 'Доски', description: 'Закрепите молотком и гвоздями на двери или окне.' },
  axe: {
    label: 'Топор',
    color: '#a27857',
    melee: { power: 1.8, range: 1.55, cost: 20, noise: 10 },
    description: 'Рубит деревья и ломает закрытые или заколоченные двери.',
  },
  hammer: {
    label: 'Молоток',
    color: '#b88e64',
    description: 'Нужен для баррикад и улучшения биты.',
  },
  nails: {
    label: 'Гвозди',
    color: '#a7aaa0',
    description: 'Расходуются при укреплении проёмов и улучшении биты.',
  },
  bat: {
    label: 'Бита',
    color: '#bc9465',
    melee: { power: 1.45, range: 1.7, cost: 16, noise: 8 },
    description: 'Достаёт дальше кулаков. Улучшается молотком и гвоздями через меню.',
  },
  spikedBat: {
    label: 'Бита с гвоздями',
    color: '#bd9168',
    melee: { power: 2.2, range: 1.7, cost: 18, noise: 8 },
    description: 'Наносит больше урона, чем обычная бита.',
  },
  baton: {
    label: 'Дубинка',
    color: '#596269',
    melee: { power: 1.6, range: 1.45, cost: 13, noise: 7 },
    description: 'Табельная дубинка дежурного.',
  },
  firecoat: {
    insulation: 0.57,
    waterproof: 0.62,
    label: 'Куртка пожарного',
    slot: 'coat',
    protection: 0.33,
    color: '#aa8956',
  },
  machete: {
    label: 'Мачете',
    color: '#9fa38d',
    melee: { power: 2.1, range: 1.55, cost: 18, noise: 7 },
    description: 'Оружие ближнего боя.',
  },
  huntingBow: {
    label: 'Охотничий лук',
    color: '#b58a57',
    ranged: { range: 6.5, cost: 10, power: 2.4 },
    description: 'Тратит стрелу за выстрел. Пробел стреляет по ближайшему видимому зомби.',
  },
  arrows: {
    label: 'Стрелы',
    color: '#a59a6d',
    description: 'Боеприпасы для охотничьего лука.',
  },
  saw: { label: 'Пила', color: '#a5a28b', description: 'Превращает бревно в три доски.' },
  log: {
    label: 'Бревно',
    color: '#926b48',
    description: 'Распилите его на доски пилой через меню.',
  },
  crowbar: {
    label: 'Лом',
    color: '#a76b56',
    melee: { power: 1.35, range: 1.55, cost: 15, noise: 8 },
    description: 'Вскрывает запертые двери и позволяет снять доски с баррикад.',
  },
  antiseptic: {
    label: 'Антисептик',
    description: 'Обработайте открытую рану в карточке персонажа перед перевязкой.',
  },
  satchel: { label: 'Полевой рюкзак', slot: 'pack', capacity: 14, color: '#3d5147' },
  daypack: { label: 'Городской рюкзак', slot: 'pack', capacity: 9, color: '#644847' },
  hikingpack: { label: 'Походный рюкзак', slot: 'pack', capacity: 23, color: '#566641' },
  scoutcoat: {
    insulation: 0.21,
    waterproof: 0.18,
    label: 'Полевая куртка',
    slot: 'coat',
    protection: 0.1,
    color: '#9f7852',
  },
  workcoat: {
    insulation: 0.42,
    waterproof: 0.25,
    label: 'Рабочая куртка',
    slot: 'coat',
    protection: 0.25,
    color: '#53686b',
  },
  raincoat: {
    insulation: 0.12,
    waterproof: 0.92,
    label: 'Дождевик',
    slot: 'coat',
    protection: 0.05,
    color: '#a38b4c',
  },
  alarm: {
    label: 'Будильник',
    action: 'Поставить будильник',
    description: 'Поставьте на землю. Через пять секунд звон привлечёт заражённых.',
  },
};

export const recipes = {
  bat: {
    label: 'Усилить биту гвоздями',
    tool: 'hammer',
    extra: 'nails',
    result: 'spikedBat',
    count: 1,
  },
  log: { label: 'Распилить бревно', tool: 'saw', result: 'boards', count: 3 },
  boards: { label: 'Сделать стрелы', tool: 'saw', result: 'arrows', count: 2 },
};

export function bagUsed(game) {
  return Object.values(game.inventory).reduce((total, count) => total + count, 0);
}

export function bagCapacity(game) {
  return items[game.equipment.pack].capacity;
}

export function itemDescription(key) {
  const item = items[key];
  if (item.capacity) return `Вместимость ${item.capacity} предметов.`;
  if (item.slot === 'coat')
    return `Защита от укусов туловища и рук ${Math.round(item.protection * 100)}%. Утепление ${Math.round(item.insulation * 100)}%, защита от дождя ${Math.round(item.waterproof * 100)}%.`;
  return item.description;
}

export function itemAction(game, key) {
  if (items[key]?.melee || items[key]?.ranged)
    return game.equipment.weapon === key ? 'Убрать из рук' : 'Взять в руки';
  if (items[key]?.slot) return items[key].slot === 'pack' ? 'Сменить рюкзак' : 'Надеть';

  if (key === 'flashlight')
    return game.equipment.flashlight ? 'Выключить фонарь' : 'Включить фонарь';
  if (key === 'gloves') return game.equipment.gloves ? 'Снять перчатки' : 'Надеть перчатки';
  return items[key]?.action;
}

export function craftBlock(game, key) {
  const recipe = recipes[key];
  if (!recipe || !game.inventory[key]) return 'Нет материала';
  if (game.vehicle) return 'Сначала выйдите из машины';
  if (!game.inventory[recipe.tool] || (recipe.extra && !game.inventory[recipe.extra]))
    return recipe.extra ? 'Нужны молоток и гвозди' : 'Нужна пила';
  if (bagUsed(game) - 1 - Number(Boolean(recipe.extra)) + recipe.count > bagCapacity(game))
    return 'Нужно место в рюкзаке';
  return '';
}

export function itemCommands(game, key) {
  if (!game.inventory[key]) return [];
  const commands = [];
  const action = itemAction(game, key);
  if (action)
    commands.push({
      id: 'item-use',
      label: action,
      disabled: Boolean(game.vehicle && (items[key].melee || items[key].ranged)),
    });
  if (recipes[key]) {
    const reason = craftBlock(game, key);
    commands.push({
      id: 'item-craft',
      label: reason ? `${recipes[key].label} · ${reason.toLowerCase()}` : recipes[key].label,
      disabled: Boolean(reason),
    });
  }
  commands.push({ id: 'item-inspect', label: 'Осмотреть' });
  if (!game.vehicle) commands.push({ id: 'item-drop', label: 'Положить на землю' });
  return commands;
}

export function pickup(key, x, y) {
  return { kind: 'pickup', key, x, y, name: items[key].label };
}
