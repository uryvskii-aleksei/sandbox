// Главные ворота выходят на юг. По другим сторонам завод принимает машины через сервисные въезды.
export function refineryGates(b) {
  const gates = [],
    add = (x, y, dx, dy) => gates.push({ x, y, dx, dy });
  add(b.x + Math.floor(b.w / 2) + 0.5, b.y + b.h + 0.5, 0, 1);
  for (let col = 0; col < b.w; col++) {
    if (col !== Math.floor(b.w / 2)) add(b.x + col + 0.5, b.y + b.h + 0.5, 0, 1);
    add(b.x + col + 0.5, b.y - 0.5, 0, -1);
  }
  for (let row = 0; row < b.h; row++) {
    add(b.x - 0.5, b.y + row + 0.5, -1, 0);
    add(b.x + b.w + 0.5, b.y + row + 0.5, 1, 0);
  }
  return gates;
}
export const dockTravel = 1.41;
export function positionInBay(u, d, b) {
  u.x = d.x - d.dx * d.progress * dockTravel;
  u.y = d.y - d.dy * d.progress * dockTravel;
  if (d.dy === 1) u.x += (b.x + Math.floor(b.w / 2) + 0.5 - d.x) * d.progress;
  u.angle = Math.atan2(-d.dx, d.dy) + Math.PI;
}
