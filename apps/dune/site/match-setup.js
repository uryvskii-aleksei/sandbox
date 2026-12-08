import { houses, houseOrder, assignSides, sideColor, sideName } from './data.js';
import { mapSizes, landscapes, makeMap } from './map.js';

export function matchSetup() {
  const el = (id) => document.getElementById(id);
  const rivals = ['ordos'];
  const defaults = () => ({ type: 'ai', team: 0, difficulty: 'normal', email: '' });
  const details = [{ ...defaults(), type: 'host' }, defaults()];
  let network = false,
    room = null;
  function selectField(label, values, value, change) {
    const wrap = document.createElement('label'),
      select = document.createElement('select');
    wrap.textContent = label;
    select.setAttribute('aria-label', label);
    for (const [id, text] of values) select.add(new Option(text, id));
    select.value = String(value);
    select.onchange = () => change(select.value);
    wrap.append(select);
    return wrap;
  }
  let player = 'atreides',
    size = mapSizes[0],
    seed = Math.floor(Math.random() * 1000000);
  const options = () => ({
    size,
    landscape: el('landscape').value,
    opponents: assignSides(player, rivals),
    seed,
    seats: [player, ...assignSides(player, rivals)].map((side, i) => ({
      ...details[i],
      side,
      house: i ? rivals[i - 1] : player,
      type: i ? (network ? details[i].type : 'ai') : 'host',
    })),
  });
  function draw() {
    const { landscape, opponents } = options(),
      sides = [player, ...opponents];
    const grid = sides.length > 3 || size !== mapSizes[0] || landscape !== 'classic';
    const m = makeMap(seed, 8, seed % 2, size, grid ? sides.length : 0, landscape);
    const starts = m.starts ?? [m.home, m.enemy, m.ally].slice(0, sides.length);
    const canvas = el('sectorPreview'),
      g = canvas.getContext('2d');
    canvas.height = Math.round((canvas.width * m.height) / m.width);
    const dx = canvas.width / m.width,
      dy = canvas.height / m.height;
    const colors = { sand: '#b28a55', rock: '#67574a', ridge: '#453e36', spice: '#ad582a' };
    for (let y = 0; y < m.height; y++)
      for (let x = 0; x < m.width; x++) {
        g.fillStyle = colors[m.cells[y * m.width + x]];
        g.fillRect(x * dx, y * dy, dx + 1, dy + 1);
      }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 11px sans-serif';
    starts.forEach((p, i) => {
      const x = (p.x + 0.5) * dx,
        y = (p.y + 0.5) * dy;
      g.fillStyle = '#181b17';
      g.strokeStyle = sideColor(sides[i]);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, i === 0 ? 10 : 8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff2d3';
      g.fillText(String(i + 1), x, y);
    });
  }
  function addDefault() {
    const counts = houseOrder.map(
      (h) => rivals.filter((r) => r === h).length + Number(h === player),
    );
    rivals.push(houseOrder[counts.indexOf(Math.min(...counts))]);
    details.push(defaults());
  }
  function render() {
    if (network && !room)
      el('start').textContent = details.some((p, i) => i && p.type === 'human')
        ? 'Создать лобби и отправить приглашения'
        : 'Открыть сетевую игру →';
    el('baseCount').value = String(rivals.length + 1);
    const list = el('participants');
    list.replaceChildren();
    const sides = [player, ...assignSides(player, rivals)];
    sides.forEach((side, i) => {
      const row = document.createElement('div'),
        spot = document.createElement('span'),
        title = document.createElement('span');
      row.className = 'participant';
      spot.className = 'base-marker';
      spot.style.setProperty('--side', sideColor(side));
      spot.textContent = String(i + 1);
      title.textContent = i
        ? (network ? 'Место ' : 'Компьютер ') + i
        : room?.self > 0
          ? 'Владелец'
          : 'Вы';
      row.append(spot, title);
      const detail = details[i],
        opts = document.createElement('div');
      opts.className = 'seat-options';
      if (i && network)
        opts.append(
          selectField(
            'Участник ' + i,
            [
              ['ai', 'Компьютер'],
              ['human', 'Человек'],
            ],
            detail.type,
            (v) => {
              detail.type = v;
              render();
              list.querySelector('[aria-label="Участник ' + i + '"]').focus();
            },
          ),
        );
      opts.append(
        selectField(
          'Команда базы ' + (i + 1),
          [
            ['0', 'Сам за себя'],
            ...Array.from({ length: 6 }, (_, k) => [k + 1, 'Команда ' + (k + 1)]),
          ],
          detail.team,
          (v) => (detail.team = Number(v)),
        ),
      );
      if (i && (!network || detail.type === 'ai'))
        opts.append(
          selectField(
            'Сложность ИИ ' + i,
            [
              ['easy', 'Лёгкая'],
              ['normal', 'Обычная'],
              ['hard', 'Тяжёлая'],
            ],
            detail.difficulty,
            (v) => (detail.difficulty = v),
          ),
        );
      if (i && network && detail.type === 'human') {
        if (!room) {
          const label = document.createElement('label'),
            email = document.createElement('input');
          label.textContent = 'Почта для приглашения';
          email.type = 'email';
          email.required = true;
          email.value = detail.email;
          email.oninput = () => (detail.email = email.value);
          label.append(email);
          opts.append(label);
        } else {
          const status = document.createElement('span');
          status.className = 'seat-status';
          status.textContent =
            ([, 'Письмо передано почте', 'Игрок открыл лобби', 'Приглашение принято'][
              detail.status
            ] ?? 'Ожидает отправки') +
            (detail.status === 3 ? (detail.present ? ' · в лобби' : ' · вне лобби') : '');
          if (i === room.self) status.textContent += ' · Вы';
          opts.append(status);
        }
      }
      if (i) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Дом соперника ' + i);
        for (const h of houseOrder) select.add(new Option(houses[h].name, h));
        select.value = rivals[i - 1];
        select.onchange = () => {
          rivals[i - 1] = select.value;
          render();
          list
            .querySelector('[aria-label="Дом соперника ' + i + '"]')
            .focus({ preventScroll: true });
        };
        const remove = document.createElement('button');
        remove.className = 'remove-rival';
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'Убрать соперника ' + i);
        remove.disabled = rivals.length === 1;
        remove.onclick = () => {
          rivals.splice(i - 1, 1);
          details.splice(i, 1);
          render();
          el('addRival').focus({ preventScroll: true });
        };
        row.append(select, remove);
      } else {
        const name = document.createElement('strong');
        name.textContent = sideName(side);
        row.append(name);
      }
      row.append(opts);
      list.append(row);
    });
    el('addRival').disabled = rivals.length >= 11;
    el('landscapeNote').textContent = landscapes[el('landscape').value].desc;
    for (const control of el('matchSetup').querySelectorAll('select,input,button'))
      if (room) control.disabled = true;
    draw();
  }
  for (const m of mapSizes) {
    const label = document.createElement('label'),
      radio = document.createElement('input'),
      value = document.createElement('span'),
      dim = document.createElement('small');
    radio.type = 'radio';
    radio.name = 'mapSize';
    radio.value = String(m.width);
    radio.checked = m === size;
    radio.onchange = () => {
      size = m;
      draw();
    };
    value.textContent = m.label;
    dim.textContent = m.width + ' × ' + m.height;
    label.append(radio, value, dim);
    el('sizeChoices').append(label);
  }
  for (const [id, info] of Object.entries(landscapes))
    el('landscape').add(new Option(info.name, id));
  for (let n = 2; n <= 12; n++)
    el('baseCount').add(
      new Option(
        n + ' · ' + (n - 1) + ' ' + (n === 2 ? 'соперник' : n <= 5 ? 'соперника' : 'соперников'),
        n,
      ),
    );
  el('landscape').onchange = render;
  el('baseCount').onchange = () => {
    const n = Number(el('baseCount').value) - 1;
    while (rivals.length < n) addDefault();
    rivals.length = n;
    details.length = n + 1;
    render();
  };
  el('addRival').onclick = () => {
    if (rivals.length < 11) addDefault();
    render();
    listFocusLast();
  };
  function listFocusLast() {
    el('participants')
      .querySelector('.participant:last-child select')
      ?.focus({ preventScroll: true });
  }
  return {
    options,
    forgetEmails() {
      for (const p of details) p.email = '';
      render();
    },
    network(value) {
      network = value;
    },
    display(data) {
      room = data;
      for (const c of el('matchSetup').querySelectorAll('select,input,button')) c.disabled = false;
      if (room) {
        const config = room.config;
        player = config.seats[0].house;
        seed = config.seed;
        size = mapSizes.find((m) => m.width === config.width);
        el('landscape').value = config.landscape;
        el('sizeChoices').querySelector('[value="' + size.width + '"]').checked = true;
        rivals.splice(0, rivals.length, ...config.seats.slice(1).map((p) => p.house));
        details.splice(0, details.length, ...config.seats.map((p) => ({ ...defaults(), ...p })));
      }
      render();
    },
    selectHouse(h) {
      player = h;
      render();
    },
    newSeed() {
      seed = Math.floor(Math.random() * 1000000);
      draw();
    },
  };
}
