import * as THREE from 'three';

// Piscina vertical (setor 8): praça de jatos d'água que saem do piso (referência: Parque Madureira, citada no TCC).
// Jatos em grade sobre o piso da praça, com coreografia em ondas; partículas balísticas, respingos e piso molhado.
export function buildFountain(scene, park, collider = null, center = [-126.2, -463.5]) {
  // localiza o piso da praça (concreto polido) por um raio no centro do setor e expande pelos triângulos conectados
  const rc = new THREE.Raycaster(new THREE.Vector3(center[0], 30, center[1]), new THREE.Vector3(0, -1, 0));
  const hit = rc.intersectObject(park.group, true).find((h) => !h.object.userData.foliage);
  const tris = [];
  let y0 = 0.1;
  if (hit) {
    const o = hit.object, y = hit.point.y; y0 = y + 0.01;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const nT = idx ? idx.count / 3 : pos.count / 3;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const cand = [];
    for (let t = 0; t < nT; t++) {
      const ia = idx ? idx.getX(t * 3) : t * 3, ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      A.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld); B.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld); C.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
      if (Math.abs(A.y - y) > 0.03 || Math.abs(B.y - y) > 0.03 || Math.abs(C.y - y) > 0.03) continue;
      if (Math.hypot(A.x - center[0], A.z - center[1]) > 45) continue;
      cand.push([[A.x, A.z], [B.x, B.z], [C.x, C.z]]);
    }
    // conectividade por vértices compartilhados
    const key = (p) => Math.round(p[0] * 100) + ',' + Math.round(p[1] * 100);
    const byV = new Map();
    cand.forEach((t, i) => t.forEach((p) => { const k = key(p); (byV.get(k) || byV.set(k, []).get(k)).push(i); }));
    const inTri = (t, x, z) => { const [a, b, c] = t; const d1 = (x - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (z - b[1]), d2 = (x - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (z - c[1]), d3 = (x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (z - a[1]); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
    // peças do mesmo piso (mesma cota) até 22 m do ponto central — o piso é formado por placas não conectadas
    for (const t of cand) { const cxT = (t[0][0] + t[1][0] + t[2][0]) / 3, czT = (t[0][1] + t[1][1] + t[2][1]) / 3; if (Math.hypot(cxT - hit.point.x, czT - hit.point.z) < 22) tris.push(t); }
    park.__inPlaza = (x, z) => tris.some((t) => inTri(t, x, z));
  }
  const inside = (x, z, m) => !tris.length || [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([a, b]) => tris.some((t) => {
    const [p, q2, r] = t; const d1 = (x + a - q2[0]) * (p[1] - q2[1]) - (p[0] - q2[0]) * (z + b - q2[1]), d2 = (x + a - r[0]) * (q2[1] - r[1]) - (q2[0] - r[0]) * (z + b - r[1]), d3 = (x + a - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (z + b - p[1]);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); }));
  // retângulo orientado (PCA) do piso encontrado
  const pts = tris.flat();
  let cx = center[0], cz = center[1], ax = new THREE.Vector2(1, 0), hl = 10, hw = 7;
  if (pts.length) {
    cx = pts.reduce((a, q) => a + q[0], 0) / pts.length; cz = pts.reduce((a, q) => a + q[1], 0) / pts.length;
    let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of pts) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz); ax.set(Math.cos(ang), Math.sin(ang));
    let mu = 0, mv = 0; for (const [x, z] of pts) { mu = Math.max(mu, Math.abs((x - cx) * ax.x + (z - cz) * ax.y)); mv = Math.max(mv, Math.abs(-(x - cx) * ax.y + (z - cz) * ax.x)); }
    hl = mu; hw = mv;
  }
  // grade de bocais: amostra o piso por raios no colisor (BVH) e só aceita pontos na mesma cota da praça,
  // com 1,5 m de piso livre em volta
  const jets = [];
  const sp = 2.6;
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const flat = (x, z) => {
    if (!collider) return inside(x, z, 0);
    ray.origin.set(x, y0 + 4, z);
    const h = collider.geometry.boundsTree.raycastFirst(ray, THREE.DoubleSide);
    return h && Math.abs(h.point.y - (y0 - 0.01)) < 0.04;
  };
  const ok = (x, z) => flat(x, z) && [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [1.1, 1.1], [-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1]].every(([a, b]) => flat(x + a, z + b));
  const R = 24, hx = hit ? hit.point.x : center[0], hz = hit ? hit.point.z : center[1];
  const cand2 = [];
  for (let j = 0, w = -R; w <= R; w += sp * 0.866, j++) for (let u = -R + (j % 2 ? sp / 2 : 0); u <= R; u += sp) {
    const x = hx + u, z = hz + w;
    if (ok(x, z)) cand2.push([x, z]);
  }
  // só a região conectada ao ponto central
  const seen = new Set(); const stack = [];
  let best = 0; cand2.forEach((c, i) => { const d = Math.hypot(c[0] - hx, c[1] - hz); if (i === 0 || d < Math.hypot(cand2[best][0] - hx, cand2[best][1] - hz)) best = i; });
  if (cand2.length) { stack.push(best); seen.add(best); }
  while (stack.length) { const i = stack.pop(); cand2.forEach((c, k) => { if (!seen.has(k) && Math.hypot(c[0] - cand2[i][0], c[1] - cand2[i][1]) < sp * 1.05) { seen.add(k); stack.push(k); } }); }
  const sel = [...seen].map((i) => cand2[i]);
  let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
  for (const [x, z] of sel) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
  for (const [x, z] of sel) jets.push([x, y0, z, (x - mnx) / Math.max(1, mxx - mnx), (z - mnz) / Math.max(1, mxz - mnz)]);
  if (sel.length) { cx = (mnx + mxx) / 2; cz = (mnz + mxz) / 2; hl = (mxx - mnx) / 2; hw = (mxz - mnz) / 2; }
  // mantém os mais próximos do centro se passar do limite
  jets.sort((a, b) => Math.hypot(a[0] - cx, a[2] - cz) - Math.hypot(b[0] - cx, b[2] - cz));
  if (jets.length > 40) jets.length = 40;
  const PER = 320, N = jets.length * PER;
  const base = new Float32Array(N * 3), seed = new Float32Array(N * 4), jinfo = new Float32Array(N * 2);
  for (let k = 0; k < jets.length; k++) for (let q = 0; q < PER; q++) {
    const i = k * PER + q;
    base.set(jets[k].slice(0, 3), i * 3);
    seed.set([Math.random(), Math.random() * Math.PI * 2, Math.random(), Math.random()], i * 4);
    jinfo.set([jets[k][3], jets[k][4]], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aJet', new THREE.BufferAttribute(jinfo, 2));
  const U = { uT: { value: 0 }, uLight: { value: 1 }, uScale: { value: 800 }, uSun: { value: new THREE.Color(1, 1, 1) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: `uniform float uT, uScale; attribute vec4 aSeed; attribute vec2 aJet; varying float vA; varying float vTop;
      void main(){
        // coreografia: ondas de altura que percorrem a grade
        float wave = 0.5 + 0.5 * sin(uT * 0.9 - aJet.x * 5.0 + aJet.y * 2.0);
        float pulse = step(0.25, fract(uT * 0.07 + aJet.y * 0.5));
        float H = mix(0.35, 2.6, wave) * mix(0.25, 1.0, pulse);
        float v0 = sqrt(2.0 * 9.81 * H);
        float life = 2.0 * v0 / 9.81 + 0.35;
        float age = fract(uT / life + aSeed.x) * life;
        float spread = 0.06 + 0.35 * aSeed.z * aSeed.z;
        vec2 dir = vec2(cos(aSeed.y), sin(aSeed.y)) * spread;
        float vy = v0 * (0.9 + 0.1 * aSeed.w);
        float tt = min(age, 2.0 * vy / 9.81);
        vec3 p = position + vec3(dir.x * tt, vy * tt - 0.5 * 9.81 * tt * tt, dir.y * tt);
        // respingo: depois de tocar o piso, espalha rente ao chão
        float after = max(0.0, age - 2.0 * vy / 9.81);
        p.xz += vec2(cos(aSeed.y * 3.0), sin(aSeed.y * 3.0)) * after * (0.8 + aSeed.w);
        p.y += after * 0.6 - after * after * 4.0;
        p.y = max(p.y, position.y + 0.01);
        vA = (1.0 - smoothstep(0.0, 0.35, after)) * (0.35 + 0.4 * (1.0 - aSeed.z));
        vTop = clamp((p.y - position.y) / max(H, 0.1), 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.035 + 0.05 * aSeed.w + after * 0.08) * uScale / -mv.z;
      }`,
    fragmentShader: `uniform float uLight; uniform vec3 uSun; varying float vA; varying float vTop;
      void main(){
        vec2 d = gl_PointCoord - 0.5; float r = dot(d, d);
        if (r > 0.25) discard;
        float a = vA * (1.0 - r * 4.0);
        vec3 c = mix(vec3(0.62, 0.74, 0.82), vec3(0.95, 0.98, 1.0), vTop) * uSun * uLight;
        gl_FragColor = vec4(c, a);
      }`,
  });
  const spray = new THREE.Points(g, mat);
  spray.frustumCulled = false; spray.userData.noCollide = true;
  scene.add(spray);
  // bocais e manchas de piso molhado (refletem o céu)
  const wet = new THREE.MeshPhysicalMaterial({ color: 0x55636a, roughness: 0.05, transparent: true, opacity: 0.45, clearcoat: 1, depthWrite: false });
  const nozM = new THREE.MeshStandardMaterial({ color: 0x8a9196, metalness: 0.9, roughness: 0.3 });
  const disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), noz = new THREE.CylinderGeometry(0.07, 0.09, 0.03, 16);
  const wm = new THREE.InstancedMesh(disc, wet, jets.length), nm = new THREE.InstancedMesh(noz, nozM, jets.length);
  const M = new THREE.Matrix4();
  jets.forEach((j, k) => {
    const s = 1.1 + Math.random() * 0.5;
    M.makeScale(s, 1, s * (0.8 + Math.random() * 0.4)).setPosition(j[0], j[1] + 0.004, j[2]); wm.setMatrixAt(k, M);
    M.makeTranslation(j[0], j[1] + 0.012, j[2]); nm.setMatrixAt(k, M);
  });
  wm.userData.noCollide = true; nm.userData.noCollide = true; wm.receiveShadow = true;
  scene.add(wm, nm);
  return {
    jets, center: new THREE.Vector3(cx, y0, cz), dbg: { tris: tris.length, hl, hw, ax: [ax.x, ax.y] },
    update(t, night, renderer) {
      U.uT.value = t; U.uLight.value = 1 - night * 0.8;
      U.uScale.value = renderer.domElement.height * 0.9;
    },
  };
}
