import { items } from './items.mjs';

export const bodyParts = {
  head: 'Голова',
  torso: 'Туловище',
  leftArm: 'Левая рука',
  rightArm: 'Правая рука',
  leftLeg: 'Левая нога',
  rightLeg: 'Правая нога',
};

export const woundLabels = { bite: 'Укус', scratch: 'Царапина', cut: 'Порез' };
const cutParts = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
const attackParts = [...Object.keys(bodyParts), 'torso', 'leftArm', 'rightArm'];

const impact = { scratch: 0.24, cut: 0.56, bite: 0.8 };

export function woundEffects(player) {
  let leftLeg = 0;
  let rightLeg = 0;
  let arms = 0;
  for (const { part, type, bandaged, inflamed } of player.wounds) {
    const severity = (impact[type] + (inflamed ? 0.18 : 0)) * (bandaged ? 0.65 : 1);
    if (part === 'leftLeg') leftLeg += severity;
    else if (part === 'rightLeg') rightLeg += severity;
    else if (part.endsWith('Arm')) arms += severity;
  }
  const legs = Math.min(1, leftLeg + rightLeg);
  arms = Math.min(1, arms);
  return {
    leftLeg: Math.min(1, leftLeg),
    rightLeg: Math.min(1, rightLeg),
    walkPace: 1 - legs * 0.25,
    runPace: 1 - legs * 0.45,
    hitPower: 1 - arms * 0.55,
    climbTime: 1 + arms * 0.9,
  };
}

export function addWound(game, type) {
  const parts = type === 'cut' ? cutParts : attackParts;
  const part = parts[Math.floor(game.random() * parts.length)];
  const covered = part === 'torso' || part.endsWith('Arm');
  if (type === 'bite' && covered && game.random() < items[game.equipment.coat].protection) {
    type = 'scratch';
  }
  const wound = {
    part,
    type,
    bleedingUntil: game.elapsed + (type === 'scratch' ? 6 : 18),
    inflammationAt: type === 'scratch' ? Infinity : game.elapsed + 20,
    bandaged: false,
    clean: false,
    inflamed: false,
    exposureAt: type === 'bite' && game.random() < 0.45 ? game.elapsed + 12 : null,
  };
  game.player.wounds.push(wound);
  game.player.bleeding = Math.max(game.player.bleeding, wound.bleedingUntil - game.elapsed);
  return wound;
}

export function canTreat(game, wound, key) {
  if (!game.player.wounds.includes(wound)) return false;
  if (key === 'unbandage') return wound.bandaged;
  if (!game.inventory[key] || wound.bandaged) return false;
  if (key === 'antiseptic') return !wound.clean || wound.inflamed;
  return key === 'med' || key === 'medkit' || key === 'sterileBandage';
}

export function treatWound(game, wound, key) {
  if (key === 'unbandage') {
    wound.bandaged = false;
    wound.sterile = false;
  } else {
    game.inventory[key]--;
    if (key === 'antiseptic') {
      wound.clean = true;
      wound.inflamed = false;
      wound.exposureAt = null;
    } else {
      wound.bandaged = true;
      wound.sterile = key === 'sterileBandage';
    }
  }
  game.player.bleeding = Math.max(
    0,
    ...game.player.wounds.map((wound) => (wound.bandaged ? 0 : wound.bleedingUntil - game.elapsed)),
  );
}

export function advanceWounds(game, delta) {
  const { player, elapsed } = game;
  const active = player.wounds;
  let bloodLoss = 0;
  let inflammation = 0;
  if (!active.length && player.bleeding) {
    bloodLoss = Math.min(delta, player.bleeding) * 1.85;
    player.bleeding = Math.max(0, player.bleeding - delta);
  } else player.bleeding = 0;
  for (const wound of active) {
    if (!wound.bandaged && wound.bleedingUntil > elapsed - delta) {
      bloodLoss += Math.min(delta, wound.bleedingUntil - elapsed + delta) * 1.85;
      player.bleeding = Math.max(player.bleeding, wound.bleedingUntil - elapsed);
    }
    if (!wound.clean && !(wound.bandaged && wound.sterile) && elapsed >= wound.inflammationAt)
      wound.inflamed = true;
    if (wound.inflamed) inflammation += delta * 0.3;
    if (wound.exposureAt !== null && elapsed >= wound.exposureAt) {
      if (!player.infection) {
        player.infection = { part: wound.part, turnAt: elapsed + 32 };
      }
      wound.exposureAt = null;
    }
  }
  player.wounds = active.filter(
    (wound) =>
      wound.exposureAt !== null ||
      wound.inflamed ||
      elapsed < wound.bleedingUntil + (wound.clean || wound.type === 'scratch' ? 15 : 35),
  );
  return {
    bleeding: Math.min(bloodLoss, delta * 4.4),
    inflammation,
    infection: player.infection ? delta * 0.75 : 0,
  };
}
