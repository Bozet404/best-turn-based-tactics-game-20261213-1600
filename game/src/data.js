// SALTWARDEN — static data: terrain, unit classes and the two campaign maps.
// Everything the rules and the renderer need to know about the world lives
// here, so balancing a class or repainting a map never touches game logic.

export const GRID_W = 13;
export const GRID_H = 9;

export const TERRAIN = {
  '.': { name: 'Salt pan', cost: 1, cover: 0, blocks: false, tint: '#f2dfae', edge: '#e3c98d' },
  '=': { name: 'Causeway', cost: 1, cover: 0, blocks: false, tint: '#e8cf9c', edge: '#d9ba7c' },
  '~': { name: 'Marsh reeds', cost: 2, cover: 20, blocks: false, tint: '#9fc98f', edge: '#7fb069' },
  '^': { name: 'Dune crest', cost: 2, cover: 10, blocks: false, tint: '#f7c873', edge: '#e09f3e' },
  'o': { name: 'Tide pool', cost: 1, cover: 0, blocks: false, tint: '#8fd0d8', edge: '#4fa8b5' },
  '#': { name: 'Reef rock', cost: 99, cover: 0, blocks: true, tint: '#b08968', edge: '#7f5539' },
};

// side: 'ward' = the player's Saltwardens, 'brine' = the raiders.
// range is [min, max] in Manhattan tiles. speed sets initiative order.
export const CLASSES = {
  warden: {
    label: 'Warden', side: 'ward', hp: 30, move: 4, speed: 6, dmg: 9,
    range: [1, 1], hit: 90, armor: 2, glyph: 'W', color: '#0f766e', dark: '#134e4a',
    weapon: 'Tide maul', blurb: 'Front line. Holds the causeway and shields neighbours.',
    ability: { id: 'shieldwall', name: 'Shield Wall', cd: 3, kind: 'self',
      text: 'You and adjacent allies gain +3 armour until your next turn.' },
  },
  lancer: {
    label: 'Lancer', side: 'ward', hp: 22, move: 5, speed: 9, dmg: 8,
    range: [1, 2], hit: 88, armor: 1, glyph: 'L', color: '#b45309', dark: '#78350f',
    weapon: 'Gaff lance', blurb: 'Fast striker who pokes over the front rank.',
    ability: { id: 'pierce', name: 'Piercing Gaff', cd: 2, kind: 'target', range: [1, 2],
      text: 'Strike one foe at range 1-2, ignoring cover, +3 damage.' },
  },
  slinger: {
    label: 'Slinger', side: 'ward', hp: 18, move: 4, speed: 8, dmg: 7,
    range: [2, 3], hit: 85, armor: 0, glyph: 'S', color: '#7c3aed', dark: '#4c1d95',
    weapon: 'Salt sling', blurb: 'Lobs salt shot over reef and reeds. Weak up close.',
    ability: { id: 'scatter', name: 'Scatter Stones', cd: 3, kind: 'area', range: [2, 3], radius: 1,
      text: 'Hail of stones: 5 damage to every unit in a cross. Friendly fire!' },
  },
  tidecaller: {
    label: 'Tidecaller', side: 'ward', hp: 19, move: 4, speed: 7, dmg: 5,
    range: [1, 2], hit: 86, armor: 0, glyph: 'T', color: '#0369a1', dark: '#0c4a6e',
    weapon: 'Brine lash', blurb: 'Healer of the ward. Keeps the line standing.',
    ability: { id: 'mend', name: 'Mend', cd: 2, kind: 'ally', range: [0, 3],
      text: 'Restore 9 HP to an ally within 3 tiles (or yourself).' },
  },
  sapper: {
    label: 'Sapper', side: 'ward', hp: 20, move: 4, speed: 5, dmg: 6,
    range: [2, 3], hit: 84, armor: 1, glyph: 'P', color: '#be123c', dark: '#881337',
    weapon: 'Powder flask', blurb: 'Area denial with salt-powder bombs.',
    ability: { id: 'saltbomb', name: 'Salt Bomb', cd: 3, kind: 'area', range: [2, 3], radius: 1,
      text: '8 damage in a cross and leaves burning salt: 2 poison. Friendly fire!' },
  },
  raider: {
    label: 'Brine Raider', side: 'brine', hp: 20, move: 4, speed: 7, dmg: 7,
    range: [1, 1], hit: 86, armor: 1, glyph: 'R', color: '#991b1b', dark: '#450a0a',
    weapon: 'Hook knife', blurb: 'Boards fast, hits the softest target it can reach.',
    ability: null,
  },
  harpooner: {
    label: 'Harpooner', side: 'brine', hp: 17, move: 4, speed: 8, dmg: 7,
    range: [2, 3], hit: 84, armor: 0, glyph: 'H', color: '#9a3412', dark: '#431407',
    weapon: 'Harpoon', blurb: 'Pins wardens from the reeds.',
    ability: null,
  },
  brute: {
    label: 'Hull Brute', side: 'brine', hp: 38, move: 3, speed: 4, dmg: 11,
    range: [1, 1], hit: 82, armor: 3, glyph: 'B', color: '#581c87', dark: '#2e1065',
    weapon: 'Anchor chain', blurb: 'A walking reef. Slow, armoured, devastating.',
    ability: null,
  },
  hexer: {
    label: 'Brine Hexer', side: 'brine', hp: 16, move: 4, speed: 9, dmg: 5,
    range: [1, 2], hit: 88, armor: 0, glyph: 'X', color: '#166534', dark: '#052e16',
    weapon: 'Venom dart', blurb: 'Poisons wardens and lets the salt do the rest.',
    ability: { id: 'venom', name: 'Venom', cd: 0, kind: 'target', range: [1, 2],
      text: 'Hits apply 3 poison for 2 turns.' },
  },
};

