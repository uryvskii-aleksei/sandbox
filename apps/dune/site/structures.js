const kinds = [
  'wind',
  'radar',
  'yard',
  'barracks',
  'light',
  'heavy',
  'airfield',
  'repairBay',
  'silo',
  'starport',
  'research',
  'palace',
  'turret',
  'rocketTurret',
  'wall',
];
export const buildingFrames = new Map(kinds.map((kind, i) => [kind, i]));
export function structureFrame(art, index) {
  const side = art.structures.width / 4,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  canvas
    .getContext('2d')
    .drawImage(
      art.structures,
      (index % 4) * side,
      Math.floor(index / 4) * side,
      side,
      side,
      0,
      0,
      side,
      side,
    );
  return canvas;
}
function turbine(g, x, time) {
  g.save();
  g.translate(x, 0.383);
  g.scale(0.158, 0.124);
  g.fillStyle = '#342a21';
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 9; i++) {
    const angle = time * 2.1 + (i * Math.PI * 2) / 9,
      light = (1 + Math.cos(angle + 2.4)) / 2;
    g.save();
    g.rotate(angle);
    g.fillStyle =
      'rgb(' +
      Math.round(104 + 91 * light) +
      ',' +
      Math.round(83 + 79 * light) +
      ',' +
      Math.round(60 + 65 * light) +
      ')';
    g.beginPath();
    g.moveTo(0.1, -0.08);
    g.quadraticCurveTo(0.59, -0.42, 0.98, -0.17);
    g.quadraticCurveTo(0.8, 0.12, 0.64, 0.24);
    g.quadraticCurveTo(0.42, 0.01, 0.14, 0.13);
    g.fill();
    g.strokeStyle = '#f2d9a887';
    g.lineWidth = 0.033;
    g.beginPath();
    g.moveTo(0.17, -0.07);
    g.quadraticCurveTo(0.62, -0.37, 0.93, -0.18);
    g.stroke();
    g.restore();
  }
  const hub = g.createRadialGradient(-0.07, -0.09, 0.01, 0, 0, 0.24);
  hub.addColorStop(0, '#e1c796');
  hub.addColorStop(0.55, '#a08359');
  hub.addColorStop(1, '#4c3c2d');
  g.fillStyle = hub;
  g.beginPath();
  g.arc(0, 0, 0.24, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
export function buildingMotion(g, art, kind, house, x, y, w, h, state, drawVehicle) {
  if (
    kind !== 'wind' &&
    kind !== 'radar' &&
    !(['light', 'heavy', 'airfield'].includes(kind) && (state?.job || state?.working))
  )
    return;
  const t = state?.time ?? 0;
  g.save();
  g.translate(x - w / 2, y - h / 2);
  g.scale(w, h);
  if (kind === 'wind') {
    turbine(g, 0.266, t);
    turbine(g, 0.739, t + 0.45);
  } else if (kind === 'radar') {
    const a = t * 0.58 + 0.37,
      cos = Math.cos(a),
      sin = Math.sin(a);
    g.save();
    g.translate(0.5 + 0.027 * sin, 0.222 - 0.025 * cos);
    g.transform(cos, 0.6 * sin, -0.68 * sin, 0.41 * cos + 0.68, 0, 0);
    g.drawImage(art.dish, -0.31, -0.3, 0.62, 0.55);
    g.restore();
  } else {
    const progress = state.job?.progress ?? 0.55,
      wide = kind === 'light' ? 0.225 : 0.39;
    const cx = kind === 'airfield' ? 0.54 : 0.5,
      top = kind === 'airfield' ? 0.64 : 0.67;
    g.save();
    g.beginPath();
    g.rect(cx - wide / 2, top, wide, 0.31);
    g.clip();
    const light = g.createLinearGradient(0, top, 0, 0.97);
    light.addColorStop(0, '#e09a3977');
    light.addColorStop(0.72, '#bb743338');
    light.addColorStop(1, '#ab623b00');
    g.fillStyle = light;
    g.fillRect(cx - wide / 2, top, wide, 0.31);
    drawVehicle(
      g,
      art,
      state.job?.kind ?? (kind === 'heavy' ? 'tank' : kind === 'light' ? 'trike' : 'ornithopter'),
      house,
      cx,
      0.76 + 0.17 * progress,
      wide * 0.88,
      0.245,
      Math.PI,
    );
    const torch = cx + Math.sin(t * 2) * wide * 0.31,
      tip = 0.79 + 0.037 * Math.cos(t * 2);
    g.strokeStyle = '#493a2b';
    g.lineWidth = 0.018;
    g.beginPath();
    g.moveTo(cx - wide * 0.44, top);
    g.lineTo(torch, tip);
    g.stroke();
    const glow = g.createRadialGradient(torch, tip, 0, torch, tip, 0.048);
    glow.addColorStop(0, '#fff4d9');
    glow.addColorStop(0.2, '#ffbd60');
    glow.addColorStop(1, '#efa44800');
    g.fillStyle = glow;
    g.fillRect(torch - 0.048, tip - 0.048, 0.096, 0.096);
    g.restore();
  }
  g.restore();
}
