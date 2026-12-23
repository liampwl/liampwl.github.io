// What stands beside the road: houses in the local style, a landmark or two,
// poles and wires, and barriers on the outside of corners. All of it sits
// beyond the point where the car is turned back, so none of it needs physics.
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  SphereGeometry,
  ConeGeometry,
  type Material,
  type Scene,
} from 'three';
import { canvas, shade, speckle, tex } from './paint';
import { STEP, type Track } from './track';

export type Town = 'hanoi' | 'jiangnan' | 'capital' | 'durham' | 'piedmont' | 'ridge' | 'campus' | 'winter';
type Barrier = 'rail' | 'fence' | 'bales' | 'snowbank';

interface Ctx {
  scene: Scene;
  t: Track;
  town: Town;
  heightAt(x: number, z: number): { h: number; d: number };
  nearest(x: number, z: number): { i: number; d: number };
  waterLevel: number | null;
  r: () => number;
  keep<T extends { dispose(): void }>(x: T): T;
}

/* ---------- buildings ---------- */

// A box with a roof. Groups: 0 front and back, 1 ends, 2 roof.
function house(w: number, h: number, d: number, roof: 'flat' | 'gable', rise = 0, ridge: 'x' | 'z' = 'x', eave = 0.4) {
  const pos: number[] = [], uv: number[] = [];
  const g = new BufferGeometry();
  const X = w / 2, Z = d / 2, B = -3;
  let start = 0;
  const quad = (a: number[], b: number[], c: number[], e: number[], u = 1, v0 = 0) => {
    for (const [p, q] of [[a, [0, v0]], [b, [u, v0]], [c, [u, 1]], [a, [0, v0]], [c, [u, 1]], [e, [0, 1]]] as [number[], number[]][]) {
      pos.push(...p);
      uv.push(...q);
    }
  };
  const tri = (a: number[], b: number[], c: number[]) => {
    pos.push(...a, ...b, ...c);
    uv.push(0, 0.94, 1, 0.94, 0.5, 1);
  };
  const close = (m: number) => {
    const n = pos.length / 3;
    g.addGroup(start, n - start, m);
    start = n;
  };
  // Front faces +z. The strip below ground repeats the bottom texel row
  const wallF = (z: number, s: number) => {
    quad([-X * s, 0, z], [X * s, 0, z], [X * s, h, z], [-X * s, h, z]);
    pos.push(-X * s, B, z, X * s, B, z, X * s, 0, z, -X * s, B, z, X * s, 0, z, -X * s, 0, z);
    uv.push(0.02, 0.01, 0.04, 0.01, 0.04, 0.02, 0.02, 0.01, 0.04, 0.02, 0.02, 0.02);
  };
  const wallS = (x: number, s: number) => {
    quad([x, 0, Z * s], [x, 0, -Z * s], [x, h, -Z * s], [x, h, Z * s]);
    pos.push(x, B, Z * s, x, B, -Z * s, x, 0, -Z * s, x, B, Z * s, x, 0, -Z * s, x, 0, Z * s);
    uv.push(0.02, 0.01, 0.04, 0.01, 0.04, 0.02, 0.02, 0.01, 0.04, 0.02, 0.02, 0.02);
  };
  wallF(Z, 1);
  wallF(-Z, -1);
  if (roof === 'gable' && ridge === 'z') {
    tri([-X, h, Z], [X, h, Z], [0, h + rise, Z]);
    tri([X, h, -Z], [-X, h, -Z], [0, h + rise, -Z]);
  }
  close(0);
  wallS(X, 1);
  wallS(-X, -1);
  if (roof === 'gable' && ridge === 'x') {
    tri([X, h, Z], [X, h, -Z], [X, h + rise, 0]);
    tri([-X, h, -Z], [-X, h, Z], [-X, h + rise, 0]);
  }
  close(1);
  if (roof === 'flat') quad([-X, h, Z], [X, h, Z], [X, h, -Z], [-X, h, -Z], 2);
  else if (ridge === 'x') {
    const e = eave, drop = (rise / Z) * e;
    quad([-X - e, h - drop, Z + e], [X + e, h - drop, Z + e], [X + e, h + rise, 0], [-X - e, h + rise, 0], 3);
    quad([X + e, h - drop, -Z - e], [-X - e, h - drop, -Z - e], [-X - e, h + rise, 0], [X + e, h + rise, 0], 3);
  } else {
    const e = eave, drop = (rise / X) * e;
    quad([X + e, h - drop, Z + e], [X + e, h - drop, -Z - e], [0, h + rise, -Z - e], [0, h + rise, Z + e], 3);
    quad([-X - e, h - drop, -Z - e], [-X - e, h - drop, Z + e], [0, h + rise, Z + e], [0, h + rise, -Z - e], 3);
  }
  close(2);
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

type G = CanvasRenderingContext2D;
const box = (g: G, c: string, x: number, y: number, w: number, h: number) => {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};

function win(g: G, x: number, y: number, w: number, h: number, frame: string, glass = '#33424b', lit?: string) {
  box(g, frame, x - 1, y - 1, w + 2, h + 2);
  box(g, lit ?? glass, x, y, w, h);
  if (!lit) box(g, '#5b6f7a', x, y, Math.max(1, w / 3), Math.max(1, h / 2));
  box(g, frame, x + Math.floor(w / 2), y, 1, h);
}

function clapboard(g: G, w: number, h: number, color: string, r: () => number) {
  speckle(g, w, h, color, r, 0.12, w * h * 0.2);
  for (let y = 2; y < h; y += 3) box(g, shade(color, 0.82), 0, y, w, 1);
}

function brick(g: G, w: number, h: number, color: string, r: () => number) {
  speckle(g, w, h, color, r, 0.4, w * h * 0.6);
  for (let y = 2; y < h; y += 3) box(g, shade(color, 0.78), 0, y, w, 1);
}

interface Kind {
  geo: BufferGeometry;
  mats: Material[];
  w: number;
  d: number;
  weight: number;
}

function roofTex(color: string, r: () => number, tiles: boolean) {
  const [c, g] = canvas(16, 16);
  speckle(g, 16, 16, color, r, 0.3, 160);
  if (tiles) for (let x = 0; x < 16; x += 2) box(g, shade(color, 0.72), x, 0, 1, 16);
  else for (let y = 0; y < 16; y += 4) box(g, shade(color, 0.75), 0, y, 16, 1);
  return tex(c);
}

function kinds(town: Town, r: () => number, keep: Ctx['keep']): Kind[] {
  const out: Kind[] = [];
  const add = (weight: number, w: number, d: number, geo: BufferGeometry, front: [number, number, (g: G) => void], side: [number, number, (g: G) => void], roof: string, tiles = false, glow?: (g: G) => void) => {
    const paint = ([cw, ch, fn]: [number, number, (g: G) => void]) => {
      const [c, g] = canvas(cw, ch);
      fn(g);
      return keep(tex(c, false));
    };
    const f = new MeshLambertMaterial({ map: paint(front) });
    if (glow) {
      f.emissive = new Color('#ffffff');
      f.emissiveMap = paint([front[0], front[1], (g) => { box(g, '#000', 0, 0, front[0], front[1]); glow(g); }]);
    }
    const mats = [f, new MeshLambertMaterial({ map: paint(side) }), new MeshLambertMaterial({ map: keep(roofTex(roof, r, tiles)), side: DoubleSide })];
    mats.forEach((m) => keep(m));
    out.push({ geo: keep(geo), mats, w, d, weight });
  };
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];

  if (town === 'hanoi') {
    // Tube houses: one room wide, four floors up, painted only on the front
    const paints = ['#e6c25e', '#8fbfae', '#e2ae95', '#c3d2da', '#d9d3b4', '#a9c98a', '#dba7b2'];
    paints.forEach((p, k) => {
      const floors = 3 + (k % 3), w = 4.2 + (k % 2) * 0.6, h = floors * 3.3;
      add(1, w, 10, house(w, h, 10, 'flat'), [24, floors * 16, (g) => {
        const H = floors * 16;
        speckle(g, 24, H, p, r, 0.16, 260);
        for (let f = 1; f < floors; f++) {
          const y = H - (f + 1) * 16;
          box(g, shade(p, 0.72), 0, y + 15, 24, 1);
          box(g, pick(['#3f6b52', '#6b4a33', '#3a5668']), 5, y + 3, 14, 11);
          box(g, '#2d3a40', 7, y + 4, 4, 10);
          box(g, '#2d3a40', 13, y + 4, 4, 10);
          // Balcony rail, and sometimes somebody's plants
          for (let x = 1; x < 23; x += 2) box(g, '#2b2f30', x, y + 10, 1, 4);
          box(g, '#2b2f30', 1, y + 9, 22, 1);
          if (r() < 0.6) for (let q = 0; q < 6; q++) box(g, pick(['#4d7a35', '#6b9a45', '#c4504a']), 2 + r() * 18, y + 7 + r() * 2, 2, 2);
        }
        box(g, shade(p, 0.5), 0, 0, 24, 1);
        // Street level: a shop, its sign and its shutter
        const sign = pick(['#b8322c', '#2560a8', '#1f7a4c', '#d58a1e']);
        box(g, sign, 1, H - 17, 22, 4);
        for (let x = 4; x < 20; x += 2) if (r() < 0.75) box(g, '#f4f0dc', x, H - 16, 1, 2);
        if (r() < 0.5) {
          box(g, '#8d9596', 2, H - 12, 20, 12);
          for (let y = H - 12; y < H; y += 2) box(g, '#707879', 2, y, 20, 1);
        } else {
          box(g, '#23292b', 2, H - 12, 20, 12);
          for (let q = 0; q < 9; q++) box(g, pick(['#d9b23c', '#c4504a', '#e8e4d2', '#5f8fae']), 3 + r() * 16, H - 7 + r() * 5, 2, 2);
        }
      }], [32, 32, (g) => {
        speckle(g, 32, 32, '#b9b5a6', r, 0.18, 500);
        for (let q = 0; q < 14; q++) box(g, 'rgba(70,72,62,0.22)', r() * 32, 0, 1, 6 + r() * 26);
      }], '#8d8a80');
    });
  } else if (town === 'jiangnan') {
    // White walls, black tile
    for (let k = 0; k < 4; k++) {
      const w = [9, 7, 11, 8][k], h = [4, 6.4, 4, 6.8][k];
      const two = h > 5;
      add(1, w, 7, house(w, h, 7, 'gable', 1.9, 'x', 0.7), [48, two ? 32 : 24, (g) => {
        const H = two ? 32 : 24;
        speckle(g, 48, H, '#e9e8e1', r, 0.07, 300);
        for (let q = 0; q < 10; q++) box(g, 'rgba(90,98,98,0.15)', r() * 48, 0, 1, 3 + r() * 12);
        box(g, '#4b4f50', 0, H - 2, 48, 2);
        const floors = two ? [4, 18] : [8];
        for (const y of floors) for (const x of [5, 18, 32]) {
          box(g, '#5a3b2a', x - 1, y - 1, 12, 10);
          box(g, '#2b2f30', x, y, 10, 8);
          for (let q = 0; q < 10; q += 2) box(g, '#7a5238', x + q, y, 1, 8);
          box(g, '#7a5238', x, y + 4, 10, 1);
        }
        box(g, '#4a2f22', 19, H - 14, 9, 13);
        box(g, '#c23a2c', 21, H - 12, 2, 2);
        box(g, '#c23a2c', 25, H - 12, 2, 2);
      }], [32, 24, (g) => {
        speckle(g, 32, 24, '#e9e8e1', r, 0.07, 200);
        box(g, '#4b4f50', 0, 22, 32, 2);
        box(g, '#4b4f50', 0, 0, 32, 1);
        win(g, 13, 8, 6, 5, '#4b4f50');
      }], '#3c4144', true);
    }
  } else if (town === 'capital') {
    // Rowhouses shoulder to shoulder
    ['#8f4636', '#a35a44', '#6f3b32', '#b3a48c', '#8c9aa0', '#a8493c'].forEach((p, k) => {
      const w = 6, h = 9.5 + (k % 3) * 0.8;
      add(1, w, 11, house(w, h, 11, 'flat'), [32, 48, (g) => {
        brick(g, 32, 48, p, r);
        box(g, '#e6e2d4', 0, 0, 32, 3);
        for (let x = 1; x < 32; x += 3) box(g, shade('#e6e2d4', 0.75), x, 3, 1, 1);
        for (const y of [8, 22]) for (const x of [4, 14, 23]) {
          win(g, x, y, 5, 9, '#eeeadf');
          box(g, '#d8d2c0', x - 1, y + 10, 7, 1);
        }
        win(g, 14, 35, 5, 8, '#eeeadf');
        win(g, 23, 35, 5, 8, '#eeeadf');
        box(g, pick(['#23402f', '#7c2a26', '#24344f', '#1f2223']), 4, 34, 6, 11);
        box(g, '#eeeadf', 3, 32, 8, 2);
        box(g, '#b9b4a6', 2, 45, 10, 3);
      }], [16, 48, (g) => brick(g, 16, 48, shade(p, 0.9), r)], '#5a5c5c');
    });
  } else if (town === 'durham' || town === 'campus') {
    if (town === 'durham') {
      // Tobacco warehouses
      for (const p of ['#8c4633', '#7c3f30']) {
        add(1.1, 26, 14, house(26, 8.5, 14, 'flat'), [104, 36, (g) => {
          brick(g, 104, 36, p, r);
          box(g, shade(p, 0.65), 0, 0, 104, 2);
          for (let x = 5; x < 98; x += 12) {
            for (const y of [6, 21]) {
              box(g, shade(p, 0.6), x - 1, y - 2, 9, 1);
              win(g, x, y, 7, 9, '#c9c7ba', '#4b5b60');
              box(g, '#c9c7ba', x, y + 3, 7, 1);
              box(g, '#c9c7ba', x, y + 6, 7, 1);
            }
          }
          box(g, '#d9d4c3', 30, 16, 44, 4);
          for (let x = 33; x < 71; x += 2) if (r() < 0.8) box(g, shade(p, 0.5), x, 17, 1, 2);
        }], [40, 36, (g) => {
          brick(g, 40, 36, shade(p, 0.92), r);
          for (const x of [6, 18, 30]) win(g, x, 8, 5, 8, '#c9c7ba');
        }], '#6b6a66');
      }
    } else {
      for (const p of ['#9a5140', '#8a4738']) {
        add(1, 20, 12, house(20, 8, 12, 'gable', 2.8, 'x', 0.5), [80, 36, (g) => {
          brick(g, 80, 36, p, r);
          for (let x = 5; x < 74; x += 11) for (const y of [5, 20]) win(g, x, y, 5, 9, '#efece2');
          box(g, '#efece2', 33, 17, 14, 19);
          box(g, '#2b3b4a', 36, 21, 8, 15);
          for (const x of [33, 46]) box(g, '#ffffff', x, 17, 1, 19);
        }], [40, 36, (g) => {
          brick(g, 40, 36, p, r);
          for (const x of [8, 18, 28]) win(g, x, 12, 5, 9, '#efece2');
        }], '#4e5557');
      }
    }
    for (const p of ['#e8e4d6', '#c9d4cf', '#d9c9a4']) {
      add(0.8, 10, 8, house(10, 4.4, 8, 'gable', 2.4, 'x', 0.6), [48, 22, (g) => {
        clapboard(g, 48, 22, p, r);
        for (const x of [5, 14, 36]) win(g, x, 6, 6, 9, '#ffffff');
        box(g, pick(['#7c2a26', '#24344f', '#23402f']), 25, 6, 6, 16);
        box(g, '#ffffff', 0, 0, 48, 1);
        // Porch posts
        for (const x of [1, 22, 33, 46]) box(g, '#ffffff', x, 2, 1, 20);
      }], [32, 22, (g) => { clapboard(g, 32, 22, p, r); win(g, 13, 6, 6, 8, '#ffffff'); }], '#5b5a58');
    }
  } else if (town === 'piedmont' || town === 'ridge') {
    for (const p of ['#8e2f27', '#7d3029']) {
      add(0.7, 10, 13, house(10, 5, 13, 'gable', 3.6, 'z', 0.4), [40, 32, (g) => {
        speckle(g, 40, 32, p, r, 0.2, 500);
        for (let x = 0; x < 40; x += 4) box(g, shade(p, 0.75), x, 0, 1, 32);
        box(g, '#e9e4d6', 12, 11, 17, 21);
        box(g, p, 13, 12, 7, 20);
        box(g, p, 21, 12, 7, 20);
        for (let q = 0; q < 7; q++) {
          box(g, '#e9e4d6', 13 + q, 12 + q * 2.8, 1, 3);
          box(g, '#e9e4d6', 27 - q, 12 + q * 2.8, 1, 3);
        }
      }], [32, 24, (g) => {
        speckle(g, 32, 24, p, r, 0.2, 400);
        for (let x = 0; x < 32; x += 4) box(g, shade(p, 0.75), x, 0, 1, 24);
      }], '#8b9294');
    }
    const logs = town === 'ridge';
    for (const p of logs ? ['#6a4c33', '#7a5a3c'] : ['#e8e4d6', '#cfd8cc', '#dccfae']) {
      add(1, 9, 7, house(9, 3.6, 7, 'gable', 2.4, 'x', 0.8), [44, 18, (g) => {
        if (logs) {
          speckle(g, 44, 18, p, r, 0.3, 300);
          for (let y = 0; y < 18; y += 3) { box(g, shade(p, 0.55), 0, y, 44, 1); box(g, shade(p, 1.35), 0, y + 1, 44, 1); }
        } else clapboard(g, 44, 18, p, r);
        const tr = logs ? '#3a2a1d' : '#ffffff';
        win(g, 6, 5, 6, 7, tr);
        win(g, 31, 5, 6, 7, tr);
        box(g, logs ? '#3a2a1d' : '#7c2a26', 19, 4, 6, 14);
      }], [28, 18, (g) => {
        if (logs) { speckle(g, 28, 18, p, r, 0.3, 200); for (let y = 0; y < 18; y += 3) box(g, shade(p, 0.55), 0, y, 28, 1); }
        else clapboard(g, 28, 18, p, r);
        win(g, 11, 5, 5, 6, logs ? '#3a2a1d' : '#ffffff');
      }], logs ? '#4f5a4c' : '#66625c');
    }
  } else if (town === 'winter') {
    for (const p of ['#5a3f2c', '#7a2f28', '#4c4a44']) {
      const lit = '#ffc46a';
      add(1, 9, 7, house(9, 3.6, 7, 'gable', 2.9, 'x', 0.9), [44, 18, (g) => {
        speckle(g, 44, 18, p, r, 0.3, 300);
        for (let y = 0; y < 18; y += 3) box(g, shade(p, 0.55), 0, y, 44, 1);
        for (const x of [5, 31]) win(g, x, 5, 7, 7, '#e8e4d6', '#33424b', lit);
        box(g, '#2c211a', 19, 4, 6, 14);
        box(g, '#dfe8ee', 0, 16, 44, 2);
      }], [28, 18, (g) => {
        speckle(g, 28, 18, p, r, 0.3, 200);
        for (let y = 0; y < 18; y += 3) box(g, shade(p, 0.55), 0, y, 28, 1);
        box(g, '#dfe8ee', 0, 16, 28, 2);
      }], '#dfe8ee', false, (g) => {
        for (const x of [5, 31]) { box(g, lit, x, 5, 7, 7); box(g, '#000', x + 3, 5, 1, 7); }
      });
    }
  }
  return out;
}

