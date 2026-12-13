// The cove's twelve residents. depth: 0 shallows, 1 mid-water, 2 the deep shelf.
// hours: which third of the day they feed in (0 dawn, 1 midday, 2 dusk).
// fight: how hard they pull; coins: base price per kilogram at the dock stall.
export const SPECIES = [
  { id: 'minnow',   name: 'Lantern Minnow',  depth: 0, hours: [0, 1, 2], rarity: 0, kg: [0.05, 0.3],  fight: 0.25, coins: 14,  body: '#ffd166', fin: '#f4a261', belly: '#fff3d6', shape: 'slim' },
  { id: 'perch',    name: 'Copper Perch',    depth: 0, hours: [0, 1],    rarity: 0, kg: [0.2, 0.9],   fight: 0.4,  coins: 18,  body: '#e07a3f', fin: '#9c4a1f', belly: '#f7cfa5', shape: 'deep', stripes: true },
  { id: 'dace',     name: 'Silver Dace',     depth: 0, hours: [1, 2],    rarity: 0, kg: [0.15, 0.7],  fight: 0.35, coins: 16,  body: '#cfd8dc', fin: '#90a4ae', belly: '#ffffff', shape: 'slim' },
  { id: 'carp',     name: 'Old Moss Carp',   depth: 1, hours: [0, 1, 2], rarity: 1, kg: [0.8, 3.2],   fight: 0.65, coins: 22,  body: '#7a8b4f', fin: '#55663a', belly: '#d9e2b8', shape: 'deep', whiskers: true },
  { id: 'trout',    name: 'Ember Trout',     depth: 1, hours: [0, 2],    rarity: 1, kg: [0.4, 1.8],   fight: 0.8,  coins: 34,  body: '#c65d3b', fin: '#7e3520', belly: '#f2d5b8', shape: 'slim', spots: true },
  { id: 'pike',     name: 'Reed Pike',       depth: 1, hours: [1],       rarity: 1, kg: [0.9, 3.6],   fight: 0.95, coins: 30,  body: '#4f772d', fin: '#31572c', belly: '#ecf39e', shape: 'long', spots: true },
  { id: 'bream',    name: 'Moon Bream',      depth: 1, hours: [2],       rarity: 1, kg: [0.5, 2.0],   fight: 0.55, coins: 28,  body: '#a8b8d8', fin: '#6d84b8', belly: '#eef2ff', shape: 'round' },
  { id: 'catfish',  name: 'Mudwhisker',      depth: 2, hours: [2],       rarity: 2, kg: [1.6, 6.5],   fight: 1.1,  coins: 38,  body: '#5d5a7a', fin: '#3d3a55', belly: '#b8b4d4', shape: 'deep', whiskers: true },
  { id: 'sturgeon', name: 'Granite Sturgeon',depth: 2, hours: [0, 1],    rarity: 2, kg: [2.5, 9.0],   fight: 1.25, coins: 52,  body: '#6b7a8d', fin: '#46536a', belly: '#d7dee8', shape: 'long', plates: true },
  { id: 'koi',      name: 'Paper Koi',       depth: 1, hours: [0],       rarity: 2, kg: [0.6, 2.4],   fight: 0.7,  coins: 64,  body: '#f4f1ea', fin: '#e4572e', belly: '#ffffff', shape: 'deep', patches: true },
  { id: 'eel',      name: 'Glass Eel',       depth: 2, hours: [1, 2],    rarity: 2, kg: [0.3, 1.1],   fight: 0.9,  coins: 58,  body: '#9fd8d2', fin: '#5aa9a2', belly: '#e6fffa', shape: 'eel' },
  { id: 'king',     name: 'The Lantern King',depth: 2, hours: [2],       rarity: 3, kg: [4.0, 11.0],  fight: 1.6,  coins: 120, body: '#ffb703', fin: '#fb8500', belly: '#fff3d6', shape: 'deep', crown: true, spots: true },
];

export const RARITY_NAMES = ['Common', 'Uncommon', 'Rare', 'Legendary'];
export const RARITY_COLORS = ['#b8c4ce', '#7fd08c', '#6db3f2', '#ffcf4d'];
export const DEPTH_NAMES = ['Shallows', 'Mid-water', 'Deep shelf'];

// Weighted pick for a cast that landed in `depth` during day-third `hour`.
// `luck` (from lures) multiplies rare weights; returns a species object.
export function pickSpecies(depth, hour, luck, rand) {
  let total = 0;
  const weights = SPECIES.map((s) => {
    let w = [60, 26, 9, 2.2][s.rarity];
    if (s.depth !== depth) w *= Math.abs(s.depth - depth) === 1 ? 0.22 : 0.03;
    if (!s.hours.includes(hour)) w *= 0.12;
    if (s.rarity >= 2) w *= luck;
    total += w;
    return w;
  });
  let roll = rand() * total;
  for (let i = 0; i < SPECIES.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return SPECIES[i];
  }
  return SPECIES[0];
}
