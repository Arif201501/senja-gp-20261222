// SENJA GP — data: 12 racers with distinct stats, 4 sunset circuits in
// 4 biomes with different grip, and 10 original position-weighted items.
// Everything here is original: names, items and circuits were invented for
// this game (an Indonesian-archipelago sunset grand prix).

export const RACERS = [
  // name, kart colour, helmet colour, top speed, accel, handling, weight, drift (0..1)
  { name: 'ARUNA',  kart: '#ff5a3c', helmet: '#ffd23c', speed: 0.86, accel: 0.82, handling: 0.84, weight: 0.55, drift: 0.88, trait: 'Drift artist' },
  { name: 'BARA',   kart: '#e51f2e', helmet: '#1c1c22', speed: 0.95, accel: 0.70, handling: 0.66, weight: 0.85, drift: 0.62, trait: 'Heavy charger' },
  { name: 'CITRA',  kart: '#ff8ac2', helmet: '#ffffff', speed: 0.80, accel: 0.95, handling: 0.90, weight: 0.40, drift: 0.80, trait: 'Rocket starter' },
  { name: 'DAMAR',  kart: '#2e9e5b', helmet: '#ffe9a8', speed: 0.84, accel: 0.80, handling: 0.82, weight: 0.60, drift: 0.78, trait: 'All-rounder' },
  { name: 'ELOK',   kart: '#7b4dff', helmet: '#ffd23c', speed: 0.88, accel: 0.76, handling: 0.78, weight: 0.50, drift: 0.92, trait: 'Purple-spark pro' },
  { name: 'FAJAR',  kart: '#ff9f1c', helmet: '#7a2e0e', speed: 0.92, accel: 0.74, handling: 0.70, weight: 0.72, drift: 0.66, trait: 'Straight-line ace' },
  { name: 'GITA',   kart: '#00b8c4', helmet: '#ffffff', speed: 0.82, accel: 0.88, handling: 0.94, weight: 0.42, drift: 0.84, trait: 'Hairpin dancer' },
  { name: 'HASTA',  kart: '#3c6bff', helmet: '#ffd23c', speed: 0.90, accel: 0.72, handling: 0.72, weight: 0.80, drift: 0.60, trait: 'Wall of a kart' },
  { name: 'INTAN',  kart: '#e8e8f2', helmet: '#ff5a3c', speed: 0.85, accel: 0.84, handling: 0.86, weight: 0.48, drift: 0.82, trait: 'Ice-calm lines' },
  { name: 'JAYA',   kart: '#ffd23c', helmet: '#1c6b3c', speed: 0.87, accel: 0.90, handling: 0.74, weight: 0.58, drift: 0.74, trait: 'Comeback kid' },
  { name: 'KIRANA', kart: '#ff3c78', helmet: '#2e1a47', speed: 0.89, accel: 0.78, handling: 0.80, weight: 0.52, drift: 0.90, trait: 'Slipstream hunter' },
  { name: 'LARAS',  kart: '#5b8c3c', helmet: '#ff9f1c', speed: 0.83, accel: 0.86, handling: 0.88, weight: 0.46, drift: 0.86, trait: 'Rain specialist' },
];

