import test from 'node:test';
import assert from 'node:assert/strict';
import { audibleCombat } from '../site/music.js';

test('Музыка реагирует на видимый бой и сохраняет туман войны во время чужой перестрелки', () => {
  const enemy = { house: 'ordos', x: 2, y: 2, w: 2, h: 2, cool: 1 };
  const s = {
    width: 6,
    height: 6,
    house: 'ecaz',
    seen: Array(36).fill(0),
    effects: [],
    objects: [enemy],
  };
  assert.equal(audibleCombat(s), false);
  s.effects.push({ b: { x: 3, y: 3 } });
  assert.equal(audibleCombat(s), false);
  s.seen[3 * 6 + 3] = 1;
  assert.equal(audibleCombat(s), true);
  s.effects = [];
  assert.equal(audibleCombat(s), true);
  enemy.cool = 0;
  assert.equal(audibleCombat(s), false);
  enemy.house = 'ecaz';
  enemy.cool = 0.2;
  s.seen.fill(0);
  assert.equal(audibleCombat(s), true);
});
