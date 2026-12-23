// The best run on each stage, kept in this browser and replayed as a ghost.
// Six 16-bit numbers ten times a second comes to about 12 KB a stage.

export const GHOST_DT = 0.1;
const FIELDS = 6; // x, y, z (5 cm), heading (1/5000 rad), distance (5 cm), penalty (s)

const key = (code: string) => `rally-ghost-${code}-v1`;
const clamp16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));

export class GhostRecorder {
  private data: number[] = [];
  private next = 0;
  reset() {
    this.data = [];
    this.next = 0;
  }
  sample(clock: number, x: number, y: number, z: number, heading: number, s: number, penalty: number) {
    while (clock >= this.next) {
      const h = Math.atan2(Math.sin(heading), Math.cos(heading));
      this.data.push(clamp16(x * 20), clamp16(y * 20), clamp16(z * 20), clamp16(h * 5000), clamp16(s * 20 - 32768), penalty);
      this.next += GHOST_DT;
    }
  }
  save(code: string, trackLength: number) {
    const bytes = new Uint8Array(Int16Array.from(this.data).buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 4096) bin += String.fromCharCode(...bytes.subarray(i, i + 4096));
    try {
      localStorage.setItem(key(code), `${Math.round(trackLength)}|${btoa(bin)}`);
    } catch {
      /* private mode, or full */
    }
  }
}

export interface Pose { x: number; y: number; z: number; heading: number }

export class Ghost {
  private n: number;
  private cursor = 0;
  constructor(private d: Int16Array) {
    this.n = Math.floor(d.length / FIELDS);
  }
  static load(code: string, trackLength: number): Ghost | null {
    try {
      const raw = localStorage.getItem(key(code));
      if (!raw) return null;
      const bar = raw.indexOf('|');
      // A stage that has been re-laid since would send the ghost into the trees
      if (Number(raw.slice(0, bar)) !== Math.round(trackLength)) return null;
      const bin = atob(raw.slice(bar + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const g = new Ghost(new Int16Array(bytes.buffer));
      return g.n > 10 ? g : null;
    } catch {
      return null;
    }
  }
  pose(clock: number, out: Pose): boolean {
    const f = Math.max(0, clock / GHOST_DT);
    const i = Math.floor(f);
    if (i >= this.n - 1) return false;
    const k = f - i, a = i * FIELDS, b = a + FIELDS, d = this.d;
    out.x = (d[a] + (d[b] - d[a]) * k) / 20;
    out.y = (d[a + 1] + (d[b + 1] - d[a + 1]) * k) / 20;
    out.z = (d[a + 2] + (d[b + 2] - d[a + 2]) * k) / 20;
    const h0 = d[a + 3] / 5000;
    let dh = d[b + 3] / 5000 - h0;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    out.heading = h0 + dh * k;
    return true;
  }
  restart() {
    this.cursor = 0;
  }
  // When the ghost reached this point on the road, penalties included
  timeAt(s: number): number | null {
    const at = (i: number) => (this.d[i * FIELDS + 4] + 32768) / 20;
    while (this.cursor < this.n - 1 && at(this.cursor + 1) < s) this.cursor++;
    while (this.cursor > 0 && at(this.cursor) > s) this.cursor--;
    if (this.cursor >= this.n - 1) return null;
    const a = at(this.cursor), b = at(this.cursor + 1);
    const k = b > a ? Math.max(0, Math.min(1, (s - a) / (b - a))) : 0;
    return (this.cursor + k) * GHOST_DT + this.d[this.cursor * FIELDS + 5];
  }
}