// Circuit control points are in metres on a flat plane; the sim builds a
// closed Catmull-Rom spline through them. `grip` scales lateral control
// and drift charge speed, so the foggy mountain and the rainy neon city
// genuinely drive differently from the dry beach.
export const CIRCUITS = [
  {
    id: 'pantai', name: 'PANTAI SENJA', sub: 'Sunset Beach · dry sand grip',
    grip: 1.0, laps: 3, hills: [2.2, 0.9, 0.0], weather: 'petals',
    sky: ['#2b1a5e', '#b83a6b', '#ff7a3c', '#ffd23c'], sun: '#fff3b0',
    road: ['#4a4258', '#443d52'], edge: ['#ff5a3c', '#fff6e8'], ground: ['#e8a86b', '#d98f52'],
    accent: '#ffd23c', object: 'palm',
    points: [[0, 0], [180, -30], [330, 40], [430, 170], [380, 320], [220, 380], [60, 340], [-70, 230], [-90, 90]],
  },
  {
    id: 'neon', name: 'KOTA NEON', sub: 'Neon City · rain-slick streets',
    grip: 0.78, laps: 3, hills: [0.6, 0.3, 0.0], weather: 'rain',
    sky: ['#05081f', '#101b4d', '#27357e', '#3c2a6b'], sun: '#cfe8ff',
    road: ['#232338', '#1f1f30'], edge: ['#00e5ff', '#ff3c78'], ground: ['#14142a', '#101022'],
    accent: '#00e5ff', object: 'sign',
    points: [[0, 0], [220, 0], [330, 90], [300, 240], [390, 360], [240, 450], [60, 400], [-60, 280], [30, 150], [-80, 60]],
  },
  {
    id: 'kabut', name: 'GUNUNG KABUT', sub: 'Fog Mountain · low-grip switchbacks',
    grip: 0.86, laps: 3, hills: [7.0, 3.2, 1.2], weather: 'fog',
    sky: ['#3a4a6b', '#7a86a8', '#c8b8a8', '#ffb37a'], sun: '#ffe9c4',
    road: ['#3e4450', '#383e48'], edge: ['#ffd23c', '#2e9e5b'], ground: ['#3f5a44', '#35503a'],
    accent: '#ffb37a', object: 'pine',
    points: [[0, 0], [150, -70], [300, -20], [360, 130], [250, 210], [330, 330], [180, 430], [20, 360], [-40, 200], [-110, 80]],
  },
  {
    id: 'pasar', name: 'PASAR MALAM', sub: 'Night Market · lantern alleys',
    grip: 0.94, laps: 3, hills: [1.4, 0.7, 0.0], weather: 'lanterns',
    sky: ['#160b33', '#3d1663', '#7a1f5e', '#c94a3c'], sun: '#ffd9a0',
    road: ['#453a4e', '#3f3547'], edge: ['#ffb020', '#ff5a3c'], ground: ['#2a1e3e', '#241a36'],
    accent: '#ffb020', object: 'stall',
    points: [[0, 0], [190, -50], [350, 20], [420, 180], [300, 300], [360, 430], [170, 480], [0, 400], [-90, 240], [-60, 80]],
  },
];

// 10 original items. `band` is the position band that can roll the item:
// leaders mostly get defence, the back of the pack gets the strong stuff,
// but only while actually racing (see rollItem in sim.js, anti-sandbagging).
export const ITEMS = [
  { id: 'turbo',    name: 'Turbo Daun',    icon: '🍃', band: [1, 12], blurb: 'Leaf-turbo boost' },
  { id: 'turbo2',   name: 'Turbo Ganda',   icon: '🌿', band: [5, 12], blurb: 'Double-length boost' },
  { id: 'star',     name: 'Bintang Senja', icon: '⭐', band: [8, 12], blurb: 'Invincible + fast, 6s' },
  { id: 'shield',   name: 'Perisai Kerang', icon: '🐚', band: [1, 6],  blurb: 'Shell shield, blocks 1 hit' },
  { id: 'banana',   name: 'Kulit Pisang',  icon: '🍌', band: [1, 8],  blurb: 'Drop a slippery peel' },
  { id: 'oil',      name: 'Minyak Kelapa', icon: '🥥', band: [3, 10], blurb: 'Wide coconut-oil slick' },
  { id: 'rocket',   name: 'Roket Cabai',   icon: '🌶️', band: [4, 12], blurb: 'Chilli rocket, straight ahead' },
  { id: 'rain',     name: 'Hujan Lokal',   icon: '🌧️', band: [7, 12], blurb: 'Local rain slows karts ahead' },
  { id: 'magnet',   name: 'Magnet Koin',   icon: '🧲', band: [3, 12], blurb: 'Pulls coins in for speed' },
  { id: 'wings',    name: 'Sayap Garuda',  icon: '🪽', band: [6, 12], blurb: 'Glide boost over hazards' },
];

export const CUP_POINTS = [15, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
export const DIFFICULTIES = [
  { id: 'santai', name: 'SANTAI', ai: 0.90 },
  { id: 'normal', name: 'NORMAL', ai: 0.97 },
  { id: 'legenda', name: 'LEGENDA', ai: 1.03 },
];
