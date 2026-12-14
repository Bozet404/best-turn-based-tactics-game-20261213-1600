// SALTWARDEN — game state, turn flow, input and DOM panels.
// Rules questions go to rules.js, raider plans to ai.js, pixels to
// render.js; this file owns "what happens next" and every control.

import { GRID_W, GRID_H, CLASSES, MAPS, WARD_NAMES } from './data.js';
import {
  reachableTiles, pathTo, attackTiles, canAttack, forecast, areaTiles,
  initiativeOrder, unitAt, terrainAt, manhattan, key,
} from './rules.js';
import { planEnemyTurn } from './ai.js';
import { drawBoard } from './render.js';
import { sfx, setMuted, isMuted } from './audio.js';

const TILE = 64;
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const el = (id) => document.getElementById(id);

// Seeded RNG so a campaign is reproducible and tests are deterministic.
let rngState = 20261214;
function rng() {
  rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

let nextId = 1;
function makeUnit(cls, x, y, carryHp = null) {
  const c = CLASSES[cls];
  return {
    id: nextId++, cls, x, y,
    name: c.side === 'ward' ? WARD_NAMES[cls] : c.label,
    label: c.label, side: c.side, glyph: c.glyph, color: c.color, dark: c.dark,
    weapon: c.weapon, blurb: c.blurb, ability: c.ability,
    maxHp: c.hp, hp: carryHp === null ? c.hp : carryHp,
    move: c.move, moveLeft: c.move, speed: c.speed, dmg: c.dmg,
    range: c.range, hit: c.hit, armor: c.armor,
    cdLeft: 0, poisonTurns: 0, shieldTurns: 0,
    hasMoved: false, hasActed: false, done: false,
  };
}

const state = {
  mapIndex: 0, rows: [], units: [], round: 1,
  queue: [], turnIdx: 0, phase: 'player', mode: 'move',
  hover: null, cursor: { x: 1, y: 4 }, floaters: [], log: [],
  undo: null, pathFlash: null, bannerTimer: 0,
  stats: { kills: 0, losses: 0, damageDealt: 0, heals: 0 },
};

function activeUnit() {
  const id = state.queue[state.turnIdx];
  return state.units.find((u) => u.id === id) || null;
}
function living(side) {
  return state.units.filter((u) => u.hp > 0 && (!side || u.side === side));
}
function log(text, kind = '') {
  state.log.unshift({ text, kind });
  state.log = state.log.slice(0, 7);
}
function floater(x, y, text, color = '#ffffff', big = false) {
  state.floaters.push({ x, y, text, color, big, born: performance.now() });
}
function banner(text, enemy = false, holdMs = 1600) {
  const b = el('banner');
  b.textContent = text;
  b.className = enemy ? 'enemy' : '';
  b.hidden = false;
  clearTimeout(state.bannerTimer);
  state.bannerTimer = setTimeout(() => { b.hidden = true; }, holdMs);
}

// ---------- campaign / map setup ----------

function loadMap(index, carry = null) {
  const map = MAPS[index];
  state.mapIndex = index;
  state.rows = map.rows;
  state.round = 1;
  state.floaters = [];
  state.undo = null;
  state.units = [
    ...map.ward.map(([cls, x, y]) => {
      const kept = carry && carry[cls];
      return makeUnit(cls, x, y, kept ? Math.min(CLASSES[cls].hp, kept + Math.ceil((CLASSES[cls].hp - kept) / 2)) : null);
    }),
    ...map.brine.map(([cls, x, y]) => makeUnit(cls, x, y)),
  ];
  el('map-title').textContent = map.title;
  el('objective').textContent = map.objective;
  log(map.title + ' — ' + living('brine').length + ' raiders to defeat.', 'system');
  startRound(true);
}

function startCampaign() {
  state.stats = { kills: 0, losses: 0, damageDealt: 0, heals: 0 };
  state.log = [];
  rngState = 20261214;
  hideOverlay();
  loadMap(0);
  banner('⚓ Map 1 — The Tidegate Causeway');
  sfx.turn();
}

function startRound(first = false) {
  if (!first) state.round++;
  state.queue = initiativeOrder(state).map((u) => u.id);
  state.turnIdx = 0;
  for (const u of state.units) u.done = false;
  log('— Round ' + state.round + ' —', 'system');
  beginTurn();
}

function beginTurn() {
  // Skip the dead; roll into a fresh round when the queue runs out.
  while (state.turnIdx < state.queue.length) {
    const u = activeUnit();
    if (u && u.hp > 0) break;
    state.turnIdx++;
  }
  if (state.turnIdx >= state.queue.length) { startRound(); return; }
  const unit = activeUnit();
  unit.moveLeft = unit.move;
  unit.hasMoved = false;
  unit.hasActed = false;
  state.undo = null;
  state.pathFlash = null;
  if (unit.cdLeft > 0) unit.cdLeft--;
  if (unit.shieldTurns > 0) unit.shieldTurns--;
  if (unit.poisonTurns > 0) {
    unit.poisonTurns--;
    applyDamage(null, unit, 3, 'poison');
    if (checkEnd()) { updateUI(); return; }
    if (unit.hp <= 0) { unit.done = true; state.turnIdx++; beginTurn(); return; }
  }
  if (state.rows[unit.y][unit.x] === 'o' && unit.hp < unit.maxHp) {
    const healed = Math.min(3, unit.maxHp - unit.hp);
    unit.hp += healed;
    floater(unit.x, unit.y, '+' + healed + ' tide', '#22d3ee');
    log(unit.name + ' rests in the tide pool (+' + healed + ' HP).', unit.side);
  }
  state.cursor = { x: unit.x, y: unit.y };
  if (unit.side === 'brine') {
    state.phase = 'enemy';
    banner('☠ ' + unit.label + ' — enemy turn', true, 1100);
    updateUI();
    setTimeout(() => runEnemyTurn(unit), 720);
  } else {
    state.phase = 'player';
    state.mode = 'move';
    banner('⚓ ' + unit.name + ' (' + unit.label + ') — your move', false, 1300);
    sfx.turn();
    updateUI();
  }
}

function endTurn() {
  const unit = activeUnit();
  if (unit) unit.done = true;
  state.turnIdx++;
  state.mode = 'move';
  beginTurn();
}

// ---------- combat resolution ----------

function applyDamage(source, target, amount, cause = '') {
  const dealt = Math.max(0, Math.min(target.hp, amount));
  target.hp -= amount;
  if (source && source.side === 'ward' && target.side === 'brine') state.stats.damageDealt += dealt;
  if (target.hp <= 0) {
    target.hp = 0;
    floater(target.x, target.y, 'DEFEATED', '#f87171', true);
    log(target.name + ' is defeated' + (cause ? ' by ' + cause : '') + '!', target.side === 'brine' ? 'ward' : 'brine');
    sfx.death();
    if (target.side === 'brine') state.stats.kills++; else state.stats.losses++;
  }
  return dealt;
}

function resolveAttack(attacker, defender, opts = {}) {
  const fc = forecast(state, attacker, defender, opts);
  const roll = Math.floor(rng() * 100) + 1;
  sfx.swing();
  if (roll > fc.hit) {
    floater(defender.x, defender.y, 'MISS ' + roll + '>' + fc.hit, '#e7e5e4');
    log(attacker.name + ' misses ' + defender.name + ' (rolled ' + roll + ' vs ' + fc.hit + '%'
      + (fc.reasons.length ? '; ' + fc.reasons.join(', ') : '') + ').', attacker.side);
    sfx.miss();
  } else {
    const crit = rng() < 0.1;
    const dmg = crit ? fc.critDmg : fc.dmg;
    floater(defender.x, defender.y, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#facc15' : '#ffffff', crit);
    log(attacker.name + ' hits ' + defender.name + ' for ' + dmg + (crit ? ' (critical!)' : '')
      + ' — ' + Math.max(0, defender.hp - dmg) + '/' + defender.maxHp + ' HP left.', attacker.side);
    if (crit) sfx.crit(); else sfx.hit();
    applyDamage(attacker, defender, dmg, attacker.weapon.toLowerCase());
    if (attacker.cls === 'hexer' && defender.hp > 0) {
      defender.poisonTurns = Math.max(defender.poisonTurns, 2);
      floater(defender.x, defender.y, 'POISONED', '#4ade80');
      log(defender.name + ' is poisoned (3/turn, 2 turns).', 'brine');
    }
  }
  // Counterattack: a surviving defender in range strikes back at 60%.
  if (defender.hp > 0 && fc.counter > 0 && !opts.noCounter) {
    const counterRoll = Math.floor(rng() * 100) + 1;
    if (counterRoll <= 75) {
      floater(attacker.x, attacker.y, 'counter -' + fc.counter, '#fdba74');
      log(defender.name + ' counterattacks ' + attacker.name + ' for ' + fc.counter + '.', defender.side);
      applyDamage(defender, attacker, fc.counter, 'counterattack');
    } else {
      floater(attacker.x, attacker.y, 'counter missed', '#e7e5e4');
      log(defender.name + "'s counterattack misses.", defender.side);
    }
  }
  attacker.hasActed = true;
  updateUI();
  return fc;
}

function resolveArea(caster, cx, cy, ability) {
  const dmg = ability.id === 'saltbomb' ? 8 : 5;
  sfx.bomb();
  floater(cx, cy, ability.id === 'saltbomb' ? '💥 SALT BOMB' : '✦ SCATTER', '#fdba74', true);
  const hitNames = [];
  for (const t of areaTiles(cx, cy, ability.radius)) {
    const victim = unitAt(state, t.x, t.y);
    if (!victim) continue;
    const dealt = Math.max(1, dmg - (victim.armor + (victim.shieldTurns > 0 ? 3 : 0)));
    floater(victim.x, victim.y, '-' + dealt, victim.side === 'ward' ? '#fca5a5' : '#ffffff');
    hitNames.push(victim.name + ' -' + dealt);
    applyDamage(caster, victim, dealt, ability.name.toLowerCase());
    if (ability.id === 'saltbomb' && victim.hp > 0) victim.poisonTurns = Math.max(victim.poisonTurns, 2);
  }
  log(caster.name + ' uses ' + ability.name + (hitNames.length ? ': ' + hitNames.join(', ') + '.' : ' — hits nobody.'), caster.side);
  caster.hasActed = true;
  caster.cdLeft = ability.cd;
  updateUI();
}

function resolveAbility(unit, tx, ty) {
  const ability = unit.ability;
  if (!ability || unit.cdLeft > 0 || unit.hasActed) return false;
  if (ability.kind === 'self') {
    let shielded = 0;
    for (const ally of living(unit.side)) {
      if (manhattan(unit, ally) <= 1) { ally.shieldTurns = 1; shielded++; floater(ally.x, ally.y, '🛡 +3 armour', '#7dd3fc'); }
    }
    log(unit.name + ' raises Shield Wall over ' + shielded + ' warden(s).', 'ward');
    sfx.shield();
    unit.hasActed = true;
    unit.cdLeft = ability.cd;
  } else if (ability.kind === 'ally') {
    const ally = unitAt(state, tx, ty);
    if (!ally || ally.side !== unit.side || manhattan(unit, ally) > ability.range[1]) return false;
    const healed = Math.min(9, ally.maxHp - ally.hp);
    ally.hp += healed;
    state.stats.heals += healed;
    floater(ally.x, ally.y, '+' + healed + ' HP', '#4ade80', true);
    log(unit.name + ' mends ' + ally.name + ' (+' + healed + ' HP).', 'ward');
    sfx.heal();
    unit.hasActed = true;
    unit.cdLeft = ability.cd;
  } else if (ability.kind === 'target') {
    const foe = unitAt(state, tx, ty);
    if (!foe || !canAttack(state, unit, foe, ability.range)) return false;
    resolveAttack(unit, foe, { ignoreCover: true, dmgBonus: 3 });
    unit.cdLeft = ability.cd;
  } else if (ability.kind === 'area') {
    const d = manhattan(unit, { x: tx, y: ty });
    if (d < ability.range[0] || d > ability.range[1]) return false;
    resolveArea(unit, tx, ty, ability);
  }
  if (checkEnd()) return true;
  afterAction(unit);
  return true;
}

function afterAction(unit) {
  if (state.phase !== 'player') return;
  if (unit.hasActed && unit.hasMoved) {
    log(unit.name + ' has moved and acted — turn ends.', 'system');
    setTimeout(() => { if (activeUnit() === unit && state.phase === 'player') endTurn(); }, 650);
  } else if (unit.hasActed) {
    state.mode = 'move';
    el('hint-line').textContent = unit.name + ' acted — still may move (blue), or press E to end turn.';
  }
  updateUI();
}

function checkEnd() {
  if (living('brine').length === 0) {
    state.phase = 'over';
    sfx.victory();
    if (state.mapIndex === 0) {
      showOverlay('⚓ Causeway held!',
        'The raiding party breaks on the causeway. Survivors heal half their missing HP, '
        + 'then the ward marches on the Kiln Flats, where 8 more raiders wait.',
        'March to Map 2 — Kiln Flats →', () => {
          const carry = {};
          for (const u of living('ward')) carry[u.cls] = u.hp;
          hideOverlay();
          loadMap(1, carry);
          banner('⚓ Map 2 — Kiln Flats Ambush');
        });
    } else {
      showOverlay('🏆 SALTWARDEN VICTORY',
        'Both maps cleared in ' + state.round + ' rounds on the Kiln Flats. The tidegate is safe, '
        + 'the salt pans glitter, and the brine raiders will think twice next tide.',
        '⚑ Play a new campaign', startCampaign);
    }
    updateUI();
    return true;
  }
  if (living('ward').length === 0) {
    state.phase = 'over';
    sfx.defeat();
    showOverlay('☠ The raid prevails',
      'All five wardens have fallen on ' + MAPS[state.mapIndex].title + '. '
      + 'Use marsh cover, focus the Hexers first, and never let the Brute counter your Slinger.',
      '↺ Retry this map', () => { hideOverlay(); loadMap(state.mapIndex); });
    updateUI();
    return true;
  }
  return false;
}

// ---------- enemy turn ----------

function runEnemyTurn(unit) {
  if (state.phase !== 'enemy' || unit.hp <= 0) return;
  const plan = planEnemyTurn(state, unit);
  const finish = () => {
    if (checkEnd()) return;
    setTimeout(() => { if (activeUnit() === unit) endTurn(); }, 620);
  };
  if (plan.moveTo) {
    const reach = reachableTiles(state, unit);
    state.pathFlash = pathTo(reach, plan.moveTo.x, plan.moveTo.y);
    unit.x = plan.moveTo.x;
    unit.y = plan.moveTo.y;
    unit.hasMoved = true;
    log(unit.label + ' ' + plan.note + '.', 'brine');
    sfx.move();
    updateUI();
  }
  setTimeout(() => {
    if (plan.target && plan.target.hp > 0 && canAttack(state, unit, plan.target)) {
      resolveAttack(unit, plan.target);
    } else if (!plan.moveTo) {
      log(unit.label + ' holds position.', 'brine');
      unit.hasActed = true;
    }
    updateUI();
    finish();
  }, plan.moveTo ? 640 : 320);
}

// ---------- player input ----------

function currentOverlays() {
  const unit = activeUnit();
  const view = { moveTiles: null, attackTiles: null, areaTiles: null, path: state.pathFlash };
  if (!unit || unit.hp <= 0) return view;
  if (state.phase === 'player' && unit.side === 'ward') {
    if (!unit.hasMoved) view.moveTiles = reachableTiles(state, unit);
    if (!unit.hasActed) {
      if (state.mode === 'weapon' || state.mode === 'move') view.attackTiles = attackTiles(state, unit);
      if (state.mode === 'ability' && unit.ability && unit.ability.kind === 'area' && state.hover) {
        view.areaTiles = areaTiles(state.hover.x, state.hover.y, unit.ability.radius);
      }
      if (state.mode === 'ability' && unit.ability && unit.ability.range) {
        view.attackTiles = attackTiles(state, { ...unit, range: unit.ability.range });
      }
    }
  }
  return view;
}

function clickTile(x, y) {
  if (state.phase !== 'player') return false;
  const unit = activeUnit();
  if (!unit || unit.side !== 'ward') return false;
  state.cursor = { x, y };
  const clicked = unitAt(state, x, y);

  if (state.mode === 'ability' && !unit.hasActed && unit.ability) {
    if (resolveAbility(unit, x, y)) return true;
    // fall through: clicking elsewhere cancels targeting into a move/attack
    state.mode = unit.hasMoved ? 'weapon' : 'move';
  }
  if (!unit.hasActed && clicked && clicked.side === 'brine' && canAttack(state, unit, clicked)) {
    resolveAttack(unit, clicked);
    if (!checkEnd()) afterAction(unit);
    return true;
  }
  if (!unit.hasMoved) {
    const reach = reachableTiles(state, unit);
    const node = reach.get(key(x, y));
    if (node && (x !== unit.x || y !== unit.y)) {
      state.undo = { x: unit.x, y: unit.y, moveLeft: unit.moveLeft };
      state.pathFlash = pathTo(reach, x, y);
      unit.x = x; unit.y = y;
      unit.moveLeft -= node.cost;
      unit.hasMoved = true;
      const terr = terrainAt(state, x, y);
      log(unit.name + ' moves to ' + String.fromCharCode(65 + x) + (y + 1) + ' (' + terr.name.toLowerCase() + ').', 'ward');
      sfx.move();
      if (unit.hasActed) afterAction(unit);
      else state.mode = 'weapon';
      updateUI();
      return true;
    }
  }
  if (clicked === unit) { // clicking yourself toggles weapon targeting
    state.mode = state.mode === 'weapon' ? 'move' : 'weapon';
    sfx.select();
    updateUI();
    return true;
  }
  if (clicked) {
    showUnitInfo(clicked);
    return true;
  }
  return false;
}

function showUnitInfo(unit) {
  state.inspectId = unit.id;
  updateUI();
  setTimeout(() => { if (state.inspectId === unit.id) { state.inspectId = null; updateUI(); } }, 2600);
}

function canvasTile(event) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) / rect.width * GRID_W);
  const y = Math.floor((event.clientY - rect.top) / rect.height * GRID_H);
  if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return null;
  return { x, y };
}

