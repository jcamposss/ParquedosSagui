// Carregamento dos dados gerados pelo pipeline (tools/) e amostragem do relevo.
export const BASE = import.meta.env.BASE_URL || '/';
export const url = (p) => BASE + p.replace(/^\//, '');

export async function json(p) {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error('falha ao carregar ' + p);
  return r.json();
}
export async function bin(p) {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error('falha ao carregar ' + p);
  return r.arrayBuffer();
}
export function image(p) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = url(p);
  });
}

// grade de alturas do entorno: amostras em x = x0 + 0.5 + cell*ix (grade fina de 1 m reduzida a cada 2)
export class HeightField {
  constructor(meta, buf) {
    const H = meta.height;
    this.nx = H.nx; this.nz = H.nz; this.cell = H.cell;
    this.x0 = H.x0 + 0.5; this.z0 = H.z0 + 0.5;
    this.h = new Float32Array(buf);
  }
  sample(x, z) {
    const fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell;
    const ix = Math.max(0, Math.min(this.nx - 2, Math.floor(fx)));
    const iz = Math.max(0, Math.min(this.nz - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
    const h = this.h, n = this.nx, i = iz * n + ix;
    const a = h[i] * (1 - tx) + h[i + 1] * tx;
    const b = h[i + n] * (1 - tx) + h[i + n + 1] * tx;
    return a * (1 - tz) + b * tz;
  }
}

// gerador pseudoaleatório determinístico
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