/* ---------- landmarks ---------- */

// The Old Well at UNC. A fair landmark for a water institute
function oldWell(keep: Ctx['keep']) {
  const g = new Group();
  const white = keep(new MeshLambertMaterial({ color: '#f4f3ec' }));
  const base = new Mesh(keep(new CylinderGeometry(3.4, 3.7, 0.5, 16)), keep(new MeshLambertMaterial({ color: '#a9785f' })));
  base.position.y = 0.25;
  g.add(base);
  const colGeo = keep(new CylinderGeometry(0.2, 0.24, 3.4, 8));
  for (let i = 0; i < 8; i++) {
    const c = new Mesh(colGeo, white);
    c.position.set(Math.cos((i * Math.PI) / 4) * 2.7, 2.2, Math.sin((i * Math.PI) / 4) * 2.7);
    g.add(c);
  }
  const ring = new Mesh(keep(new CylinderGeometry(3.15, 3.15, 0.55, 16)), white);
  ring.position.y = 4.15;
  const dome = new Mesh(keep(new SphereGeometry(2.9, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2)), keep(new MeshLambertMaterial({ color: '#7d8f96' })));
  dome.position.y = 4.4;
  dome.scale.y = 0.62;
  const fount = new Mesh(keep(new BoxGeometry(0.7, 1.0, 0.7)), white);
  fount.position.y = 1.0;
  g.add(ring, dome, fount);
  return g;
}