canvas.addEventListener('mousemove', (event) => {
  const t = canvasTile(event);
  state.hover = t;
  updateForecast();
  updateTileReadout();
});
canvas.addEventListener('mouseleave', () => { state.hover = null; updateForecast(); });
canvas.addEventListener('click', (event) => {
  const t = canvasTile(event);
  if (t) clickTile(t.x, t.y);
});
canvas.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (state.mode === 'ability') { state.mode = 'move'; updateUI(); }
});

document.addEventListener('keydown', (event) => {
  const k = event.key.toLowerCase();
  if (k === 'h') { toggleHelp(); return; }
  if (k === 'm') { toggleSound(); return; }
  if (!el('help').hidden) { if (k === 'escape') toggleHelp(false); return; }
  if (k === 'r') { restartMap(); return; }
  if (state.phase !== 'player') return;
  const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (moves[k]) {
    event.preventDefault();
    state.cursor = {
      x: Math.max(0, Math.min(GRID_W - 1, state.cursor.x + moves[k][0])),
      y: Math.max(0, Math.min(GRID_H - 1, state.cursor.y + moves[k][1])),
    };
    state.hover = { ...state.cursor };
    updateForecast();
    updateTileReadout();
  } else if (k === 'enter' || k === ' ') {
    event.preventDefault();
    clickTile(state.cursor.x, state.cursor.y);
  } else if (k === '1') setMode('weapon');
  else if (k === '2') setMode('ability');
  else if (k === 'escape') { state.mode = 'move'; updateUI(); }
  else if (k === 'u') undoMove();
  else if (k === 'e') endTurnByPlayer();
});

