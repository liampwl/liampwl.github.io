// What a stage does to the car, and what the service crew can undo. No three.js
// in here: the championship screens use it without loading the 3D code.

export type Part = 'body' | 'engine' | 'gearbox' | 'steering' | 'dampers' | 'lights';

export interface PartInfo {
  key: Part;
  name: string;
  minutes: number; // to rebuild from scrap
  effect: string;
}

export const PARTS: PartInfo[] = [
  { key: 'body', name: 'Bodywork', minutes: 22, effect: 'Panels that no longer line up. Costs a little top speed and all of the resale value.' },
  { key: 'engine', name: 'Engine', minutes: 30, effect: 'Down on power, and smoking once it gets bad.' },
  { key: 'gearbox', name: 'Gearbox', minutes: 24, effect: 'Slower to take the next gear on every upshift.' },
  { key: 'steering', name: 'Steering', minutes: 16, effect: 'Pulls to one side. You end up holding the wheel off-center to go straight.' },
  { key: 'dampers', name: 'Dampers', minutes: 20, effect: 'Less grip everywhere. Mostly caused by landing jumps badly.' },
  { key: 'lights', name: 'Headlights', minutes: 8, effect: 'Only matters after dark, where it matters a lot.' },
];

export const SERVICE_MINUTES = 45;

// One mark on the bodywork, in car space: where, which way it was pushed, how
// hard, and when in the stage it happened (so replays show it arriving)
export interface Dent { p: [number, number, number]; d: [number, number, number]; a: number; t: number }

export interface Damage {
  parts: Record<Part, number>; // 0 fresh … 1 scrap
  pull: number; // which way bent steering pulls
  dents: Dent[];
}

export function freshDamage(): Damage {
  return { parts: { body: 0, engine: 0, gearbox: 0, steering: 0, dampers: 0, lights: 0 }, pull: 0, dents: [] };
}

export function cloneDamage(d: Damage): Damage {
  return { parts: { ...d.parts }, pull: d.pull, dents: d.dents.map((x) => ({ ...x })) };
}

const MAX_DENTS = 28;

export function addDent(d: Damage, dent: Dent) {
  d.dents.push(dent);
  if (d.dents.length > MAX_DENTS) d.dents.shift();
}

const add = (d: Damage, k: Part, v: number) => (d.parts[k] = Math.min(1, d.parts[k] + Math.max(0, v)));

// A knock at `v` m/s. fx/sx are the hit direction in the car's frame: +fx is
// the nose, +sx the driver's left.
export function applyHit(d: Damage, v: number, fx: number, sx: number) {
  const hit = Math.max(0, Math.min(1, (v - 2.5) / 26));
  add(d, 'body', hit * 0.5);
  const nose = Math.max(0, fx), side = Math.abs(sx);
  add(d, 'engine', hit * nose * 0.42);
  add(d, 'lights', hit * nose * 0.9);
  add(d, 'steering', hit * (0.3 * side + 0.18 * nose));
  add(d, 'dampers', hit * side * 0.22);
  if (hit > 0.05) d.pull = Math.max(-1, Math.min(1, d.pull * 0.5 - Math.sign(sx || 1) * 0.8));
  return hit;
}

export function applyLanding(d: Damage, v: number) {
  const hit = Math.max(0, Math.min(1, (v - 5) / 14));
  add(d, 'dampers', hit * 0.3);
  add(d, 'gearbox', hit * 0.18);
  return hit;
}

export function repairMinutes(d: Damage, p: PartInfo) {
  return Math.ceil(d.parts[p.key] * p.minutes);
}

// Spend up to `budget` minutes on one part; returns the minutes used
export function repair(d: Damage, p: PartInfo, budget: number) {
  const need = repairMinutes(d, p);
  const used = Math.min(need, budget);
  if (used <= 0) return 0;
  const left = used >= need ? 0 : d.parts[p.key] * (1 - used / need);
  if (p.key === 'body') {
    const k = d.parts.body ? left / d.parts.body : 0;
    d.dents = left === 0 ? [] : d.dents.map((x) => ({ ...x, a: x.a * k })).filter((x) => x.a > 0.04);
  }
  if (p.key === 'steering' && left === 0) d.pull = 0;
  d.parts[p.key] = left;
  return used;
}

export function condition(v: number) {
  return v < 0.02 ? 'Good' : v < 0.25 ? 'Worn' : v < 0.55 ? 'Damaged' : v < 0.85 ? 'Bad' : 'Scrap';
}

// The same four steps the pace notes use: easy, medium, sharp
export function damageColor(v: number) {
  return v < 0.02 ? '#f2f4ee' : v < 0.25 ? '#a8e0a0' : v < 0.55 ? '#f3d36a' : '#ff8f6b';
}
