import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../site/render.js';

test('Переход к панели не сдвигает камеру, удержание у края плавно начинает прокрутку', () => {
  const field = Object.assign(Object.create(Field.prototype), {
    el: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 600,
      }),
    },
    cell: 50,
    left: 0,
    top: 0,
    layout() {},
  });
  const s = { camera: { x: 20, y: 20 } };
  assert.equal(field.edgePointer(782, 200, null, 0), null);
  const entering = field.edgePointer(795, 200, null, 100);
  assert.equal(field.panAtEdge(s, entering, 220, 0.016), null);
  assert.equal(field.edgePointer(805, 200, entering, 250), null);
  assert.deepEqual(s.camera, { x: 20, y: 20 });

  const returning = field.edgePointer(795, 200, null, 1000);
  const held = field.edgePointer(799, 202, returning, 1200);
  assert.equal(field.panAtEdge(s, held, 1250, 0.016), null);
  field.panAtEdge(s, held, 1320, 0.016);
  const firstStep = s.camera.x - 20;
  field.panAtEdge(s, held, 1600, 0.016);
  assert.ok(firstStep > 0 && s.camera.x - 20 > firstStep * 2);
  assert.equal(s.camera.y, 20);

  const corner = field.edgePointer(799, 1, held, 1700);
  assert.equal(field.panAtEdge(s, corner, 1750, 0.016), null);
  const beforeCorner = { ...s.camera };
  field.panAtEdge(s, corner, 2200, 0.016);
  assert.ok(s.camera.x > beforeCorner.x && s.camera.y < beforeCorner.y);
});