function setMode(mode) {
  const unit = activeUnit();
  if (!unit || state.phase !== 'player') return;
  if (mode === 'ability') {
    if (!unit.ability || unit.cdLeft > 0 || unit.hasActed) return;
    if (unit.ability.kind === 'self') { resolveAbility(unit, unit.x, unit.y); return; }
  }
  state.mode = mode;
  sfx.select();
  updateUI();
}

function undoMove() {
  const unit = activeUnit();
  if (!unit || state.phase !== 'player' || !state.undo || unit.hasActed) return;
  unit.x = state.undo.x; unit.y = state.undo.y;
  unit.moveLeft = state.undo.moveLeft;
  unit.hasMoved = false;
  state.undo = null;
  state.pathFlash = null;
  state.mode = 'move';
  log(unit.name + ' undoes the move.', 'system');
  sfx.select();
  updateUI();
}

function endTurnByPlayer() {
  if (state.phase !== 'player') return;
  const unit = activeUnit();
  log(unit.name + ' waits. Turn passes.', 'system');
  endTurn();
}

function restartMap() {
  hideOverlay();
  loadMap(state.mapIndex);
  banner('↺ ' + MAPS[state.mapIndex].title + ' — restarted');
}

function toggleHelp(force) {
  const help = el('help');
  help.hidden = force !== undefined ? !force : !help.hidden;
}
function toggleSound() {
  setMuted(!isMuted());
  el('btn-sound').textContent = isMuted() ? '🔇 Muted (M)' : '🔊 Sound (M)';
  if (!isMuted()) sfx.select();
}

