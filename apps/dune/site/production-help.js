import { baseHouse, houses } from './data.js';

const purpose = {
  yard: 'Готовит здания и бетонные плиты для расширения базы. Готовую постройку разместите на скале рядом с базой.',
  slab: 'Фундамент на одну клетку. Здание получает полную начальную прочность, если под всей его площадью уложен бетон.',
  slab4:
    'Укладывает бетон сразу на квадрат 2 × 2. Удобна для подготовки площадки под крупное здание.',
  wind: 'Снабжает базу энергией. При нехватке энергии производство замедляется вдвое. Постройте её, чтобы открыть завод пряности.',
  refinery:
    'Принимает груз харвестера и превращает пряность в кредиты. Вместе с заводом прибывает харвестер. Ёмкость завода — 1 000 кредитов.',
  repairBay:
    'Восстанавливает повреждённую технику за кредиты. Выберите машину и отдайте приказ «В ремонтный цех».',
  airfield: 'Выпускает транспортники для харвестеров и боевые орнитоптеры.',
  starport:
    'Продаёт наземную технику и авиацию по меняющимся ценам. Первый заказ вызывает фрегат. Добавьте технику до посадки, чтобы получить её одним рейсом.',
  silo: 'Добавляет место для 1 000 кредитов от добычи. Когда ёмкости заполнены, харвестер ждёт разгрузки.',
  barracks:
    'Обучают пехоту и ракетчиков. Пешие отряды проходят по гребням и могут захватывать сильно повреждённые здания.',
  light:
    'Выпускает быстрые разведывательные машины и квады. Открывает строительство тяжёлой фабрики.',
  radar:
    'Показывает разведанных противников на миникарте при достаточном питании. Открывает оборонительные башни и авиазавод.',
  heavy:
    'Выпускает танки, ракетные установки, харвестеры и мобильные строительные центры. Центр Икса добавляет особую машину дома.',
  turret:
    'Автоматически обстреливает противников в радиусе действия. Поставьте её у подхода к базе.',
  wall: 'Перекрывает клетку для наземных отрядов. Из стен можно сделать узкий проход под огнём своих башен.',
  rocketTurret: 'Автоматически обстреливает врагов ракетами. Достаёт дальше орудийной башни.',
  infantry:
    'Недорогой пеший отряд для охраны базы. Приказ атаки позволяет захватить здание, у которого осталось меньше четверти прочности.',
  trike:
    'Быстрая разведывательная машина с большим обзором. Подходит для поиска пряности и разведки подходов к врагу.',
  quad: 'Лёгкая боевая машина. Прочнее трайка и наносит больше урона за выстрел.',
  tank: 'Бронированная машина для боя с техникой и штурма зданий. Подходит для передовой линии отряда.',
  siege: 'Тяжёлый танк с мощной пушкой. Медленнее боевого танка, зато стреляет дальше и сильнее.',
  launcher:
    'Обстреливает цели издалека. Прикрывайте установку танками или пехотой из-за её лёгкой брони.',
  mcv: 'Мобильный строительный центр. Разверните его на свободной скале 2 × 2, чтобы основать новый строительный двор.',
  troopers:
    'Пеший отряд с ракетами. Бьёт сильнее и дальше обычной пехоты и может захватывать повреждённые здания.',
  ornithopter: 'Боевая авиация. Быстро перелетает через скалы и здания и атакует врагов.',
  carryall:
    'Воздушный транспорт. В режиме ожидания подбирает возвращающийся харвестер с грузом и доставляет его к заводу.',
  harvester:
    'Добывает пряность, отвозит груз на завод и повторяет рейс. Укажите поле пряности, чтобы сменить место добычи.',
  saboteur: 'Подходит к цели и наносит мощный разовый удар ценой собственной жизни.',
};
const palace = {
  corrino: 'Высаживает четырёх гвардейцев с ракетным оружием в разведанной точке.',
  ecaz: 'Восстанавливает до половины прочности своим подразделениям в радиусе четырёх клеток.',
  vernius:
    'Открывает местность в радиусе десяти клеток вокруг выбранной точки, включая туман войны.',
  atreides: 'Высаживает отряд из пяти фрименов в выбранной разведанной точке.',
  ordos: 'Отправляет диверсанта атаковать вражеское здание рядом с выбранной целью.',
  harkonnen: 'Наносит ракетный удар по выбранной области. Взрыв задевает и свои войска.',
};
const specials = {
  corrino: 'Тяжёлый гвардейский танк. Сочетает усиленную броню и дальнобойное орудие.',
  ecaz: 'Быстроходная боевая машина для перехвата разведчиков и прикрытия добычи.',
  vernius: 'Манёвренный наземный дрон с дальнобойным оружием и лёгкой бронёй.',
  atreides:
    'Стреляет звуковой волной с большой дистанции. Волна поражает цель и врагов рядом с ней.',
  ordos: 'Газовым выстрелом временно переводит вражескую технику на вашу сторону.',
  harkonnen:
    'Тяжело бронированный танк с мощной пушкой. Может самоуничтожиться и поразить все цели рядом.',
};
export function productionHelp(kind, house) {
  house = baseHouse(house);
  if (kind === 'palace') return palace[house] + ' После применения способность перезаряжается.';
  if (kind === 'research')
    return (
      'Открывает производство особой машины «' +
      houses[house].special +
      '» на тяжёлой фабрике и строительство дворца.'
    );
  if (kind === 'special') return specials[house];
  return purpose[kind];
}

