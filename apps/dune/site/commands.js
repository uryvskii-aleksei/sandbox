import {
  byId,
  setRallyPoint,
  produce,
  cancelJob,
  place,
  palacePower,
  repair,
  deploy,
  destruct,
} from './game.js';
import { commandUnits, controllable } from './groups.js';
import { types } from './data.js';
import { inBounds, cellIndex, center } from './map.js';

// Все игроки отдают одни и те же приказы. Устаревший заказ нельзя снять или разместить вместо нового.
export function applyCommand(s, c) {
  if (!s || s.status !== 'playing' || (c.seed !== undefined && c.seed !== s.seed)) return false;
  if (c.point && !inBounds(s, c.point.x, c.point.y)) return false;
  if (c.type === 'units') {
    const target = byId(s, c.target);
    if (target && !s.seen[cellIndex(s, center(target).x, center(target).y)]) return false;
    return commandUnits(s, controllable(s, c.ids), c.mode, c.point, target) > 0;
  }
  const e = byId(s, c.id);
  if (e?.house !== s.house) return false;
  switch (c.type) {
    case 'rally':
      return setRallyPoint(s, e.id, c.point);
    case 'produce':
      return Object.hasOwn(types, c.kind) && produce(s, e.id, c.kind);
    case 'cancel': {
      if (!e.job) return false;
      const position = [e.job, ...(e.queue ?? [])].findIndex((j) => (j.serial ?? 0) === c.serial);
      return cancelJob(s, e.id, position);
    }
    case 'place':
      return e.job && (e.job.serial ?? 0) === c.serial && place(s, e.id, c.point.x, c.point.y);
    case 'palace':
      return palacePower(s, e.id, c.point);
    case 'repair':
      return repair(s, e.id);
    case 'deploy':
      return deploy(s, e.id);
    case 'destruct':
      return destruct(s, e.id);
    default:
      return false;
  }
}