function federal(keep: Ctx['keep'], r: () => number) {
  const g = new Group();
  const [c, x] = canvas(128, 36);
  speckle(x, 128, 36, '#dedacb', r, 0.08, 900);
  box(x, '#c3beac', 0, 0, 128, 3);
  for (let k = 0; k < 13; k++) {
    const px = 6 + k * 9.2;
    box(x, '#5b6468', px + 4, 8, 4, 24);
    box(x, '#f3f0e4', px, 6, 3, 27);
    box(x, '#b7b2a0', px + 3, 6, 1, 27);
  }
  box(x, '#c9c4b2', 0, 33, 128, 3);
  const front = keep(new MeshLambertMaterial({ map: keep(tex(c, false)) }));
  const plain = keep(new MeshLambertMaterial({ color: '#d5d0bf' }));
  g.add(new Mesh(keep(house(34, 10, 15, 'gable', 3, 'x', 0.6)), [front, plain, plain]));
  return g;
}

function smokestack(keep: Ctx['keep'], r: () => number) {
  const g = new Group();
  const [c, x] = canvas(16, 64);
  brick(x, 16, 64, '#8c4633', r);
  box(x, '#e8e4d6', 0, 10, 16, 14);
  const m = new Mesh(keep(new CylinderGeometry(1.0, 1.5, 24, 10)), keep(new MeshLambertMaterial({ map: keep(tex(c)) })));
  m.position.y = 11.5;
  g.add(m);
  return g;
}

