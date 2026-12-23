/* The engine of each car, for the sound only. The sound itself is made in engineWorklet.js.

   fire      firing order: one letter per power stroke, the letter is the exhaust side
   uneven    how much the cylinders differ from each other (gives the lumpy character)
   rough     how much one stroke differs from the next
   width     length of an exhaust pulse in degrees of crank turn: short is sharp, long is soft
   header    header pipe per side, metres. tail: the pipe after it. echo: how much comes back
   tones     [Hz, sharpness, amount]: where the exhaust and the body ring
   intake    [Hz, sharpness, amount]: the howl of the air going in
   edge      strength of the high tones against the low ones
   bite      extra edge under load. dark/bright: highest tones without and with throttle, Hz
   blower    supercharger [turns per engine turn, amount]. gears: straight-cut gear whine, same
   turbo     [whistle, hiss, flutter]: amounts; flutter is the "stu-tu-tu" when you lift
   pops      [how often, how loud] in the first second or two after you lift off
   shift     seconds without power in a gear change. bang: how hard the next gear hits
   revs      seconds the engine needs to follow the pedal when it runs free */
export const ENGINES = {
  // twin-turbo V8 with a flat crank: hard, even bark under a turbo whistle
  gt: {
    name: 'Twin-turbo flat-plane V8',
    idle: 1000, redline: 8300, fire: 'LRLRLRLR', uneven: 0.12, rough: 0.1, width: 46,
    header: [0.62, 0.7], tail: [1.5, 1.62], echo: [-0.55, -0.42],
    tones: [[240, 2.2, 0.9], [640, 3, 0.7], [1500, 3, 0.35]], intake: [420, 3, 0.25],
    edge: 3.2, bite: 1.5, dark: 1300, bright: 5200, turbo: [0.05, 0.1, 1], pops: [0.5, 1.7],
    shift: 0.07, bang: 0.8, revs: 0.16, gain: 1,
  },
  // naturally aspirated V12: twelve small pulses melt into one rising howl
  toro: {
    name: 'Naturally aspirated V12',
    idle: 950, redline: 8700, fire: 'LRLRLRLRLRLR', uneven: 0.2, rough: 0.06, width: 40,
    header: [0.5, 0.56], tail: [1.1, 1.18], echo: [-0.6, -0.5],
    tones: [[380, 2, 0.8], [980, 3.4, 1], [2300, 3, 0.7]], intake: [620, 3.5, 0.7],
    edge: 2.6, bite: 1.9, dark: 1700, bright: 8200, pops: [0.6, 2.4],
    shift: 0.09, bang: 1.4, revs: 0.15, gain: 1,
  },
  // high-revving flat-plane V8 without turbos: thin and sharp, it screams
  cavallo: {
    name: 'Flat-plane V8',
    idle: 1100, redline: 9200, fire: 'LRLRLRLR', uneven: 0.07, rough: 0.05, width: 30,
    header: [0.4, 0.43], tail: [0.8, 0.86], echo: [-0.66, -0.4],
    tones: [[520, 2.4, 0.7], [1350, 4, 1.2], [3100, 3.4, 0.9]], intake: [900, 4, 0.6],
    edge: 3.4, bite: 1.7, dark: 2100, bright: 9500, pops: [0.35, 1.5],
    shift: 0.05, bang: 0.5, revs: 0.11, gain: 1,
  },
  // twin-turbo straight six: smooth, metallic rasp in the middle tones
  bavaria: {
    name: 'Twin-turbo straight six',
    idle: 850, redline: 7300, fire: 'LRLRLR', uneven: 0.05, rough: 0.07, width: 52,
    header: [0.55, 0.55], tail: [1.95, 1.95], echo: [-0.5, -0.6],
    tones: [[185, 2.5, 0.7], [820, 5, 1.5], [1750, 4, 0.7]], intake: [330, 3, 0.2],
    edge: 5, bite: 2.3, dark: 1200, bright: 4600, turbo: [0.035, 0.16, 0], pops: [1.5, 1.5],
    shift: 0.075, bang: 1.6, revs: 0.17, gain: 1,
  },
  // big V8 with a cross-plane crank: the two sides fire unevenly, which makes the burble
  stallion: {
    name: 'Cross-plane V8',
    idle: 720, redline: 7200, fire: 'RLRLLRLR', uneven: 0.24, rough: 0.16, width: 74,
    header: [0.8, 1.05], tail: [2.5, 2.95], echo: [-0.62, -0.62],
    tones: [[95, 2, 1.3], [230, 2.5, 0.9], [560, 2.5, 0.4]], intake: [210, 2.5, 0.3],
    edge: 1.9, bite: 1.6, dark: 750, bright: 3000, pops: [0.8, 1.5],
    shift: 0.16, bang: 0.5, revs: 0.24, gain: 1,
  },
  // supercharged V8, pipes joined: dry, loud snarl with the whine of the blower on top
  vette: {
    name: 'Supercharged V8',
    idle: 800, redline: 6700, fire: 'LRLRRLRL', uneven: 0.14, rough: 0.12, width: 50,
    header: [0.6, 0.78], tail: [1.7, 1.75], echo: [-0.56, -0.46],
    tones: [[150, 2.2, 0.9], [430, 3.5, 1.1], [1100, 3, 0.6]], intake: [280, 3, 0.25],
    edge: 3.4, bite: 2.4, dark: 1100, bright: 5000, blower: [9.6, 0.13], pops: [1, 2],
    shift: 0.08, bang: 1, revs: 0.19, gain: 1,
  },
  // V10 single-seater: eighteen thousand turns a minute
  formula: {
    name: 'V10',
    idle: 4200, redline: 18500, fire: 'LRLRLRLRLR', uneven: 0.09, rough: 0.05, width: 62,
    header: [0.26, 0.28], tail: [0.5, 0.52], echo: [-0.5, -0.35],
    tones: [[900, 2, 0.6], [2100, 3, 0.9], [4200, 3, 0.6]], intake: [1500, 3, 0.6],
    edge: 2.4, bite: 1.2, dark: 3200, bright: 12000, gears: [7.3, 0.03], pops: [0.5, 1.6],
    shift: 0.03, bang: 0.6, revs: 0.06, gain: 1,
  },
};

export const engineOf = (body) => ENGINES[body] || ENGINES.gt;

/* ── Gearbox, shared by the sound and the rev counter ────── */

const GEARS = 6;
const GEAR_KMH = 62; // each gear reaches this much further than the one before

/* 0 is neutral, -1 reverse. The last gear is kept a little longer when slowing down, so the
   box does not jump up and down between two gears. */
export function gearAt(kmh, last = 0) {
  if (kmh < 2) return 0;
  const g = Math.min(GEARS, 1 + Math.floor(kmh / GEAR_KMH));
  return last === g + 1 && kmh > g * GEAR_KMH - 5 ? last : g;
}

/* Engine speed as a share of the highest: 0..1. */
export function revsAt(kmh, gear, throttle = 0) {
  if (gear < 0) return Math.min(1, kmh / 60);
  if (gear === 0) return throttle * 0.75;
  // the clutch slips when pulling away, so the engine is not dragged down
  return Math.min(1, Math.max(kmh / (gear * GEAR_KMH), gear === 1 ? throttle * 0.42 : 0));
}