// ---------- DOM panels ----------

function unitCardHTML(unit, title) {
  const status = [
    unit.poisonTurns > 0 ? '☠ poisoned ' + unit.poisonTurns + ' turn(s)' : '',
    unit.shieldTurns > 0 ? '🛡 shield wall +3 armour' : '',
    unit.cdLeft > 0 && unit.ability ? '⏳ ' + unit.ability.name + ' ready in ' + unit.cdLeft : '',
  ].filter(Boolean).join(' · ');
  return '<div class="head"><div class="chip" style="background:' + unit.color + '">' + unit.glyph + '</div>'
    + '<div><div class="name">' + unit.name + '</div><div class="cls">' + title + ' · ' + unit.label + '</div></div></div>'
    + '<div class="hpbar"><i style="width:' + Math.max(0, unit.hp / unit.maxHp * 100) + '%"></i></div>'
    + '<div class="grid"><span>HP <b>' + unit.hp + '/' + unit.maxHp + '</b></span>'
    + '<span>Move <b>' + unit.move + '</b> tiles</span>'
    + '<span>' + unit.weapon + ' <b>' + unit.dmg + ' dmg</b></span>'
    + '<span>Range <b>' + unit.range[0] + '–' + unit.range[1] + '</b> · hit ' + unit.hit + '%</span>'
    + '<span>Armour <b>' + unit.armor + (unit.shieldTurns > 0 ? ' (+3 shield)' : '') + '</b></span>'
    + '<span>Speed <b>' + unit.speed + '</b> (initiative)</span></div>'
    + '<p class="blurb">' + unit.blurb + '</p>'
    + '<div class="status-line">' + status + '</div>';
}