function pagoda(keep: Ctx['keep']) {
  const g = new Group();
  const wall = keep(new MeshLambertMaterial({ color: '#c9b48c' })), roof = keep(new MeshLambertMaterial({ color: '#3c4144', flatShading: true }));
  for (let k = 0; k < 6; k++) {
    const w = 3.0 - k * 0.32;
    const b = new Mesh(keep(new CylinderGeometry(w * 0.82, w * 0.82, 2.2, 8)), wall);
    b.position.y = 1.1 + k * 2.9;
    const e = new Mesh(keep(new CylinderGeometry(w * 0.7, w * 1.35, 0.8, 8)), roof);
    e.position.y = 2.5 + k * 2.9;
    g.add(b, e);
  }
  const top = new Mesh(keep(new ConeGeometry(0.35, 3, 6)), roof);
  top.position.y = 19.4;
  g.add(top);
  return g;
}

/* ---------- putting it along the road ---------- */

const PLAN: Record<Town, { share: number; gap: number; poles: 'wires' | 'bundle' | 'lamps' | null; barrier: Barrier; row: boolean }> = {
  hanoi: { share: 0.62, gap: 0.05, poles: 'bundle', barrier: 'rail', row: true },
  jiangnan: { share: 0.62, gap: 1.2, poles: 'lamps', barrier: 'rail', row: true },
  capital: { share: 0.5, gap: 0.0, poles: 'lamps', barrier: 'rail', row: true },
  durham: { share: 0.34, gap: 7, poles: 'wires', barrier: 'rail', row: false },
  campus: { share: 0.3, gap: 9, poles: 'lamps', barrier: 'fence', row: false },
  piedmont: { share: 0.24, gap: 12, poles: 'wires', barrier: 'bales', row: false },
  ridge: { share: 0.18, gap: 14, poles: null, barrier: 'fence', row: false },
  winter: { share: 0.22, gap: 13, poles: null, barrier: 'snowbank', row: false },
};

