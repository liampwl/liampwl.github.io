// Tiny canvases filtered nearest: every texture in the stage is made here.
import { CanvasTexture, Color, NearestFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

export function tex(c: HTMLCanvasElement, repeat = true): Texture {
  const t = new CanvasTexture(c);
  t.magFilter = NearestFilter;
  t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

export function shade(hex: string, k: number) {
  const c = new Color(hex);
  c.r = Math.min(1, c.r * k);
  c.g = Math.min(1, c.g * k);
  c.b = Math.min(1, c.b * k);
  return `#${c.getHexString()}`;
}

export function speckle(g: CanvasRenderingContext2D, w: number, h: number, base: string, r: () => number, spread: number, n: number) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    g.fillStyle = shade(base, 1 + (r() - 0.5) * spread);
    g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1, 1);
  }
}