function updateUI() {
  const unit = activeUnit();
  el('stat-map').textContent = 'Map ' + (state.mapIndex + 1) + '/2';
  el('stat-round').textContent = 'Round ' + state.round;
  el('stat-ward').textContent = living('ward').length + ' wardens';
  el('stat-brine').textContent = living('brine').length + ' raiders';

  // Turn order: queue order, active highlighted, finished dimmed.
  const orderEl = el('turn-order');
  orderEl.innerHTML = state.queue.map((id, i) => {
    const u = state.units.find((x) => x.id === id);
    if (!u) return '';
    const cls = [i === state.turnIdx && u.hp > 0 ? 'active' : '', u.done && u.hp > 0 ? 'done' : '', u.hp <= 0 ? 'dead' : ''].join(' ');
    return '<li class="' + cls + '"><span class="chip" style="background:' + u.color + '">' + u.glyph + '</span>'
      + '<span class="who">' + u.name + '</span>'
      + '<span class="tag ' + u.side + '">' + (u.side === 'ward' ? 'WARD' : 'BRINE') + '</span>'
      + '<span class="hp">' + Math.max(0, u.hp) + ' HP</span></li>';
  }).join('');

  const inspect = state.inspectId ? state.units.find((u) => u.id === state.inspectId) : null;
  const shown = inspect || unit;
  if (shown) {
    el('unit-card').innerHTML = unitCardHTML(shown,
      inspect ? 'Inspecting' : shown.side === 'ward' ? 'Your move' : 'Enemy turn');
  }

  // Action buttons reflect what the active warden can still do.
  const actions = el('actions');
  if (unit && unit.side === 'ward' && state.phase === 'player') {
    const ab = unit.ability;
    actions.innerHTML =
      '<button type="button" id="act-move" class="' + (state.mode === 'move' ? 'armed' : '') + '" '
      + (unit.hasMoved ? 'disabled' : '') + '>👣 Move <small>' + (unit.hasMoved ? 'already moved this turn'
        : 'blue tiles, up to ' + unit.move + ' movement (marsh/dune cost 2)') + '</small></button>'
      + '<button type="button" id="act-weapon" class="' + (state.mode === 'weapon' ? 'armed' : '') + '" '
      + (unit.hasActed ? 'disabled' : '') + '>⚔ ' + unit.weapon + ' (1) <small>' + unit.dmg
      + ' dmg · range ' + unit.range[0] + '–' + unit.range[1] + ' · click a raider in red</small></button>'
      + (ab ? '<button type="button" id="act-ability" class="' + (state.mode === 'ability' ? 'armed' : '') + '" '
        + (unit.hasActed || unit.cdLeft > 0 ? 'disabled' : '') + '>✦ ' + ab.name + ' (2)'
        + (unit.cdLeft > 0 ? ' — cooldown ' + unit.cdLeft : '') + '<small>' + ab.text + '</small></button>' : '');
    const moveBtn = el('act-move'), weaponBtn = el('act-weapon'), abilityBtn = el('act-ability');
    if (moveBtn) moveBtn.onclick = () => setMode('move');
    if (weaponBtn) weaponBtn.onclick = () => setMode('weapon');
    if (abilityBtn) abilityBtn.onclick = () => setMode('ability');
    el('hint-line').textContent = state.mode === 'ability'
      ? '✦ ' + ab.name + ': click a target tile · Esc/right-click cancels'
      : unit.hasActed && !unit.hasMoved ? unit.name + ' acted — still may move, or press E.'
      : 'Click a blue tile to move · red = weapon range · hover a raider for the forecast';
  } else {
    actions.innerHTML = '<button type="button" disabled>' + (state.phase === 'over'
      ? 'Battle over' : '☠ Enemy is moving…') + '<small>Watch the turn order — your wardens act on their initiative.</small></button>';
  }
  el('btn-undo').disabled = !(state.phase === 'player' && state.undo && unit && !unit.hasActed);
  el('btn-wait').disabled = state.phase !== 'player';
  el('log').innerHTML = state.log.slice(0, 5).map((entry) =>
    '<li class="' + entry.kind + '">' + entry.text + '</li>').join('');
  updateForecast();
  updateTileReadout();
}

