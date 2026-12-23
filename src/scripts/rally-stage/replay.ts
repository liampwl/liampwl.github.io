// Records the run as it happens and plays it back through trackside cameras.
import type { PerspectiveCamera } from 'three';
import type { CarState } from './car';
import { STEP, type Track } from './track';

const FIELDS = 15;
const RATE = 1 / 30;

export interface Extra { throttle: number; brake: boolean; clock: number }

export class Tape {
  private d: number[] = [];
  private next = -Infinity;
  get length() {
    return this.d.length / FIELDS;
  }
  get duration() {
    return Math.max(0, (this.length - 2) * RATE);
  }
  clear() {
    this.d = [];
    this.next = -Infinity;
  }
  record(t: number, c: CarState, x: Extra) {
    if (this.next === -Infinity) this.next = t;
    while (t >= this.next) {
      this.d.push(c.x, c.y, c.z, c.vx, c.vz, c.vy, c.heading, c.steer, c.slip, c.rpm, c.gear, c.pitch, c.roll,
        (c.airborne ? 1 : 0) + (x.brake ? 2 : 0), x.throttle);
      this.next += RATE;
    }
  }
  play(t: number, c: CarState, x: Extra) {
    const f = Math.max(0, Math.min(this.length - 2, t / RATE));
    const i = Math.floor(f), k = f - i, a = i * FIELDS, b = a + FIELDS, d = this.d;
    const mix = (n: number) => d[a + n] + (d[b + n] - d[a + n]) * k;
    c.x = mix(0); c.y = mix(1); c.z = mix(2);
    c.vx = mix(3); c.vz = mix(4); c.vy = mix(5);
    // A recovery teleports the car: cut to it rather than sliding there
    if (Math.hypot(d[b] - d[a], d[b + 2] - d[a + 2]) > 4) {
      c.x = d[b]; c.y = d[b + 1]; c.z = d[b + 2];
    }
    const h = d[b + 6] - d[a + 6];
    c.heading = d[a + 6] + Math.atan2(Math.sin(h), Math.cos(h)) * k;
    c.steer = mix(7); c.slip = mix(8); c.rpm = mix(9); c.gear = d[a + 10];
    c.pitch = mix(11); c.roll = mix(12);
    c.airborne = (d[a + 13] & 1) === 1;
    x.brake = (d[a + 13] & 2) === 2;
    x.throttle = d[a + 14];
  }
}

type Shot =
  | { kind: 'post'; s: number; x: number; y: number; z: number; zoom: number }
  | { kind: 'heli' | 'wheel' | 'bumper'; s: number; side: number };

// One shot every 70–110 m. Posts go on the outside of whatever bend is
// nearest, which is where a photographer would stand and shouldn't.
export function planShots(t: Track, r: () => number): Shot[] {
  const shots: Shot[] = [];
  let n = 0;
  for (let s = t.startS - 10; s < t.length - 20;) {
    const span = 70 + r() * 40;
    const mid = Math.min(t.n - 1, Math.round((s + span * 0.62) / STEP));
    let bend = 0;
    for (let k = -20; k <= 20; k += 4) bend += t.curv[Math.max(0, Math.min(t.n - 1, mid + k))];
    const side = Math.abs(bend) > 0.02 ? -Math.sign(bend) : r() < 0.5 ? 1 : -1;
    const kind = n % 5 === 2 ? 'heli' : n % 5 === 4 ? (r() < 0.5 ? 'wheel' : 'bumper') : 'post';
    if (kind === 'post') {
      const off = t.width / 2 + 2.6 + r() * 3.2;
      const low = r() < 0.55;
      shots.push({
        kind, s, zoom: low ? 5.2 : 6.6,
        x: t.x[mid] + t.tz[mid] * off * side, z: t.z[mid] - t.tx[mid] * off * side,
        y: t.y[mid] + (low ? 0.55 : 2.4 + r() * 2.2),
      });
    } else shots.push({ kind, s, side });
    s += span;
    n++;
  }
  return shots;
}

export function aimShot(cam: PerspectiveCamera, shots: Shot[], s: number, c: CarState, ground: number, now: number, still: boolean) {
  let shot = shots[0];
  for (const x of shots) if (x.s <= s) shot = x;
  const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
  if (shot.kind === 'post') {
    const d = Math.hypot(shot.x - c.x, shot.z - c.z);
    // A handheld camera, working to keep up
    const w = still ? 0 : 0.0035 * d;
    cam.position.set(shot.x, shot.y, shot.z);
    cam.lookAt(c.x + Math.sin(now / 370) * w, c.y + 0.75 + Math.sin(now / 290) * w, c.z);
    cam.fov = Math.max(13, Math.min(66, (Math.atan(shot.zoom / Math.max(3, d)) * 360) / Math.PI * 0.62));
  } else if (shot.kind === 'heli') {
    const a = c.heading + 2.5 * shot.side + (s - shot.s) * 0.006 * shot.side;
    cam.position.set(c.x + Math.sin(a) * 17, Math.max(c.y, ground) + 11, c.z + Math.cos(a) * 17);
    cam.lookAt(c.x + fx * 3, c.y, c.z + fz * 3);
    cam.fov = 38;
  } else if (shot.kind === 'wheel') {
    const lx = fz * shot.side, lz = -fx * shot.side;
    cam.position.set(c.x + lx * 1.75 - fx * 2.6, c.y + 0.75, c.z + lz * 1.75 - fz * 2.6);
    cam.lookAt(c.x + lx * 0.9 + fx * 6, c.y + 0.6, c.z + lz * 0.9 + fz * 6);
    cam.fov = 64;
  } else {
    cam.position.set(c.x + fx * 6.2 + fz * 1.6 * shot.side, c.y + 0.7, c.z + fz * 6.2 - fx * 1.6 * shot.side);
    cam.lookAt(c.x, c.y + 0.8, c.z);
    cam.fov = 48;
  }
}
