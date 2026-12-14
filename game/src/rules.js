// SALTWARDEN — pure tactics rules: movement flood-fill, line of sight,
// attack legality and the damage forecast the UI shows before you commit.
// No DOM here; every function takes the board state and answers a question.

import { GRID_W, GRID_H, TERRAIN } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inGrid = (x, y) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function terrainAt(state, x, y) {
  return TERRAIN[state.rows[y][x]];
}

export function unitAt(state, x, y) {
  return state.units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
}

export function living(state, side) {
  return state.units.filter((u) => u.hp > 0 && (!side || u.side === side));
}

// Dijkstra over terrain costs. Returns a Map key -> {x, y, cost, from} for
// every tile the unit can end on (its own tile included at cost 0).
// Enemies block passage; allies can be passed through but not stopped on.
export function reachableTiles(state, unit) {
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, from: null };
  best.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inGrid(nx, ny)) continue;
      const terr = terrainAt(state, nx, ny);
      if (terr.blocks) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue;
      const cost = cur.cost + terr.cost;
      if (cost > unit.moveLeft) continue;
      const k = key(nx, ny);
      if (!best.has(k) || best.get(k).cost > cost) {
        const node = { x: nx, y: ny, cost, from: cur };
        best.set(k, node);
        queue.push(node);
      }
    }
  }
  // Cannot stop on an ally.
  for (const [k, node] of [...best]) {
    const occupant = unitAt(state, node.x, node.y);
    if (occupant && occupant !== unit) best.delete(k);
  }
  return best;
}

export function pathTo(reach, x, y) {
  const node = reach.get(key(x, y));
  if (!node) return null;
  const path = [];
  let cur = node;
  while (cur) { path.unshift({ x: cur.x, y: cur.y }); cur = cur.from; }
  return path;
}

// Bresenham sight line; reef rock blocks it, the two end tiles never do.
export function hasLineOfSight(state, a, b) {
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1, sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 64; guard++) {
    if (x === b.x && y === b.y) return true;
    if (!(x === a.x && y === a.y) && terrainAt(state, x, y).blocks) return false;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return true;
}

// Dune crest extends a ranged weapon by one tile.
export function effectiveRange(state, unit) {
  const [lo, hi] = unit.range;
  const bonus = hi > 1 && state.rows[unit.y][unit.x] === '^' ? 1 : 0;
  return [lo, hi + bonus];
}

export function canAttack(state, attacker, defender, rangeOverride = null) {
  if (!defender || defender.hp <= 0 || defender.side === attacker.side) return false;
  const [lo, hi] = rangeOverride || effectiveRange(state, attacker);
  const d = manhattan(attacker, defender);
  if (d < lo || d > hi) return false;
  if (d > 1 && !hasLineOfSight(state, attacker, defender)) return false;
  return true;
}

// Every tile the unit could strike from where it stands (red overlay).
export function attackTiles(state, unit) {
  const [lo, hi] = effectiveRange(state, unit);
  const tiles = [];
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const d = Math.abs(x - unit.x) + Math.abs(y - unit.y);
      if (d < lo || d > hi) continue;
      if (d > 1 && !hasLineOfSight(state, unit, { x, y })) continue;
      tiles.push({ x, y });
    }
  }
  return tiles;
}

export function armorOf(unit) {
  return unit.armor + (unit.shieldTurns > 0 ? 3 : 0);
}

// The forecast panel's numbers, with the reasons spelled out so a miss
// never feels arbitrary: cover, high ground and armour all show their work.
export function forecast(state, attacker, defender, opts = {}) {
  const reasons = [];
  let hit = attacker.hit + (opts.hitBonus || 0);
  if (state.rows[attacker.y][attacker.x] === '^') { hit += 10; reasons.push('+10 dune crest'); }
  const cover = opts.ignoreCover ? 0 : terrainAt(state, defender.x, defender.y).cover;
  if (cover) { hit -= cover; reasons.push('-' + cover + ' ' + terrainAt(state, defender.x, defender.y).name.toLowerCase() + ' cover'); }
  if (opts.ignoreCover) reasons.push('cover ignored');
  hit = Math.max(40, Math.min(98, hit));
  const raw = attacker.dmg + (opts.dmgBonus || 0);
  const dmg = Math.max(1, raw - armorOf(defender));
  const critDmg = Math.max(1, Math.round(raw * 1.5) - armorOf(defender));
  const counter = !opts.noCounter && canAttack(state, defender, attacker)
    ? Math.max(1, Math.round(defender.dmg * 0.6) - armorOf(attacker))
    : 0;
  return {
    hit, dmg, critDmg, counter,
    lethal: dmg >= defender.hp,
    reasons,
    expected: (hit / 100) * dmg,
  };
}

// Cross-shaped area for bombs and scatter (centre + 4 neighbours).
export function areaTiles(cx, cy, radius = 1) {
  const tiles = [{ x: cx, y: cy }];
  if (radius >= 1) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (inGrid(cx + dx, cy + dy)) tiles.push({ x: cx + dx, y: cy + dy });
    }
  }
  return tiles;
}

// Initiative: fastest first; ties go to the ward so the player opens.
export function initiativeOrder(state) {
  return living(state).slice().sort((a, b) =>
    b.speed - a.speed || (a.side === b.side ? a.id - b.id : a.side === 'ward' ? -1 : 1));
}
