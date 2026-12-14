// SALTWARDEN — raider AI. Each brine unit scores every tile it can reach
// by the best attack available from there (expected damage, kill bonus,
// focus-fire on the wounded, cover and high ground), then advances toward
// the nearest warden when no attack is on. Pure planning: main.js animates
// and resolves the plan, so the same code can be unit-tested headlessly.

import { reachableTiles, canAttack, forecast, manhattan, terrainAt } from './rules.js';

function bestAttackFrom(state, unit, tile, foes) {
  const probe = { ...unit, x: tile.x, y: tile.y };
  let best = null;
  for (const foe of foes) {
    if (!canAttack(state, probe, foe)) continue;
    const fc = forecast(state, probe, foe);
    let score = fc.expected * 10;
    if (fc.lethal) score += 60;
    score += (1 - foe.hp / foe.maxHp) * 18;          // finish the wounded
    if (foe.cls === 'tidecaller') score += 12;       // hunt the healer
    if (foe.cls === 'sapper' || foe.cls === 'slinger') score += 6;
    score -= fc.counter * 2.2;                        // respect counterattacks
    if (!best || score > best.score) best = { target: foe, score, fc };
  }
  return best;
}

export function planEnemyTurn(state, unit) {
  const foes = state.units.filter((u) => u.hp > 0 && u.side !== unit.side);
  if (!foes.length) return { moveTo: null, target: null, note: 'no foes left' };
  const reach = reachableTiles(state, unit);
  let bestPlan = null;
  for (const tile of reach.values()) {
    const attack = bestAttackFrom(state, unit, tile, foes);
    const terr = terrainAt(state, tile.x, tile.y);
    const groundBonus = terr.cover * 0.35 + (state.rows[tile.y][tile.x] === '^' ? 6 : 0)
      + (state.rows[tile.y][tile.x] === 'o' ? 4 : 0);
    if (attack) {
      const score = 200 + attack.score + groundBonus - tile.cost * 0.4;
      if (!bestPlan || score > bestPlan.score) {
        bestPlan = { moveTo: tile, target: attack.target, score,
          note: 'attacks ' + attack.target.name + ' (' + attack.fc.hit + '% for ' + attack.fc.dmg + ')' };
      }
    } else {
      // No shot from here: close the distance, preferring covered ground,
      // and ranged raiders keep a tile of standoff when they can.
      const nearest = Math.min(...foes.map((f) => manhattan(tile, f)));
      const standoff = unit.range[1] > 1 ? Math.abs(nearest - unit.range[1]) * 3 : nearest * 6;
      const score = 100 - standoff + groundBonus - tile.cost * 0.4;
      if (!bestPlan || score > bestPlan.score) {
        bestPlan = { moveTo: tile, target: null, score,
          note: terr.cover ? 'advances into ' + terr.name.toLowerCase() + ' cover' : 'advances' };
      }
    }
  }
  if (bestPlan && bestPlan.moveTo.x === unit.x && bestPlan.moveTo.y === unit.y) {
    bestPlan.moveTo = null;
  }
  return bestPlan;
}
