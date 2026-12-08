// Положение мелких скал и рисунок плит одинаковы у всех участников и после загрузки.
function variation(seed, x, y) {
  let n = seed ^ Math.imul(x + 17, 0x9e3779b1) ^ Math.imul(y + 33, 0x85ebca77);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}
function tile(g, image, frame, x, y, w, h) {
  const sw = image.width / 2,
    sh = image.height / 2;
  g.drawImage(image, (frame % 2) * sw, Math.floor(frame / 2) * sh, sw, sh, x, y, w, h);
}
export function drawGroundDetails(g, art, s, left, top, right, bottom) {
  for (
    let y = Math.max(0, Math.floor(top) - 1);
    y < Math.min(s.height, Math.ceil(bottom) + 1);
    y++
  ) {
    for (
      let x = Math.max(0, Math.floor(left) - 1);
      x < Math.min(s.width, Math.ceil(right) + 1);
      x++
    ) {
      const i = y * s.width + x;
      if (!s.seen[i]) continue;
      const code = variation(s.seed, x, y);
      if (s.slabs[i]) {
        // Земля доступна у незамощённых краёв, стык соседних плит остаётся тонким.
        if (x + 1 < s.width && !s.slabs[i + 1]) {
          g.fillStyle = '#493b294d';
          g.fillRect(x + 0.96, y + 0.055, 0.085, 0.99);
        }
        if (y + 1 < s.height && !s.slabs[i + s.width]) {
          g.fillStyle = '#44362663';
          g.fillRect(x + 0.045, y + 0.97, 0.99, 0.08);
        }
        tile(g, art.foundation, code % 4, x, y, 1.002, 1.002);
        continue;
      }
      const ground = s.cells[i];
      if (ground === 'ridge' && !(x % 2) && !(y % 2) && code % 5 < 4) {
        // Большой останец лежит на непроходимом гребне. Его подножие следует границе породы.
        const wide = x + 1 < s.width && s.cells[i + 1] === 'ridge',
          tall = y + 1 < s.height && s.cells[i + s.width] === 'ridge';
        const w = (wide ? 1.95 : 1.02) * (0.82 + (0.18 * ((code >>> 8) % 64)) / 63);
        const h = Math.min(tall ? 1.56 : 0.95, w * (code % 2 ? 0.84 : 0.54));
        tile(g, art.outcrops, code % 2, x + 0.04 + ((code >>> 20) % 15) / 100, y + 0.04, w, h);
      } else if (
        ground === 'sand' &&
        code % 33 === 0 &&
        x + 2 < s.width &&
        y + 1 < s.height &&
        [i + 1, i + 2, i + s.width, i + s.width + 1, i + s.width + 2].every(
          (n) => s.cells[n] === 'sand' && !s.slabs[n],
        )
      ) {
        g.save();
        g.globalCompositeOperation = 'soft-light';
        g.globalAlpha = 0.55;
        const w = 1.36 + ((code >>> 8) % 84) / 100;
        tile(g, art.outcrops, 3, x + 0.08, y + 0.15, w, w * 0.25);
        g.restore();
      } else if (ground === 'rock' && code % 12 === 0) {
        const cornerX = ((code >>> 8) % 47) / 100,
          cornerY = ((code >>> 16) % 52) / 100;
        const w = 0.24 + (code % 23) / 100;
        tile(g, art.outcrops, 2, x + cornerX, y + cornerY, w, w * 0.8);
      }
    }
  }
}
