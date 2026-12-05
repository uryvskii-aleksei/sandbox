export const items = {
  water: {
    label: 'Кипячёная вода',
    action: 'Выпить кипячёную воду',
    effects: { water: 38 },
    description: 'Утоляет жажду. После питья в рюкзаке остаётся пустая бутылка.',
  },
  food: {
    shelfDays: 24,
    label: 'Консервы',
    action: 'Съесть консервы',
    effects: { food: 36 },
    description: 'Восстанавливают 36 единиц сытости.',
  },
  bottle: {
    label: 'Пустая бутылка',
    action: 'Наполнить бутылку',
    description: 'Наполните её у реки или соберите дождевую воду под открытым небом.',
  },
  untreatedWater: {
    label: 'Некипячёная вода',
    action: 'Прокипятить у огня',
    effects: { water: 38 },
    poisonChance: 0.25,
    description: 'Можно выпить сразу с риском отравления или прокипятить у огня.',
  },
  rawMeat: {
    shelfDays: 1,
    label: 'Сырое мясо',
    color: '#b17969',
    description: 'Пожарьте мясо на костре.',
  },
  cookedMeat: {
    shelfDays: 2,
    label: 'Жареное мясо',
    color: '#b48759',
    action: 'Съесть жареное мясо',
    effects: { food: 49 },
    description: 'Восстанавливает 49 единиц сытости.',
  },
  bedroll: {
    label: 'Спальник',
    action: 'Разложить спальник',
    color: '#89976e',
    description: 'Разложите на свободной земле или через меню костра. Нажмите E, чтобы лечь.',
  },
  rags: {
    label: 'Тряпки',
    color: '#bbab90',
    description: 'Из двух тряпок можно сделать один бинт.',
  },
  radio: {
    label: 'Радиоприёмник',
    action: 'Послушать сводку',
    description: 'Прогноз погоды и время отключения сети в ближайшем районе.',
  },
  sweater: {
    label: 'Шерстяной свитер',
    slot: 'under',
    insulation: 0.35,
    color: '#8b6d54',
    description: 'Надевается под куртку и удерживает тепло.',
  },
  shirt: {
    label: 'Рубашка',
    slot: 'under',
    insulation: 0,
    color: '#8c8172',
    description: 'Лёгкий нижний слой.',
  },
  noCoat: {
    label: 'Без куртки',
    slot: 'coat',
    insulation: 0,
    waterproof: 0,
    protection: 0,
    color: '#877462',
  },
  pot: { label: 'Походный котелок', description: 'Наберите снег через меню заснеженной земли.' },
  snowPot: { label: 'Котелок со снегом', description: 'Поставьте у огня, чтобы растопить снег.' },
  meltPot: { label: 'Котелок талой воды', description: 'Прокипятите у огня.' },
  boiledPot: {
    label: 'Котелок кипячёной воды',
    action: 'Перелить в бутылку',
    description: 'Нужна пустая бутылка.',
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
  apple: {
    label: 'Яблоко',
    action: 'Съесть яблоко',
    shelfDays: 3,
    effects: { food: 14, water: 8 },
    color: '#ac785e',
    description: 'Утоляет небольшой голод и жажду.',
  },
  oatBar: {
    label: 'Овсяный батончик',
    action: 'Съесть овсяный батончик',
    shelfDays: 8,
    effects: { food: 25, stamina: 12 },
    color: '#c8a16e',
    description: 'Сытный батончик с овсяными хлопьями.',
  },
  berryBar: {
    label: 'Ягодный батончик',
    action: 'Съесть ягодный батончик',
    shelfDays: 5,
    effects: { food: 18, water: 5, stamina: 22 },
    color: '#ac7481',
    description: 'Фруктовый батончик немного восполняет запас воды.',
  },
  charcoal: {
    label: 'Таблетки от отравления',
    action: 'Лечить пищевое отравление',
    color: '#b9b5a2',
    description: 'Снимают пищевое отравление.',
  },
  bar: {
    shelfDays: 12,
    label: 'Энергобатончик',
    action: 'Съесть батончик',
    effects: { food: 16, stamina: 34 },
    description: 'Восстанавливает 16 единиц сытости и 34 единицы выносливости.',
  },
  sterileBandage: {
    label: 'Стерильный бинт',
    action: 'Наложить стерильный бинт',
    effects: { health: 39 },
    color: '#c4ded5',
    description:
      'Останавливает кровотечение и защищает от нового воспаления, пока повязка на месте.',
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
    melee: { power: 1.8, range: 1.55, cost: 10, noise: 10 },
    description: 'Рубит деревья и ломает закрытые или заколоченные двери.',
  },
  hammer: {
    label: 'Молоток',
    melee: { range: 1.25, power: 1.4, cost: 6, noise: 7 },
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
    melee: { power: 1.45, range: 1.7, cost: 8, noise: 8 },
    description: 'Достаёт дальше кулаков. Улучшается молотком и гвоздями через меню.',
  },
  spikedBat: {
    label: 'Бита с гвоздями',
    color: '#bd9168',
    melee: { power: 2.2, range: 1.7, cost: 9, noise: 8 },
    description: 'Наносит больше урона, чем обычная бита.',
  },
  baton: {
    label: 'Дубинка',
    color: '#596269',
    melee: { power: 1.6, range: 1.45, cost: 6.5, noise: 7 },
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
    melee: { power: 2.1, range: 1.55, cost: 9, noise: 7 },
    description: 'Оружие ближнего боя.',
  },
  huntingBow: {
    label: 'Охотничий лук',
    color: '#b58a57',
    ranged: { range: 6.5, cost: 5, power: 2.4, ammo: 'arrows', cooldown: 0.55 },
    description: 'Тратит стрелу за выстрел. Пробел стреляет по ближайшему видимому зомби.',
  },
  pistol: {
    label: 'Пистолет',
    color: '#8b9899',
    ranged: { ammo: 'pistolAmmo', range: 8, cost: 2, power: 2.4, cooldown: 0.4, noise: 16 },
    description: 'Одиночный выстрел. Нужны пистолетные патроны.',
  },
  shotgun: {
    label: 'Ружьё',
    color: '#967c60',
    ranged: { ammo: 'shells', range: 5, cost: 4.5, power: 4.8, cooldown: 0.95, noise: 22 },
    description: 'Сильный выстрел на короткой дистанции. Нужны патроны для ружья.',
  },
  rifle: {
    label: 'Автомат',
    color: '#7e896d',
    ranged: {
      ammo: 'rifleAmmo',
      range: 10,
      cost: 3.5,
      power: 1.7,
      burst: 3,
      cooldown: 0.7,
      noise: 24,
    },
    description: 'За одно нажатие стреляет очередью до трёх патронов.',
  },
  pistolAmmo: {
    label: 'Пистолетные патроны',
    color: '#bfac79',
    description: 'Боезапас пистолета.',
  },
  shells: { label: 'Патроны для ружья', color: '#ab725b', description: 'Боезапас ружья.' },
  rifleAmmo: { label: 'Патроны для автомата', color: '#ac9a63', description: 'Боезапас автомата.' },
  arrows: {
    label: 'Стрелы',
    color: '#a59a6d',
    description: 'Боеприпасы для охотничьего лука.',
  },
  saw: {
    label: 'Пила',
    melee: { range: 1.35, power: 1.25, cost: 7.5, noise: 6 },
    color: '#a5a28b',
    description: 'Превращает бревно в три доски.',
  },
  log: {
    label: 'Бревно',
    color: '#926b48',
    description: 'Распилите его на доски пилой через меню.',
  },
  crowbar: {
    label: 'Лом',
    color: '#a76b56',
    melee: { power: 1.35, range: 1.55, cost: 7.5, noise: 8 },
    description: 'Вскрывает запертые двери и позволяет снять доски с баррикад.',
  },
  antiseptic: {
    label: 'Антисептик',
    description: 'Обработайте открытую рану в карточке персонажа перед перевязкой.',
  },
  satchel: { label: 'Полевой рюкзак', slot: 'pack', capacity: 28, color: '#3d5147' },
  daypack: { label: 'Городской рюкзак', slot: 'pack', capacity: 18, color: '#644847' },
  hikingpack: { label: 'Походный рюкзак', slot: 'pack', capacity: 46, color: '#566641' },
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

const tearCoat = { label: 'Разорвать на тряпки ×3', result: 'rags', count: 3 };
export const recipes = {
  sweater: tearCoat,
  scoutcoat: tearCoat,
  workcoat: tearCoat,
  raincoat: tearCoat,
  firecoat: tearCoat,
  rags: { label: 'Сделать бинт из 2 тряпок', required: 2, result: 'med', count: 1 },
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

export function storeWetCoat(stock, key, wetness) {
  if (wetness > 0) (stock[key] ??= []).push(wetness);
}
export function takeWetCoat(stock, key) {
  const wetness = stock[key]?.pop() ?? 0;
  if (!stock[key]?.length) delete stock[key];
  return wetness;
}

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
  if (game.inventory[key] < (recipe.required ?? 1)) return 'Нужны две тряпки';
  if (
    (recipe.tool && !game.inventory[recipe.tool]) ||
    (recipe.extra && !game.inventory[recipe.extra])
  )
    return recipe.extra ? 'Нужны молоток и гвозди' : 'Нужна пила';
  if (
    bagUsed(game) - (recipe.required ?? 1) - Number(Boolean(recipe.extra)) + recipe.count >
    bagCapacity(game)
  )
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
      disabled: Boolean(
        game.vehicle && (items[key].melee || items[key].ranged || key === 'bedroll'),
      ),
    });
  if (key === 'untreatedWater')
    commands.push({
      id: 'drink-untreated',
      label: `Выпить без кипячения · риск отравления ${items[key].poisonChance * 100}%`,
      disabled: game.player.water >= 100,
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

export const defaultHotbar = ['water', 'food', 'med', null, null, null, null, null, null];
// Ячейка воды показывает доступное состояние бутылки, сохраняя ручные назначения.
export function hotbarItem(game, index) {
  const bound = game.player.hotbar[index];
  if (bound !== 'water' || game.inventory.water) return bound;
  return (
    ['bottle', 'untreatedWater'].find(
      (key) => game.inventory[key] && !game.player.hotbar.includes(key),
    ) ?? bound
  );
}

export function bindItem(game, key, number) {
  if (
    !Object.hasOwn(items, key) ||
    !game.inventory[key] ||
    !Number.isInteger(number) ||
    number < 0 ||
    number > 9
  )
    return;
  if (game.sendCommand) return game.sendCommand({ name: 'bind', key, slot: number });
  const slots = game.player.hotbar;
  const old = slots.indexOf(key);
  if (old >= 0) slots[old] = number ? slots[number - 1] : null;
  if (number) slots[number - 1] = key;
}
