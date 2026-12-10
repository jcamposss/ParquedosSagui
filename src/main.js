import * as THREE from 'three';
import { acceleratedRaycast } from 'three-mesh-bvh';
import { json, bin, image, HeightField } from './data.js';
import { buildTerrain } from './terrain.js';
import { Atmosphere } from './sky.js';
import { loadPark, buildCollider, WIND } from './park.js';
import { City } from './city.js';
import { buildVegetation } from './vegetation.js';
import { Player } from './player.js';
import { People } from './people.js';
import { Saguis } from './saguis.js';
import { HUD } from './hud.js';
import { Ambience } from './audio.js';
import { SPAWN, SECTORS } from './sectors.js';
import { buildSchool } from './school.js';
import { Balls } from './physics.js';
import { buildFountain } from './fountain.js';
import { buildDogFence } from './dogfence.js';
import { Post } from './post.js';
import { IS_TOUCH, setupTouch } from './touch.js';
import { bakeTopMap, Grass } from './grass.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

const params = new URLSearchParams(location.search);
const fill = document.getElementById('ld-fill'), ldText = document.getElementById('ld-text');
const setProgress = (f, txt) => { fill.style.width = Math.round(f * 100) + '%'; if (txt) ldText.textContent = txt; };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

// ---------------------------------------------------------------- renderizador
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const QUALITY = [
  { name: 'baixa', pr: IS_TOUCH ? Math.min(1.5, devicePixelRatio) : 0.75, shadow: 0, far: IS_TOUCH ? 700 : 600 },
  { name: 'média', pr: 1, shadow: 2048, far: 1100 },
  { name: 'alta', pr: Math.min(2, devicePixelRatio), shadow: 4096, far: 1800 },
];
let q = params.get('q') === 'low' ? 0 : params.get('q') === 'high' ? 2 : params.get('q') === 'mid' ? 1 : IS_TOUCH ? 0 : 1; // celular: leve por padrão
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1800);
function resize() {
  renderer.setPixelRatio(QUALITY[q].pr);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post?.setSize(innerWidth, innerHeight, QUALITY[q].pr);
}
let post = null;
addEventListener('resize', resize);
resize();

