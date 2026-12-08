import { houses, houseOrder, assignSides, sideColor, sideName } from './data.js';
import { mapSizes, landscapes, makeMap } from './map.js';

export function matchSetup() {
  const el = (id) => document.getElementById(id);
  const rivals = ['ordos'];
  let player = 'atreides',
    size = mapSizes[0],
    seed = Math.floor(Math.random() * 1000000);
  const options = () => ({
    size,
    landscape: el('landscape').value,
    opponents: assignSides(player, rivals),
    seed,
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
  }
  function render() {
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
      title.textContent = i ? 'Компьютер ' + i : 'Вы';
      row.append(spot, title);
      if (i) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Дом соперника ' + i);
        for (const h of houseOrder) select.add(new Option(houses[h].name, h));
        select.value = rivals[i - 1];
        select.onchange = () => {
          rivals[i - 1] = select.value;
          render();
          list.querySelectorAll('select')[i - 1].focus({ preventScroll: true });
        };
        const remove = document.createElement('button');
        remove.className = 'remove-rival';
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'Убрать соперника ' + i);
        remove.disabled = rivals.length === 1;
        remove.onclick = () => {
          rivals.splice(i - 1, 1);
          render();
          el('addRival').focus({ preventScroll: true });
        };
        row.append(select, remove);
      } else {
        const name = document.createElement('strong');
        name.textContent = sideName(side);
        row.append(name);
      }
      list.append(row);
    });
    el('addRival').disabled = rivals.length >= 11;
    el('landscapeNote').textContent = landscapes[el('landscape').value].desc;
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
