// The player's Tiguan as something that can be driven: wheels that turn and
// steer, panels that dent, and paint that picks up the road. The source model
// is ~50 meshes; this bakes it down to one per material.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshPhongMaterial,
  ShaderMaterial,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dent } from './damage';

type Shaded = MeshLambertMaterial | MeshPhongMaterial;

interface Mud { amount: { value: number }; color: { value: Color } }

// Mud is worked out per pixel: it climbs from the sills, sprays back from the
// wheel arches and coats the tail. The panels have too few vertices to hold it.
function muddy(m: Shaded, mud: Mud, wheel: boolean) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.mud = mud.amount;
    shader.uniforms.mudColor = mud.color;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCar;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCar; uniform float mud; uniform vec3 mudColor;
        float mudHash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float splat = 0.6 * mudHash(floor(vCar * 9.0)) + 0.4 * mudHash(floor(vCar * 34.0));
          ${wheel ? 'float reach = 0.75;' : `
          float low = clamp(1.0 - (vCar.y - 0.15) / 0.95, 0.0, 1.0);
          float spray = max(0.0, 1.0 - length(vec2(vCar.y - 0.45, min(abs(vCar.z + 2.1), abs(vCar.z - 0.75)))) / 0.8);
          float tail = smoothstep(-1.5, -2.2, vCar.z) * 0.4;
          float reach = low * 1.15 + spray * 0.5 + tail + 0.06;`}
          float k = smoothstep(0.16, 0.5, mud * reach * (0.45 + splat));
          diffuseColor.rgb = mix(diffuseColor.rgb, mudColor * (0.8 + 0.4 * splat), k * 0.92);
        }`);
  };
  m.customProgramCacheKey = () => (wheel ? 'mud-wheel' : 'mud');
}

interface Panel {
  mesh: Mesh;
  rest: Float32Array;
  paint: boolean;
  seed: Float32Array; // per-vertex jitter so creases are not smooth bowls
}

interface Wheel { pivot: Group; spin: Mesh; front: boolean }

// Positions in car space: nose toward +z, ground at y = 0
function bake(m: Mesh) {
  const src = m.geometry, n = src.attributes.position.count;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const v = new Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(src.attributes.position as BufferAttribute, i).applyMatrix4(m.matrixWorld);
    pos.set([-v.x, v.y, -v.z], i * 3);
    if (src.attributes.uv) uv.set([src.attributes.uv.getX(i), src.attributes.uv.getY(i)], i * 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  const idx = src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i);
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function splitWheels(g: BufferGeometry) {
  const pos = g.attributes.position, idx = g.index!;
  const parts: number[][] = [[], [], [], []]; // front-left, front-right, rear-left, rear-right
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    const x = pos.getX(a) + pos.getX(b) + pos.getX(c), z = pos.getZ(a) + pos.getZ(b) + pos.getZ(c);
    parts[(z > 0 ? 0 : 2) + (x > 0 ? 0 : 1)].push(a, b, c);
  }
  return parts.map((list) => {
    const map = new Map<number, number>();
    const p: number[] = [], uv: number[] = [], nr: number[] = [], ix: number[] = [];
    for (const i of list) {
      let j = map.get(i);
      if (j === undefined) {
        j = map.size;
        map.set(i, j);
        p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        uv.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i));
        nr.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i));
      }
      ix.push(j);
    }
    const w = new BufferGeometry();
    w.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    w.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    w.setAttribute('normal', new BufferAttribute(new Float32Array(nr), 3));
    w.setIndex(ix);
    w.computeBoundingBox();
    const hub = w.boundingBox!.getCenter(new Vector3());
    w.translate(-hub.x, -hub.y, -hub.z);
    return { geo: w, hub };
  });
}

export class RallyCar {
  readonly root = new Group();
  readonly body = new Group(); // leans on its springs; the wheels do not
  readonly materials: Shaded[] = [];
  private panels: Panel[] = [];
  private wheels: Wheel[] = [];
  private mud: Mud = { amount: { value: 0 }, color: { value: new Color('#8f7a5c') } };
  private dents: Dent[] = [];

  constructor(model: Group) {
    model.updateMatrixWorld(true);
    const groups = new Map<string, { mat: Material; geos: BufferGeometry[] }>();
    let tyres: { geo: BufferGeometry; mat: Material } | null = null;
    model.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as Material;
      const geo = bake(m);
      if (/tire/i.test(m.name) || /^Tires/i.test(mat.name)) {
        tyres = { geo, mat };
        return;
      }
      const k = mat.name || mat.uuid;
      (groups.get(k) ?? groups.set(k, { mat, geos: [] }).get(k)!).geos.push(geo);
    });
    this.root.add(this.body);

    for (const { mat, geos } of groups.values()) {
      const geo = mergeGeometries(geos)!;
      geos.forEach((g) => g.dispose());
      const n = geo.attributes.position.count;
      geo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      const own = mat.clone() as Shaded;
      own.name = mat.name;
      own.vertexColors = true;
      muddy(own, this.mud, false);
      this.materials.push(own);
      const mesh = new Mesh(geo, own);
      this.body.add(mesh);
      const seed = new Float32Array(n);
      const p = geo.attributes.position;
      for (let i = 0; i < n; i++) {
        // Keyed on position, so meshes that share an edge crumple together
        const h = Math.sin(Math.round(p.getX(i) * 50) * 12.99 + Math.round(p.getY(i) * 50) * 78.23 + Math.round(p.getZ(i) * 50) * 37.72) * 43758.5;
        seed[i] = h - Math.floor(h);
      }
      this.panels.push({ mesh, rest: (p.array as Float32Array).slice(), paint: /Car Paint|Gris Ascot/i.test(mat.name), seed });
    }

    if (tyres) {
      const { geo, mat } = tyres as { geo: BufferGeometry; mat: Material };
      const own = mat.clone() as Shaded;
      own.name = mat.name;
      muddy(own, this.mud, true);
      this.materials.push(own);
      splitWheels(geo).forEach(({ geo: g, hub }, i) => {
        const pivot = new Group();
        pivot.position.copy(hub);
        const spin = new Mesh(g, own);
        pivot.add(spin);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, front: i < 2 });
      });
      geo.dispose();
    }
  }

  find(re: RegExp) {
    return this.materials.filter((m) => re.test(m.name));
  }

  turnWheels(distance: number, steer: number, locked: boolean) {
    for (const w of this.wheels) {
      if (!(locked && !w.front)) w.spin.rotation.x = (w.spin.rotation.x + distance / 0.35) % (Math.PI * 2);
      if (w.front) w.pivot.rotation.y = steer;
    }
  }

  setDirtColor(hex: string) {
    this.mud.color.value.set(hex);
  }

  setDirt(v: number) {
    this.mud.amount.value = Math.min(1, v);
  }

  setDents(list: Dent[]) {
    this.dents = [...list];
    this.bend(this.panels);
    this.paint();
  }

  addDent(d: Dent) {
    this.dents.push(d);
    this.bend(this.panels);
    this.paint();
  }

  private bend(panels: Panel[]) {
    for (const p of panels) {
      const attr = p.mesh.geometry.attributes.position as BufferAttribute;
      const a = attr.array as Float32Array;
      a.set(p.rest);
      for (const d of this.dents) {
        const R = 0.62 + d.a * 0.75, depth = 0.1 + d.a * 0.34;
        for (let i = 0; i < p.seed.length; i++) {
          const x = p.rest[i * 3] - d.p[0], y = p.rest[i * 3 + 1] - d.p[1], z = p.rest[i * 3 + 2] - d.p[2];
          const q = (x * x + y * y * 0.8 + z * z) / (R * R);
          if (q >= 1) continue;
          const k = (1 - q) * depth * (0.55 + p.seed[i] * 0.8);
          a[i * 3] += d.d[0] * k;
          a[i * 3 + 1] += d.d[1] * k - k * 0.12;
          a[i * 3 + 2] += d.d[2] * k;
        }
      }
      // Nothing caves in further than a crumple zone would
      for (let i = 0; i < a.length; i++) a[i] = p.rest[i] + Math.max(-0.42, Math.min(0.42, a[i] - p.rest[i]));
      attr.needsUpdate = true;
      p.mesh.geometry.computeVertexNormals();
    }
  }

  // Scrapes: bare metal and grime around each dent
  private paint() {
    for (const p of this.panels) {
      if (!p.paint) continue;
      const col = p.mesh.geometry.attributes.color as BufferAttribute;
      const c = col.array as Float32Array;
      for (let i = 0; i < p.seed.length; i++) {
        let scrape = 0;
        for (const d of this.dents) {
          const x = p.rest[i * 3] - d.p[0], y = p.rest[i * 3 + 1] - d.p[1], z = p.rest[i * 3 + 2] - d.p[2];
          const q = (x * x + y * y + z * z) / (0.75 + d.a * 0.5) ** 2;
          if (q < 1) scrape = Math.max(scrape, (1 - q) * (0.25 + d.a * 0.6) * (0.5 + p.seed[i] * 0.5));
        }
        c.fill(1 - scrape * 0.75, i * 3, i * 3 + 3);
      }
      col.needsUpdate = true;
    }
  }

  dispose() {
    for (const p of this.panels) p.mesh.geometry.dispose();
    for (const w of this.wheels) w.spin.geometry.dispose();
    for (const m of this.materials) m.dispose();
  }
}

// Your best run, as a pale outline of the same car
export function ghostCar(model: Group) {
  model.updateMatrixWorld(true);
  const geos: BufferGeometry[] = [];
  model.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) geos.push(bake(m));
  });
  const geo = mergeGeometries(geos)!;
  geos.forEach((g) => g.dispose());
  const mat = new ShaderMaterial({
    uniforms: { fade: { value: 1 } },
    vertexShader: `
      varying float vRim; varying float vD;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
        vD = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float fade; varying float vRim; varying float vD;
      void main() {
        float a = (0.12 + 0.55 * pow(vRim, 1.6)) * fade * smoothstep(3.0, 9.0, vD);
        gl_FragColor = vec4(vec3(0.62, 0.86, 0.95), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}
