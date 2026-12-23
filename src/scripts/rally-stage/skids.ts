// Tyre marks: one ring buffer of quads per rear wheel, laid just above the road.
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial, DoubleSide } from 'three';

const QUADS = 420;

export class Skids {
  readonly mesh: Mesh;
  private pos = new Float32Array(QUADS * 2 * 4 * 3);
  private col = new Float32Array(QUADS * 2 * 4 * 4);
  private next = [0, 0];
  private last: ({ x: number; y: number; z: number; ax: number; az: number; a: number } | null)[] = [null, null];
  private tint = new Color('#0d0e0f');

  constructor(color: string) {
    this.tint.set(color);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('color', new BufferAttribute(this.col, 4));
    const idx: number[] = [];
    for (let q = 0; q < QUADS * 2; q++) idx.push(q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3);
    g.setIndex(idx);
    this.mesh = new Mesh(g, new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear() {
    this.col.fill(0);
    this.last = [null, null];
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  // alpha 0 lifts the wheel
  mark(w: 0 | 1, x: number, y: number, z: number, alpha: number) {
    const prev = this.last[w];
    if (alpha < 0.03) {
      this.last[w] = null;
      return;
    }
    if (prev) {
      const dx = x - prev.x, dz = z - prev.z, len = Math.hypot(dx, dz);
      if (len < 0.45) return;
      if (len > 6) {
        this.last[w] = null;
        return;
      }
      const ax = (-dz / len) * 0.11, az = (dx / len) * 0.11;
      const q = w * QUADS + this.next[w];
      this.next[w] = (this.next[w] + 1) % QUADS;
      const sx = prev.ax || ax, sz = prev.az || az;
      this.pos.set([
        prev.x - sx, prev.y + 0.03, prev.z - sz, prev.x + sx, prev.y + 0.03, prev.z + sz,
        x - ax, y + 0.03, z - az, x + ax, y + 0.03, z + az,
      ], q * 12);
      const { r, g, b } = this.tint;
      this.col.set([r, g, b, prev.a, r, g, b, prev.a, r, g, b, alpha, r, g, b, alpha], q * 16);
      const at = this.mesh.geometry.attributes;
      at.position.needsUpdate = true;
      at.color.needsUpdate = true;
      this.last[w] = { x, y, z, ax, az, a: alpha };
    } else this.last[w] = { x, y, z, ax: 0, az: 0, a: alpha };
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}