function updateTileReadout() {
  const t = state.hover || state.cursor;
  if (!t) { el('tile-readout').textContent = ''; return; }
  const terr = terrainAt(state, t.x, t.y);
  const occupant = unitAt(state, t.x, t.y);
  el('tile-readout').textContent = String.fromCharCode(65 + t.x) + (t.y + 1) + ' · ' + terr.name
    + (terr.cover ? ' (+' + terr.cover + ' cover)' : '')
    + (occupant ? ' · ' + occupant.name + ' ' + occupant.hp + '/' + occupant.maxHp + ' HP' : '');
}

function updateForecast() {
  const box = el('forecast');
  const unit = activeUnit();
  const t = state.hover;
  if (!unit || !t || state.phase !== 'player' || unit.side !== 'ward' || unit.hasActed) {
    box.hidden = true;
    return;
  }
  const target = unitAt(state, t.x, t.y);
  if (state.mode === 'ability' && unit.ability) {
    const ab = unit.ability;
    if (ab.kind === 'area') {
      const d = manhattan(unit, t);
      if (d >= ab.range[0] && d <= ab.range[1]) {
        const victims = areaTiles(t.x, t.y, ab.radius)
          .map((tile) => unitAt(state, tile.x, tile.y)).filter(Boolean);
        box.innerHTML = '<span class="big">✦ ' + ab.name + ' forecast</span><br>'
          + (victims.length
            ? victims.map((v) => (v.side === 'ward' ? '⚠ FRIEND ' : '☠ ') + '<b>' + v.name + '</b> takes '
              + Math.max(1, (ab.id === 'saltbomb' ? 8 : 5) - v.armor) + ' (' + v.hp + ' HP)').join('<br>')
            : 'No unit in the blast cross.')
          + '<br>Click to loose it. Friendly fire is real.';
        box.hidden = false;
        return;
      }
    }
    if (ab.kind === 'ally' && target && target.side === 'ward') {
      box.innerHTML = '<span class="big">✦ Mend ' + target.name + '</span><br>Restores <b>'
        + Math.min(9, target.maxHp - target.hp) + ' HP</b> (' + target.hp + ' → '
        + Math.min(target.maxHp, target.hp + 9) + '/' + target.maxHp + '). Click to mend.';
      box.hidden = false;
      return;
    }
    if (ab.kind === 'target' && target && canAttack(state, unit, target, ab.range)) {
      const fc = forecast(state, unit, target, { ignoreCover: true, dmgBonus: 3 });
      box.innerHTML = forecastHTML(unit, target, fc, ab.name);
      box.hidden = false;
      return;
    }
  }
  if (target && target.side === 'brine' && canAttack(state, unit, target)) {
    box.innerHTML = forecastHTML(unit, target, forecast(state, unit, target), unit.weapon);
    box.hidden = false;
    return;
  }
  box.hidden = true;
}

function forecastHTML(attacker, defender, fc, weaponName) {
  return '<span class="big">⚔ ' + attacker.name + ' → ' + defender.name + '</span><br>'
    + weaponName + ': <b>' + fc.hit + '% to hit</b> for <b>' + fc.dmg + ' damage</b>'
    + ' (crit ' + fc.critDmg + ')'
    + (fc.lethal ? ' <span class="lethal">— LETHAL</span>' : ' — leaves ' + (defender.hp - fc.dmg) + ' HP')
    + '<br>' + (fc.reasons.length ? 'Why: ' + fc.reasons.join(', ') + '. ' : '')
    + (fc.counter > 0 ? 'Counterattack: <b>' + fc.counter + ' damage</b> back at 75%.'
      : 'No counterattack — out of their range.')
    + '<br>Click to strike.';
}

function showOverlay(title, text, buttonText, onClick) {
  el('overlay-title').textContent = title;
  el('overlay-text').textContent = text;
  el('overlay-stats').innerHTML =
    '<div class="stat ward"><span>' + state.stats.kills + '</span><label>raiders defeated</label></div>'
    + '<div class="stat brine"><span>' + state.stats.losses + '</span><label>wardens lost</label></div>'
    + '<div class="stat"><span>' + state.stats.damageDealt + '</span><label>damage dealt</label></div>'
    + '<div class="stat"><span>' + state.stats.heals + '</span><label>HP mended</label></div>';
  const button = el('overlay-button');
  button.textContent = buttonText;
  button.className = 'primary';
  button.onclick = onClick;
  el('overlay').hidden = false;
}
function hideOverlay() { el('overlay').hidden = true; }

el('btn-help').onclick = () => toggleHelp();
el('help-close').onclick = () => toggleHelp(false);
el('btn-sound').onclick = toggleSound;
el('btn-restart').onclick = restartMap;
el('btn-campaign').onclick = startCampaign;
el('btn-undo').onclick = undoMove;
el('btn-wait').onclick = endTurnByPlayer;

// ---------- render loop ----------