async function boot() {
  setProgress(0.02, 'Carregando dados da implantação…');
  const [meta, hbuf, world, canD, canP, lampD, lampP, masksImg, outsideImg, planImg] = await Promise.all([
    json('data/meta.json'), bin('data/height.bin'), json('data/world.json'),
    json('data/canopy_detroit.json'), json('data/canopy_pararangaba.json'),
    json('data/lamps_detroit.json'), json('data/lamps_pararangaba.json'),
    image('data/park_masks.png'), image('data/outside.jpg'), image('data/minimap.png'),
  ]);
  const hf = new HeightField(meta, hbuf);
  // máscaras do parque (R grama, G água, B piso, A parque)
  const mc = document.createElement('canvas'); mc.width = masksImg.width; mc.height = masksImg.height;
  const mctx = mc.getContext('2d', { willReadFrequently: true }); mctx.drawImage(masksImg, 0, 0);
  const md = mctx.getImageData(0, 0, mc.width, mc.height).data;
  const PT = meta.park_tex;
  const maskAt = (x, z, ch) => {
    const u = Math.floor(((x - PT.x0) / (PT.x1 - PT.x0)) * mc.width), v = Math.floor(((z - PT.z0) / (PT.z1 - PT.z0)) * mc.height);
    if (u < 0 || v < 0 || u >= mc.width || v >= mc.height) return 0;
    return md[(v * mc.width + u) * 4 + ch];
  };
  const inPark = (x, z) => maskAt(x, z, 3) > 127;
  const ground = (x, z) => hf.sample(x, z);

  const atm = new Atmosphere(renderer, scene);
  const texLoader = new THREE.TextureLoader();
  scene.add(buildTerrain(meta, hf, texLoader));

  setProgress(0.05, 'Carregando os modelos 3D do projeto (SketchUp)…');
  const park = await loadPark((f) => setProgress(0.05 + f * 0.75, `Carregando os modelos 3D do projeto… ${Math.round(f * 100)}%`));
  scene.add(park.group);

  setProgress(0.82, 'Construindo o entorno: avenida, bairros e passarela…'); await frame();
  const city = new City(scene, meta, world, hf);
  const canopies = [...canD.canopies, ...canP.canopies];
  const veg = buildVegetation(scene, world, canopies, [...lampD, ...lampP], hf, inPark);

  setProgress(0.88, 'Calculando colisões…'); await frame();
  const t0 = performance.now();
  scene.updateMatrixWorld(true);
  const school = buildSchool(hf); scene.add(school);
  const dogFence = buildDogFence(scene, park);
  scene.updateMatrixWorld(true);
  const collider = buildCollider([park.group, city.passarela, school, ...(dogFence.group ? [dogFence.group] : [])]);
  console.info('colisor', collider.userData.tris, 'tri', Math.round(performance.now() - t0), 'ms');

  setProgress(0.95, 'Chamando os visitantes e os saguis…'); await frame();
  const player = new Player(scene, camera, collider, ground, canvas);
  player.onCollide = (p, r) => city.pushOutOfHouses(p, r);
  const groundAt = (x, z, from) => player.groundAt(x, z, from);
  const people = new People(scene, world.paths, groundAt, q === 0 ? (IS_TOUCH ? 40 : 50) : q === 2 ? 130 : 100,
    { collider, ground, school: [-183.0, 458.5] });
  const spots = [
    ...canopies.filter((c) => c[3] > 3).map((c) => [c[0], c[1], c[3] + c[2] * 0.5, c[2]]),
    ...veg.treeSpots,
  ];
  const saguis = new Saguis(scene, spots, veg.trunks);
  const fountain = buildFountain(scene, park, collider);
  // bolas com física: campo de futebol, quadras e espaço multiuso
  const ballSpots = [['futebol', -44.3, -461.5], ['futebol', -40, -455], ['basquete', 43.2, -474.4], ['basquete', -82, -515.8], ['volei', -84, -520], ['futebol', -213, 241.2], ['volei', -210, 238]];
  const balls = new Balls(scene, collider, ground, ballSpots.map(([k, x, z]) => [k, x, z, groundAt(x, z, 3)]));
  // grama 3D sobre os gramados do projeto
  let grass = null;
  if (params.get('q') !== 'low' && !params.get('nograss')) {
    const top = bakeTopMap(renderer, park.group, meta.park_tex, 0.5);
    grass = new Grass(scene, top, q === 2 ? 50000 : IS_TOUCH ? 10000 : 28000, q === 2 ? 30 : 24);
  }
  if (!params.get('nopost') && !(IS_TOUCH && q === 0)) { post = new Post(renderer, scene, camera); resize(); }

  // anfiteatro alagável: espelho d'água que sobe com a chuva
  const amph = meta.amph;
  const amphBottom = player.groundAt(amph[0], amph[1], 20);
  const flood = new THREE.Mesh(new THREE.CircleGeometry(15.4, 64).rotateX(-Math.PI / 2), park.water[0]?.material ?? new THREE.MeshStandardMaterial({ color: 0x3c5546, transparent: true, opacity: 0.85 }));
  flood.position.set(amph[0], amphBottom - 0.05, amph[1]);
  flood.visible = false; flood.userData.noCollide = true;
  scene.add(flood);
  let floodLevel = 0;

  // iluminação noturna: conjunto de luzes pontuais nos postes mais próximos
  const lampLights = [];
  for (let i = 0; i < 10; i++) {
    const l = new THREE.PointLight(0xffd9a8, 0, 22, 1.6);
    scene.add(l); lampLights.push(l);
  }
  const allLamps = [...veg.lamps.map((l) => new THREE.Vector3(l.x, l.y, l.z)), ...city.roadLights];

  const hud = new HUD(meta, outsideImg, planImg);
  const audio = new Ambience();

  // ponto de partida (ou parâmetros de inspeção ?at=x,z,yaw&t=hora)
  const at = params.get('at');
  if (at) { const [x, z, yaw, from] = at.split(',').map(Number); player.teleport(x, z, yaw ?? 0, from || 60); player.yaw = yaw ?? 0; }
  else player.teleport(SPAWN.x, SPAWN.z, SPAWN.yaw);
  if (params.get('pitch')) player.pitch = Number(params.get('pitch'));
  if (params.get('cam')) player.camMode = Number(params.get('cam'));
  if (params.get('dist')) player.camDist = Number(params.get('dist'));
  if (params.get('adist')) player.aerialDist = Number(params.get('adist'));
  if (params.get('t')) atm.setTime(Number(params.get('t')));
  if (params.get('rain')) { atm.rainTarget = atm.rain = 1; floodLevel = 1; }
  if (params.get('bike')) player.toggleBike();

  const applyQuality = () => {
    const Q = QUALITY[q];
    renderer.shadowMap.enabled = Q.shadow > 0;
    atm.sun.castShadow = Q.shadow > 0;
    if (Q.shadow) { atm.sun.shadow.mapSize.set(Q.shadow, Q.shadow); atm.sun.shadow.map?.dispose(); atm.sun.shadow.map = null; }
    camera.far = Q.far; camera.updateProjectionMatrix();
    resize();
    scene.traverse((o) => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach((mm) => (mm.needsUpdate = true)); } });
  };
  applyQuality();

  // ---------------------------------------------------------------- entrada
  function lockPointer() { if (!IS_TOUCH) canvas.requestPointerLock?.()?.catch?.(() => {}); }
  if (IS_TOUCH) setupTouch(player);
  let started = false, uiOpen = null;
  const startBtn = document.getElementById('start');
  startBtn.disabled = false;
  setProgress(1, 'Pronto.');
  const begin = () => {
    if (!started) {
      started = true;
      document.getElementById('loading').classList.add('hidden');
      document.getElementById('hud').classList.remove('hidden');
      audio.start();
      if (IS_TOUCH) { // celular: tela cheia e paisagem quando o navegador permite
        document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
      }
    }
    lockPointer();
  };
  startBtn.onclick = begin;
  canvas.addEventListener('click', () => { if (started && !uiOpen) lockPointer(); });
  if (params.get('autostart')) begin();

  const closeUI = () => {
    hud.closeCard(); document.getElementById('map').classList.add('hidden'); document.getElementById('help').classList.add('hidden'); uiOpen = null;
  };
  document.getElementById('map-close').onclick = () => { closeUI(); lockPointer(); };
  hud.onTeleport = (x, z, face) => {
    let yaw = player.yaw;
    if (face) { // olha para o setor
      const s = SECTORS.find((s) => Math.hypot(s.p[0] - x + 3, s.p[1] - z + 3) < 1);
      if (s) yaw = Math.atan2(x - s.p[0], z - s.p[1]);
      x += 4; z += 4;
    }
    player.teleport(x, z, yaw); player.yaw = yaw; closeUI(); lockPointer();
  };
  addEventListener('keydown', (e) => {
    if (!started) return;
    switch (e.code) {
      case 'KeyE': if (uiOpen === 'card') closeUI(); else { closeUI(); if (hud.toggleCard()) uiOpen = 'card'; } break;
      case 'KeyM':
        if (uiOpen === 'map') { closeUI(); lockPointer(); }
        else { closeUI(); uiOpen = 'map'; document.getElementById('map').classList.remove('hidden'); document.exitPointerLock?.(); hud.drawMap(player.pos.x, player.pos.z, player.bodyYaw); }
        break;
      case 'KeyH': if (uiOpen === 'help') closeUI(); else { closeUI(); uiOpen = 'help'; document.getElementById('help').classList.remove('hidden'); } break;
      case 'Escape': closeUI(); break;
      case 'KeyT': atm.setTime(atm.time + (e.shiftKey ? -1 : 1)); break;
      case 'KeyR': atm.rainTarget = atm.rainTarget > 0 ? 0 : 1; break;
      case 'KeyV': player.cycleCam(); break;
      case 'KeyB': player.toggleBike(); break;
      case 'KeyF': balls.kick(player.pos, player.vel, e.shiftKey ? 1.4 : 1); break;
      case 'KeyG': q = (q + 1) % 3; applyQuality(); hud.setMode('Qualidade ' + QUALITY[q].name); modeTimer = 2.5; break;
    }
  });

  // descarte por tamanho aparente: objetos pequenos e distantes deixam de ser desenhados
  const cullList = [];
  const tmpS = new THREE.Sphere();
  for (const root of [park.group, city.group, veg.group, school]) root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh && o.count > 2000) return;
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
    tmpS.copy(o.isInstancedMesh ? o.boundingSphere : g.boundingSphere).applyMatrix4(o.matrixWorld);
    if (tmpS.radius > 60) return;
    cullList.push({ o, c: tmpS.center.clone(), r: tmpS.radius, f: !!o.userData.foliage });
  });
  let cullTimer = 0;
  const cullK = () => [0.006, 0.004, 0.0025][q];
  function sizeCull() {
    const cp = camera.position, k = cullK();
    for (const e of cullList) {
      const d = e.c.distanceTo(cp);
      e.o.visible = e.r > d * (e.f ? k * 1.6 : k);
    }
  }

  // ---------------------------------------------------------------- laço principal
  const timer = new THREE.Timer(); timer.connect?.(document);
  let elapsed = 0, modeTimer = 0, lampTimer = 0, fpsAcc = 0, fpsN = 0;
  const dirs = Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2), Math.sin((i / 8) * Math.PI * 2)]);
  const R = meta.road;
  window.__game = { dogFence, fountain, balls, school, grass, post, player, atm, scene, renderer, camera, city, people, saguis, park, collider };
  function tick() {
    timer.update(); const dt = Math.min(0.05, timer.getDelta());
    elapsed += dt;
    WIND.value = elapsed;
    player.update(dt, !!uiOpen && uiOpen !== 'card');
    const pp = player.ragdoll.active ? player.ragdoll.pelvis() : player.pos;
    atm.update(dt, pp, false, elapsed);
    city.update(dt, atm.night, pp);
    people.update(dt, camera.position, elapsed, player);
    { const hit = city.hitTest(player); if (hit) player.fall(hit); }
    grass?.update(camera.position, pp);
    balls.update(dt, player, people);
    fountain.update(elapsed, atm.night, renderer);
    saguis.update(dt, pp, groundAt, elapsed, collider);

    cullTimer -= dt; if (cullTimer <= 0) { cullTimer = 0.2; sizeCull(); }
    // alagamento do anfiteatro
    floodLevel += ((atm.rainTarget > 0 ? 1 : 0) - floodLevel) * dt * (atm.rainTarget > 0 ? 0.04 : 0.02);
    flood.visible = floodLevel > 0.01 && amphBottom < -0.6;
    flood.position.y = amphBottom + 0.05 + floodLevel * Math.min(1.6, -amphBottom - 0.4);

    // luzes dos postes
    lampTimer -= dt;
    if (lampTimer <= 0) {
      lampTimer = 0.5;
      const near = allLamps.map((p) => [p, p.distanceToSquared(pp)]).sort((a, b) => a[1] - b[1]).slice(0, lampLights.length);
      lampLights.forEach((l, i) => { if (near[i]) l.position.copy(near[i][0]).y -= 0.3; });
    }
    const nightK = THREE.MathUtils.smoothstep(atm.night, 0.3, 0.8);
    lampLights.forEach((l) => (l.intensity = nightK * 30));
    if (veg.group.userData.lampHeads) veg.group.userData.lampHeads.material.emissiveIntensity = nightK * 3;
    veg.group.userData.glow.material.opacity = nightK * 0.9;

    // HUD
    hud.update(dt, pp.x, pp.z);
    hud.drawMini(pp.x, pp.z, player.yaw, player.bodyYaw, null);
    hud.setClock(atm.time, atm.rain);
    if (modeTimer > 0) { modeTimer -= dt; } else hud.setMode(player.biking ? 'de bicicleta' : ['3ª pessoa', '1ª pessoa', 'câmera aérea'][player.camMode]);
    // som
    let dW = 99;
    for (const r of [4, 10, 20]) { for (const [a, b] of dirs) if (maskAt(pp.x + a * r, pp.z + b * r, 1) > 127) { dW = Math.min(dW, r); } if (dW < 99) break; }
    const dRoad = Math.abs((pp.x - R.c[0]) * R.n[0] + (pp.z - R.c[1]) * R.n[1]);
    audio.update(dt, {
      height: pp.y, rain: atm.rain, night: atm.night, dWater: dW, dRoad, speed: player.speed, onGround: player.onGround, biking: player.biking,
      saguiCalls: saguis.calls.map((p) => ({ dist: p.distanceTo(pp) })),
    });

    post?.update(atm.night, atm.rain);
    if (post) post.render(scene, camera); else renderer.render(scene, camera);
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 1) { window.__fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
    requestAnimationFrame(tick);
  }
  tick();
  window.__ready = true;
}

boot().catch((e) => {
  console.error(e);
  ldText.textContent = 'Erro ao carregar: ' + e.message;
});