function barrierTexture(kind: Barrier, r: () => number) {
  const [c, g] = canvas(64, 16);
  g.clearRect(0, 0, 64, 16);
  if (kind === 'rail') {
    for (const x of [6, 38]) box(g, '#6f7678', x, 4, 3, 12);
    box(g, '#b4bbbd', 0, 3, 64, 7);
    box(g, '#dfe4e4', 0, 4, 64, 1);
    box(g, '#7f8789', 0, 6, 64, 1);
    box(g, '#dfe4e4', 0, 8, 64, 1);
  } else if (kind === 'fence') {
    for (const x of [4, 36]) box(g, '#5f4c38', x, 0, 4, 16);
    for (const y of [2, 7, 12]) { box(g, '#7d674d', 0, y, 64, 2); box(g, '#96805f', 0, y, 64, 1); }
  } else if (kind === 'bales') {
    speckle(g, 64, 16, '#c9a85a', r, 0.4, 500);
    for (const x of [0, 21, 42]) box(g, '#7d6432', x, 0, 1, 16);
    for (const x of [7, 14, 28, 35, 49, 56]) box(g, '#e6d9a8', x, 0, 1, 16);
    box(g, '#dcc078', 0, 0, 64, 1);
  }
  return tex(c);
}

// Returns a test for whether a spot is already built on, so trees keep clear
export function buildScenery(ctx: Ctx) {
  const { scene, t, town, heightAt, nearest, waterLevel, r, keep } = ctx;
  const W = t.width, plan = PLAN[town];
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, rad: number) => taken.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + rad);
  const at = (s: number) => Math.max(0, Math.min(t.n - 1, Math.round(s / STEP)));
  const dummy = new Object3D();

  // side: + is the driver's left
  const spot = (s: number, side: number, off: number) => {
    const i = at(s);
    const x = t.x[i] + t.tz[i] * off * side, z = t.z[i] - t.tx[i] * off * side;
    // Turn the front toward the road
    return { x, z, y: heightAt(x, z).h, rot: Math.atan2(-t.tz[i] * side, t.tx[i] * side), i };
  };

  const landmark = (g: Group, s: number, side: number, off: number, rad: number) => {
    const p = spot(s, side, off);
    if (nearest(p.x, p.z).d < W / 2 + 8 + rad * 0.6) return;
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.rot;
    scene.add(g);
    taken.push({ x: p.x, z: p.z, r: rad });
  };
  // Straights read best: find the longest gentle stretches
  const calm: number[] = [];
  for (let s = 80; s < t.finishS - 60; s += 20) {
    let worst = 0;
    for (let k = -25; k <= 25; k += 5) worst = Math.max(worst, Math.abs(t.curv[at(s + k)]));
    if (worst < 0.012) calm.push(s);
  }
  const quiet = (f: number) => calm.length ? calm[Math.min(calm.length - 1, Math.floor(calm.length * f))] : t.length * f;
  if (town === 'piedmont') landmark(oldWell(keep), quiet(0.18), 1, W / 2 + 13, 5);
  if (town === 'campus') landmark(oldWell(keep), quiet(0.55), -1, W / 2 + 13, 5);
  if (town === 'capital') {
    landmark(federal(keep, r), quiet(0.2), -1, W / 2 + 18, 19);
    landmark(federal(keep, r), quiet(0.7), 1, W / 2 + 18, 19);
  }
  if (town === 'durham') landmark(smokestack(keep, r), quiet(0.4), 1, W / 2 + 26, 3);
  if (town === 'jiangnan') landmark(pagoda(keep), quiet(0.35), -1, W / 2 + 16, 5);

  // Settlements: stretches of road with buildings on both sides
  const list = kinds(town, r, keep);
  const placed = list.map(() => [] as Matrix4[]);
  const total = list.reduce((a, k) => a + k.weight, 0);
  const choose = () => {
    let x = r() * total;
    for (let i = 0; i < list.length; i++) if ((x -= list[i].weight) <= 0) return i;
    return 0;
  };
  for (let s = 50; s < t.finishS + 40;) {
    const len = 70 + r() * 90;
    if (r() < plan.share) {
      for (const side of [1, -1]) {
        if (!plan.row && r() < 0.35) continue;
        for (let q = s; q < s + len;) {
          const ki = choose(), k = list[ki];
          const p = spot(q + k.w / 2, side, W / 2 + 9.2 + k.d / 2 + (plan.row ? r() * 0.5 : r() * 5));
          const curve = t.curv[p.i];
          const rad = Math.max(k.w, k.d) / 2;
          // Inside a bend the fronts would overlap; let the trees have it
          const tight = curve * side > 0.012;
          const y = waterLevel !== null ? Math.max(p.y, waterLevel + 0.25) : p.y;
          const clear = nearest(p.x, p.z).d > W / 2 + 8 + k.d / 2;
          if (!tight && clear && Math.abs(curve) < 0.03 && free(p.x, p.z, plan.row ? k.w * 0.42 : rad)) {
            dummy.position.set(p.x, y - 0.05, p.z);
            dummy.rotation.set(0, p.rot, 0);
            dummy.scale.set(1, 0.94 + r() * 0.14, 1);
            dummy.updateMatrix();
            placed[ki].push(dummy.matrix.clone());
            taken.push({ x: p.x, z: p.z, r: plan.row ? k.w * 0.55 : rad });
          }
          q += k.w + plan.gap * (0.6 + r() * 0.9);
        }
      }
    }
    s += len + 20;
  }
  list.forEach((k, i) => {
    if (!placed[i].length) return;
    const im = new InstancedMesh(k.geo, k.mats, placed[i].length);
    placed[i].forEach((m, j) => im.setMatrixAt(j, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    scene.add(im);
    keep(im);
  });

  // Poles down one side, and the wires between them
  if (plan.poles) {
    const lamps = plan.poles === 'lamps';
    const H = lamps ? 5 : 7.5, side = -1, every = lamps ? 42 : 34;
    const spots = [];
    for (let s = 30; s < t.length - 20; s += every) spots.push(spot(s, side, W / 2 + 8.3));
    const pole = keep(new CylinderGeometry(0.09, 0.14, H, 6));
    pole.translate(0, H / 2, 0);
    const mat = keep(new MeshLambertMaterial({ color: lamps ? '#3c4646' : plan.poles === 'bundle' ? '#a9a79c' : '#5d4a38' }));
    const im = new InstancedMesh(pole, mat, spots.length);
    const armGeo = keep(new BoxGeometry(lamps ? 0.5 : 2, 0.14, lamps ? 0.5 : 0.14));
    const arm = new InstancedMesh(armGeo, lamps ? keep(new MeshLambertMaterial({ color: '#f2efd6' })) : mat, spots.length);
    spots.forEach((p, i) => {
      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y - 0.3, p.z);
      dummy.rotation.set(0, p.rot + (lamps ? 0 : Math.PI / 2), 0);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      dummy.position.y = p.y + H - (lamps ? 0.2 : 0.8);
      dummy.updateMatrix();
      arm.setMatrixAt(i, dummy.matrix);
    });
    im.computeBoundingSphere();
    arm.computeBoundingSphere();
    keep(im);
    keep(arm);
    scene.add(im, arm);
    if (!lamps) {
      const strands = plan.poles === 'bundle' ? 9 : 3;
      const pts: number[] = [];
      for (let i = 0; i + 1 < spots.length; i++) {
        const a = spots[i], b = spots[i + 1];
        for (let w = 0; w < strands; w++) {
          const o = plan.poles === 'bundle' ? (r() - 0.5) * 0.5 : (w - 1) * 0.8;
          const drop = plan.poles === 'bundle' ? r() * 0.9 : 0, sag = 0.5 + (plan.poles === 'bundle' ? r() * 0.9 : 0.2);
          const P = (k: number) => {
            const ox = Math.cos(a.rot + Math.PI / 2) * o, oz = -Math.sin(a.rot + Math.PI / 2) * o;
            return [a.x + (b.x - a.x) * k + ox, a.y + H - 0.7 - drop + (b.y - a.y) * k - sag * 4 * k * (1 - k), a.z + (b.z - a.z) * k + oz];
          };
          for (let k = 0; k < 5; k++) pts.push(...P(k / 5), ...P((k + 1) / 5));
        }
      }
      const lg = keep(new BufferGeometry());
      lg.setAttribute('position', new Float32BufferAttribute(pts, 3));
      scene.add(new LineSegments(lg, keep(new LineBasicMaterial({ color: '#22282a' }))));
    }
  }

  // Barriers where the outside of a corner would otherwise be a guess
  const stretches: { a: number; b: number; side: number }[] = [];
  if (plan.barrier === 'snowbank') stretches.push({ a: 0, b: t.length, side: 1 }, { a: 0, b: t.length, side: -1 });
  else {
    for (const n of t.notes) if (n.kind === 'corner' && n.grade <= 4) stretches.push({ a: n.s - 6, b: n.end + 10, side: -n.dir });
  }
  const bmat = plan.barrier === 'snowbank'
    ? keep(new MeshLambertMaterial({ color: '#e4edf3', side: DoubleSide, flatShading: true }))
    : keep(new MeshLambertMaterial({ map: keep(barrierTexture(plan.barrier, r)), alphaTest: 0.5, side: DoubleSide }));
  const height = { rail: 0.8, fence: 1.15, bales: 0.75, snowbank: 0 }[plan.barrier];
  for (const { a, b, side } of stretches) {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const i0 = at(a), i1 = at(b), jump = plan.barrier === 'snowbank' ? 3 : 2;
    let rows = 0;
    const strip = plan.barrier === 'snowbank' ? 4 : 2;
    for (let i = i0; i <= i1; i += jump) {
      const lx = t.tz[i] * side, lz = -t.tx[i] * side;
      if (strip === 4) {
        const k = 0.75 + r() * 0.6;
        for (const [o, h] of [[W / 2 + 0.7, -0.1], [W / 2 + 1.7, 0.45 * k], [W / 2 + 3.0, 0.62 * k], [W / 2 + 4.6, -0.1]] as const) {
          pos.push(t.x[i] + lx * o, t.y[i] + h, t.z[i] + lz * o);
          uv.push(0, 0);
        }
      } else {
        const o = W / 2 + 7.55, x = t.x[i] + lx * o, z = t.z[i] + lz * o, y = t.y[i] - 0.06;
        pos.push(x, y, z, x, y + height, z);
        const u = (i * STEP) / (plan.barrier === 'bales' ? 3.6 : 4);
        uv.push(u, 0, u, 1);
      }
      if (rows++) {
        const v = (rows - 2) * strip;
        for (let q = 0; q < strip - 1; q++) idx.push(v + q, v + q + 1, v + q + strip, v + q + 1, v + q + strip + 1, v + q + strip);
      }
    }
    if (rows < 2) continue;
    const g = keep(new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new Mesh(g, bmat));
  }

  return (x: number, z: number) => !free(x, z, 2.2);
}
