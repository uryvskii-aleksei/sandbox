// Рисунок плит одинаков у всех участников и после загрузки.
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
export function drawFoundations(g, art, s, left, top, right, bottom) {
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
      if (!s.seen[i] || !s.slabs[i]) continue;
      // Земля доступна у незамощённых краёв, стык соседних плит остаётся тонким.
      if (x + 1 < s.width && !s.slabs[i + 1]) {
        g.fillStyle = '#493b294d';
        g.fillRect(x + 0.96, y + 0.055, 0.085, 0.99);
      }
      if (y + 1 < s.height && !s.slabs[i + s.width]) {
        g.fillStyle = '#44362663';
        g.fillRect(x + 0.045, y + 0.97, 0.99, 0.08);
      }
      tile(g, art.foundation, variation(s.seed, x, y) % 4, x, y, 1.002, 1.002);
    }
  }
}
