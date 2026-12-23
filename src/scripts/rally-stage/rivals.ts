// The field. Times are multiples of par, which is about what the car manages
// driven flat-out on the ideal line.
export const RIVALS: { name: string; car: string; pace: number }[] = [
  { name: 'Reviewer 2', car: 'Subaru Impreza', pace: 1.005 },
  { name: 'Reviewer 1', car: 'Ford Focus', pace: 1.05 },
  { name: 'Committee Chair', car: 'Peugeot 206', pace: 1.1 },
  { name: 'The IRB', car: 'Volvo 240 Estate', pace: 1.18 },
  { name: 'Office Hours', car: 'Fiat Panda 4x4', pace: 1.3 },
];

export const PLAYER = { name: 'liam', car: 'VW Tiguan' };
export const POINTS = [10, 6, 4, 3, 2, 1];

// Everyone has good and bad days in a championship; single stages keep the
// fixed times so a personal best means something
export function rivalPace(i: number, round: number | null, season: number) {
  const base = RIVALS[i].pace;
  if (round === null) return base;
  const x = Math.sin((i + 1) * 127.1 + (round + 1) * 311.7 + season * 74.7) * 43758.5453;
  return base * (1 + ((x - Math.floor(x)) - 0.4) * 0.09);
}

export interface Row { name: string; car: string; time: number; me: boolean }