let active = null;
export function closeProductionHelp() {
  if (!active) return false;
  active.tip.hidden = true;
  active = null;
  return true;
}
function showHelp(row, tip) {
  closeProductionHelp();
  active = { row, tip };
  tip.hidden = false;
  const gap = 6,
    r = row.getBoundingClientRect(),
    w = tip.offsetWidth,
    h = tip.offsetHeight;
  const left =
    r.left >= w + gap * 2
      ? r.left - w - gap
      : Math.min(innerWidth - w - gap, Math.max(gap, r.right - w));
  const top = r.left >= w + gap * 2 ? r.top : r.top > h + gap ? r.top - h - gap : r.bottom + gap;
  tip.style.left = Math.max(gap, left) + 'px';
  tip.style.top = Math.max(gap, Math.min(innerHeight - h - gap, top)) + 'px';
}
export function productionChoice(button, kind, house) {
  const row = document.createElement('div'),
    tip = document.createElement('div');
  row.className = 'production-choice';
  tip.className = 'production-tip';
  tip.id = 'help-' + kind;
  tip.hidden = true;
  tip.setAttribute('role', 'tooltip');
  tip.textContent = productionHelp(kind, house);
  button.setAttribute('aria-describedby', tip.id);
  const show = () => showHelp(row, tip);
  let pressTimer,
    consumed = false;
  row.onpointerdown = (e) => {
    if (e.pointerType !== 'touch') return;
    consumed = false;
    pressTimer = setTimeout(() => {
      consumed = true;
      show();
    }, 450);
  };
  row.onpointerup = row.onpointercancel = () => clearTimeout(pressTimer);
  row.addEventListener(
    'click',
    (e) => {
      if (consumed) {
        consumed = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  row.onpointerenter = (e) => {
    if (e.pointerType !== 'touch') show();
  };
  row.onpointerleave = () => {
    clearTimeout(pressTimer);
    if (active?.row === row && !button.matches(':focus-visible')) closeProductionHelp();
  };
  row.onfocusin = show;
  row.onfocusout = (e) => {
    if (active?.row === row && !row.contains(e.relatedTarget)) closeProductionHelp();
  };
  row.append(button, tip);
  return row;
}
export function initProductionHelp() {
  document.addEventListener('pointerdown', (e) => {
    if (active && !active.row.contains(e.target)) closeProductionHelp();
  });
  window.addEventListener('scroll', closeProductionHelp, true);
  window.addEventListener('resize', closeProductionHelp);
}