function frame(now) {
  const unit = activeUnit();
  const overlays = currentOverlays();
  state.floaters = state.floaters.filter((f) => now - f.born < 1150);
  drawBoard(ctx, state, {
    tile: TILE, now,
    hover: state.hover, cursor: state.phase === 'player' ? state.cursor : null,
    moveTiles: overlays.moveTiles, attackTiles: overlays.attackTiles,
    areaTiles: overlays.areaTiles, path: overlays.path,
    activeId: unit ? unit.id : null, floaters: state.floaters,
  });
  requestAnimationFrame(frame);
}

// ---------- screenshot scenarios & self-test (real game states) ----------

function moveUnit(cls, x, y, hp, nth = 0) {
  const matches = state.units.filter((u) => u.cls === cls);
  const u = matches[nth];
  if (!u) return null;
  u.x = x; u.y = y;
  if (hp !== undefined) u.hp = hp;
  return u;
}
function forceActive(unit, round) {
  state.round = round;
  const rest = initiativeOrder(state).filter((u) => u.id !== unit.id);
  state.queue = [unit.id, ...rest.map((u) => u.id)];
  state.turnIdx = 0;
  for (const u of state.units) u.done = false;
  unit.moveLeft = unit.move;
  unit.hasMoved = false;
  unit.hasActed = false;
  state.phase = unit.side === 'ward' ? 'player' : 'enemy';
  state.cursor = { x: unit.x, y: unit.y };
}

function scenario(name) {
  if (name === 'shot1' || name === 'shot2') {
    loadMap(0);
    moveUnit('warden', 6, 3, 22); moveUnit('lancer', 6, 5, 17);
    moveUnit('slinger', 5, 4, 18); moveUnit('tidecaller', 4, 4, 15);
    moveUnit('sapper', 5, 6, 20);
    moveUnit('brute', 8, 4, 26); moveUnit('raider', 8, 3, 13, 0);
    moveUnit('raider', 9, 5, 20, 1); moveUnit('raider', 10, 5, 9, 2);
    moveUnit('harpooner', 10, 2, 17, 0); moveUnit('harpooner', 11, 6, 12, 1);
    moveUnit('hexer', 10, 4, 16);
    const warden = state.units.find((u) => u.cls === 'warden');
    warden.poisonTurns = 1;
    state.log = [
      { text: 'Brine Hexer poisons Mara Voss (3/turn, 2 turns).', kind: 'brine' },
      { text: 'Ilya Ren hits Brine Raider for 7 — 13/20 HP left.', kind: 'ward' },
      { text: 'Hull Brute advances into marsh reeds cover.', kind: 'brine' },
      { text: '— Round 3 —', kind: 'system' },
    ];
    if (name === 'shot1') {
      const slinger = state.units.find((u) => u.cls === 'slinger');
      forceActive(slinger, 3);
      state.mode = 'weapon';
      state.hover = { x: 8, y: 4 };
      banner('⚓ Pippa Sol (Slinger) — your move', false, 60000);
    } else {
      const sapper = state.units.find((u) => u.cls === 'sapper');
      sapper.x = 6; sapper.y = 6;
      forceActive(sapper, 3);
      state.mode = 'ability';
      state.hover = { x: 8, y: 5 };
      banner('✦ Tomas Rye — Salt Bomb targeting', false, 60000);
    }
    updateUI();
  } else if (name === 'shot3') {
    const carry = { warden: 24, lancer: 18, slinger: 14, tidecaller: 19, sapper: 16 };
    loadMap(1, carry);
    moveUnit('warden', 5, 4); moveUnit('lancer', 6, 3); moveUnit('slinger', 4, 6);
    moveUnit('tidecaller', 4, 4); moveUnit('sapper', 5, 6);
    moveUnit('brute', 8, 4, 31); moveUnit('raider', 8, 2, 15, 0);
    moveUnit('raider', 9, 6, 20, 1); moveUnit('raider', 10, 5, 11, 2);
    moveUnit('hexer', 10, 4, 16, 0); moveUnit('hexer', 11, 3, 10, 1);
    state.log = [
      { text: 'Sef Anaya mends Mara Voss (+7 HP).', kind: 'ward' },
      { text: 'Harpooner hits Pippa Sol for 7 — 7/18 HP left.', kind: 'brine' },
      { text: 'Tomas Rye uses Salt Bomb: Hull Brute -5, Brine Raider -7.', kind: 'ward' },
      { text: '— Round 2 —', kind: 'system' },
    ];
    const brute = state.units.find((u) => u.cls === 'brute');
    forceActive(brute, 2);
    state.hover = { x: 8, y: 4 };
    banner('☠ Hull Brute — enemy turn', true, 60000);
    updateUI();
  } else if (name === 'shot4') {
    loadMap(1, { warden: 26, lancer: 20, slinger: 15, tidecaller: 19, sapper: 18 });
    moveUnit('warden', 7, 4); moveUnit('lancer', 8, 3); moveUnit('slinger', 6, 6);
    moveUnit('tidecaller', 6, 4); moveUnit('sapper', 7, 6);
    for (const u of living('brine')) u.hp = 0;
    state.round = 6;
    state.stats = { kills: 15, losses: 0, damageDealt: 214, heals: 27 };
    state.log = [{ text: 'Hull Brute is defeated by salt bomb!', kind: 'ward' }];
    forceActive(state.units.find((u) => u.cls === 'warden'), 6);
    state.phase = 'over';
    banner('🏆 The Kiln Flats are ours!', false, 60000);
    showOverlay('🏆 SALTWARDEN VICTORY',
      'Both maps cleared. The tidegate is safe, the salt pans glitter, and the brine '
      + 'raiders will think twice next tide. All five wardens stand.',
      '⚑ Play a new campaign', startCampaign);
    updateUI();
  }
}

