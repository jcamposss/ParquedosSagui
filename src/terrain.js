import * as THREE from 'three';
import { url } from './data.js';

// Terreno do entorno urbano (dentro do parque fica logo abaixo do piso dos modelos SketchUp).
export function buildTerrain(meta, hf, loader) {
  const W = meta.world;
  const nx = hf.nx, nz = hf.nz;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  const sx = W.x1 - W.x0, sz = W.z1 - W.z0;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const k = iz * nx + ix;
    const x = hf.x0 + ix * hf.cell, z = hf.z0 + iz * hf.cell;
    pos[k * 3] = x; pos[k * 3 + 1] = hf.h[k]; pos[k * 3 + 2] = z;
    uv[k * 2] = (x - W.x0) / sx; uv[k * 2 + 1] = 1 - (z - W.z0) / sz;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let o = 0;
  for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
    const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1;
    idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const tex = loader.load(url('data/outside.jpg'));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  addDetailNoise(mat, 0.18);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terreno';

  // chão distante (além da área modelada), some na neblina
  const far = new THREE.Mesh(new THREE.RingGeometry(700, 9000, 64, 1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x6d7a5a, roughness: 1 }));
  far.position.y = 4.2;
  far.name = 'chao-distante';
  const g = new THREE.Group();
  g.add(mesh, far);
  return g;
}

// variação de cor em coordenadas do mundo (quebra a repetição/planura dos materiais de cor sólida)
export function addDetailNoise(mat, amount = 0.12, scale = 1.0, tint = null) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoiseAmt = { value: amount };
    sh.uniforms.uNoiseScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wpN = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpN = instanceMatrix * wpN;
        #endif
        vWP = (modelMatrix * wpN).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP;
        uniform float uNoiseAmt; uniform float uNoiseScale;
        float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hsh(i),hsh(i+vec2(1,0)),f.x), mix(hsh(i+vec2(0,1)),hsh(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vn(p); p*=2.03; a*=0.5; } return s; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 q = vWP.xz * uNoiseScale;
          float n = fbm(q * 0.35) * 0.6 + fbm(q * 3.1) * 0.4;
          diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * uNoiseAmt;
          ${tint ? `diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(${tint.join(',')}), smoothstep(0.45, 0.75, fbm(q * 0.08)));` : ''}
        }`);
  };
  mat.customProgramCacheKey = () => 'noise' + amount + '_' + scale + (tint ? tint.join() : '');
  return mat;
}