export const WARD_NAMES = {
  warden: 'Mara Voss', lancer: 'Ilya Ren', slinger: 'Pippa Sol',
  tidecaller: 'Sef Anaya', sapper: 'Tomas Rye',
};

// Two hand-built maps. Rows are terrain characters; spawns are [class, x, y].
export const MAPS = [
  {
    id: 'tidegate',
    title: 'Map 1 — The Tidegate Causeway',
    objective: 'Break the raiding party holding the causeway. Defeat all 7 brine raiders.',
    rows: [
      '....~~...^^..',
      '..#..~~..#...',
      '....====..~..',
      '.^^.====.##..',
      '....====..o..',
      '..o.====.....',
      '....~~..#^^..',
      '.#..~~.......',
      '....^^...~~..',
    ],
    ward: [['warden', 1, 4], ['lancer', 2, 3], ['slinger', 1, 6], ['tidecaller', 1, 2], ['sapper', 2, 5]],
    brine: [['raider', 10, 3], ['raider', 10, 5], ['harpooner', 11, 2], ['harpooner', 11, 6],
      ['hexer', 12, 4], ['brute', 9, 4], ['raider', 11, 4]],
  },
  {
    id: 'kilnflats',
    title: 'Map 2 — Kiln Flats Ambush',
    objective: 'The raiders regroup at the salt kilns. Defeat all 8 and end the raid.',
    rows: [
      '..^^..#...~~.',
      '.....##..~...',
      '.~~......#^^.',
      '.~~..oo......',
      '....====.##..',
      '..#..====....',
      '.....oo..~~..',
      '.^^..#...~~..',
      '......#......',
    ],
    ward: [['warden', 1, 4], ['lancer', 2, 2], ['slinger', 1, 7], ['tidecaller', 0, 4], ['sapper', 2, 6]],
    brine: [['brute', 9, 4], ['raider', 10, 2], ['raider', 10, 6], ['harpooner', 12, 1],
      ['harpooner', 12, 7], ['hexer', 11, 4], ['raider', 9, 7], ['hexer', 12, 4]],
  },
];