function selfTest() {
  const results = [];
  const check = (name, cond) => results.push((cond ? 'PASS ' : 'FAIL ') + name);
  loadMap(0);
  const warden = state.units.find((u) => u.cls === 'warden');
  const brute = state.units.find((u) => u.cls === 'brute');
  const slinger = state.units.find((u) => u.cls === 'slinger');
  const reach = reachableTiles(state, warden);
  check('reachable includes own tile', reach.has(key(warden.x, warden.y)));
  check('reachable excludes reef rock', ![...reach.values()].some((t) => state.rows[t.y][t.x] === '#'));
  check('initiative fastest first', initiativeOrder(state)[0].speed >= initiativeOrder(state)[1].speed);
  check('slinger cannot attack adjacent (min range 2)', !canAttack(state, { ...slinger, x: 8, y: 4 }, brute));
  check('slinger can attack at range 3', canAttack(state, { ...slinger, x: 6, y: 4 }, brute));
  const marshFoe = { ...brute, x: 9, y: 6 };
  const fcCover = forecast(state, { ...slinger, x: 6, y: 6 }, marshFoe);
  check('forecast applies marsh cover', fcCover.reasons.some((r) => r.includes('cover')));
  check('area cross has 5 tiles', areaTiles(6, 4, 1).length === 5);
  const plan = planEnemyTurn(state, brute);
  check('AI plans a move or target', Boolean(plan && (plan.moveTo || plan.target)));
  // Live controls through the real click path.
  forceActive(slinger, 1);
  state.mode = 'move';
  const before = { x: slinger.x, y: slinger.y };
  const moved = clickTile(3, 6);
  check('click moves active warden', moved && (slinger.x !== before.x || slinger.y !== before.y));
  undoMove();
  check('undo restores position', slinger.x === before.x && slinger.y === before.y);
  clickTile(3, 6);
  const tidecaller = state.units.find((u) => u.cls === 'tidecaller');
  tidecaller.hp = 10;
  forceActive(tidecaller, 1);
  setMode('ability');
  const healed = clickTile(tidecaller.x, tidecaller.y);
  check('mend heals via ability click', healed && tidecaller.hp === 19);
  const lancer = state.units.find((u) => u.cls === 'lancer');
  forceActive(warden, 1);
  setMode('ability'); // shield wall resolves immediately
  check('shield wall applies armour buff', warden.shieldTurns > 0 && lancer !== null);
  const raider = state.units.find((u) => u.cls === 'raider');
  raider.x = warden.x + 1; raider.y = warden.y; raider.hp = 30; raider.maxHp = 30;
  forceActive(warden, 1);
  warden.hasActed = false;
  const hpBefore = raider.hp;
  clickTile(raider.x, raider.y);
  check('click attacks adjacent raider or logs a miss', warden.hasActed && (raider.hp < hpBefore || state.log[0].text.includes('miss')));
  endTurnByPlayer();
  check('end turn advances initiative', activeUnit() !== warden);
  toggleHelp(true);
  check('help opens', !el('help').hidden);
  toggleHelp(false);
  toggleSound();
  check('sound toggles mute', isMuted());
  toggleSound();
  const sapper = state.units.find((u) => u.cls === 'sapper');
  sapper.x = 6; sapper.y = 6; sapper.cdLeft = 0;
  const bombTarget = state.units.find((u) => u.cls === 'brute');
  bombTarget.x = 8; bombTarget.y = 5;
  const bruteHp = bombTarget.hp;
  forceActive(sapper, 1);
  setMode('ability');
  clickTile(8, 5);
  check('salt bomb area damage + cooldown', bombTarget.hp < bruteHp && sapper.cdLeft === 3);
  const lancerUnit = state.units.find((u) => u.cls === 'lancer');
  lancerUnit.x = 6; lancerUnit.y = 3; lancerUnit.cdLeft = 0;
  const pierceTarget = state.units.find((u) => u.cls === 'hexer');
  pierceTarget.x = 8; pierceTarget.y = 3;
  forceActive(lancerUnit, 1);
  setMode('ability');
  clickTile(8, 3);
  check('piercing gaff resolves + cooldown', lancerUnit.hasActed && lancerUnit.cdLeft === 2);
  restartMap();
  check('restart map restores both forces', living('ward').length === 5 && living('brine').length === 7);
  startCampaign();
  check('new campaign resets to map 1 round 1', state.mapIndex === 0 && state.round === 1);
  const passed = results.filter((r) => r.startsWith('PASS')).length;
  const div = document.createElement('div');
  div.id = 'test-results';
  div.textContent = 'SELFTEST ' + passed + '/' + results.length + '\n' + results.join('\n');
  div.style.cssText = 'position:fixed;inset:auto 12px 12px 12px;z-index:99;background:#111827;color:#a7f3d0;'
    + 'font:13px monospace;white-space:pre-wrap;padding:12px;border-radius:10px;max-height:46vh;overflow:auto';
  document.body.appendChild(div);
  document.title = 'SELFTEST ' + passed + '/' + results.length;
  return results;
}

window.SALTWARDEN = { state, clickTile, setMode, undoMove, endTurnByPlayer, startCampaign, scenario, selfTest, activeUnit };

const hash = location.hash.replace('#', '');
if (hash.startsWith('shot')) scenario(hash);
else if (hash === 'test') { startCampaign(); selfTest(); }
else startCampaign();
requestAnimationFrame(frame);
