import { SECTORS, PARK_INFO } from './sectors.js';

// HUD: minimapa (gira com a câmera), mapa completo com teletransporte, faixa de setor, ficha de informações e relógio.
export class HUD {
  constructor(meta, outsideImg, planImg) {
    this.meta = meta;
    const W = meta.world, PT = meta.park_tex;
    // mapa composto: entorno (0,5 m/px) + planta do parque, em 1 px = 1 m
    const mw = Math.round(W.x1 - W.x0), mh = Math.round(W.z1 - W.z0);
    const c = document.createElement('canvas'); c.width = mw; c.height = mh;
    const g = c.getContext('2d');
    g.drawImage(outsideImg, 0, 0, mw, mh);
    g.drawImage(planImg, PT.x0 - W.x0, PT.z0 - W.z0, PT.x1 - PT.x0, PT.z1 - PT.z0);
    this.mapImg = c;
    this.mini = document.getElementById('mini'); this.mg = this.mini.getContext('2d');
    this.zoneEl = document.getElementById('zone'); this.zoneN = document.getElementById('zone-n'); this.zoneT = document.getElementById('zone-t');
    this.prompt = document.getElementById('prompt'); this.promptT = document.getElementById('prompt-t');
    this.clock = document.getElementById('clock'); this.modeEl = document.getElementById('mode');
    this.card = document.getElementById('card');
    this.map = document.getElementById('map'); this.mapC = document.getElementById('map-c');
    this.help = document.getElementById('help');
    this.current = null; this.zoneTimer = 0;
    this.onTeleport = null;
    this.buildMapList();
    this.mapC.addEventListener('click', (e) => {
      const r = this.mapC.getBoundingClientRect();
      const { s, ox, oy } = this.mapXf;
      const x = (e.clientX - r.left - ox) / s + W.x0, z = (e.clientY - r.top - oy) / s + W.z0;
      if (this.onTeleport) this.onTeleport(x, z);
    });
    addEventListener('resize', () => { if (!this.map.classList.contains('hidden')) this.drawMap(); });
  }

  buildMapList() {
    const list = document.getElementById('map-list');
    for (const s of SECTORS) {
      const b = document.createElement('button');
      b.innerHTML = `<b>${s.n}</b>${s.t}`;
      b.onclick = () => this.onTeleport && this.onTeleport(s.p[0] + 3, s.p[1] + 3, true);
      list.appendChild(b);
    }
  }

  w2m(x, z) { const W = this.meta.world; return [x - W.x0, z - W.z0]; }

  drawMini(px, pz, yaw, bodyYaw, extras) {
    const g = this.mg, S = this.mini.width, scale = 1.25; // px por metro
    g.save();
    g.fillStyle = '#26381f'; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(yaw);
    g.scale(scale, scale);
    const [mx, mz] = this.w2m(px, pz);
    g.drawImage(this.mapImg, -mx, -mz);
    // setores
    g.fillStyle = '#d9772f'; g.font = 'bold 9px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const s of SECTORS) {
      for (const p of [s.p, ...(s.alt || [])]) {
        const dx = p[0] - px, dz = p[1] - pz;
        if (dx * dx + dz * dz > 120 * 120) continue;
        g.save(); g.translate(dx, dz); g.rotate(-yaw);
        g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fillStyle = '#d9772f'; g.fill();
        g.fillStyle = '#fff'; g.fillText(String(s.n), 0, 0.5); g.restore();
      }
    }
    if (extras) for (const e of extras) { g.fillStyle = e.c; g.beginPath(); g.arc(e.x - px, e.z - pz, e.r, 0, Math.PI * 2); g.fill(); }
    g.restore();
    // seta do jogador
    g.save(); g.translate(S / 2, S / 2); g.rotate(yaw - bodyYaw);
    g.fillStyle = '#f6d36b'; g.strokeStyle = '#1d2a18'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
    const nEl = document.getElementById('mini-n');
    const a = yaw; const R = S / 2 - 12;
    nEl.style.left = (S / 2 + Math.sin(a) * R) + 'px'; nEl.style.top = (S / 2 - Math.cos(a) * R - 7) + 'px';
  }

  drawMap(px, pz, bodyYaw) {
    if (px !== undefined) this.last = [px, pz, bodyYaw];
    [px, pz, bodyYaw] = this.last || [0, 0, 0];
    const c = this.mapC, r = c.getBoundingClientRect();
    c.width = r.width * devicePixelRatio; c.height = r.height * devicePixelRatio;
    const g = c.getContext('2d'); g.scale(devicePixelRatio, devicePixelRatio);
    const W = this.meta.world;
    // enquadra a área do parque
    const PT = this.meta.park_tex;
    const fw = PT.x1 - PT.x0 + 60, fh = PT.z1 - PT.z0 + 60;
    const s = Math.min(r.width / fw, r.height / fh);
    const ox = r.width / 2 - ((PT.x0 + PT.x1) / 2 - W.x0) * s, oy = r.height / 2 - ((PT.z0 + PT.z1) / 2 - W.z0) * s;
    this.mapXf = { s, ox, oy };
    g.fillStyle = '#0d1410'; g.fillRect(0, 0, r.width, r.height);
    g.drawImage(this.mapImg, ox, oy, this.mapImg.width * s, this.mapImg.height * s);
    g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const sc of SECTORS) for (const p of [sc.p, ...(sc.alt || [])]) {
      const x = ox + (p[0] - W.x0) * s, y = oy + (p[1] - W.z0) * s;
      g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = '#d9772f'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#fff'; g.fillText(String(sc.n), x, y + 0.5);
    }
    const x = ox + (px - W.x0) * s, y = oy + (pz - W.z0) * s;
    g.save(); g.translate(x, y); g.rotate(-bodyYaw);
    g.fillStyle = '#f6d36b'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -12); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }

  sectorAt(x, z) {
    let best = null, bd = 1e9;
    for (const s of SECTORS) for (const p of [s.p, ...(s.alt || [])]) {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < s.r && d < bd) { bd = d; best = s; }
    }
    return best;
  }

  update(dt, x, z) {
    const s = this.sectorAt(x, z);
    if (s !== this.current) {
      this.current = s;
      if (s) { this.zoneN.textContent = `Setor ${s.n} · ${s.area}`; this.zoneT.textContent = s.t; this.zoneEl.classList.add('show'); this.zoneTimer = 4; }
    }
    if (this.zoneTimer > 0) { this.zoneTimer -= dt; if (this.zoneTimer <= 0) this.zoneEl.classList.remove('show'); }
    if (s) { this.prompt.classList.remove('hidden'); this.promptT.textContent = 'sobre: ' + s.t; }
    else { this.prompt.classList.remove('hidden'); this.promptT.textContent = 'sobre o Parque dos Saguis'; }
  }

  toggleCard() {
    if (!this.card.classList.contains('hidden')) { this.card.classList.add('hidden'); return false; }
    const s = this.current;
    document.getElementById('card-num').textContent = s ? `Setor ${s.n}` : 'Parque';
    document.getElementById('card-num').style.display = '';
    document.getElementById('card-title').textContent = s ? s.t : PARK_INFO.t;
    document.getElementById('card-body').innerHTML = (s ? s.d : PARK_INFO.d).map((p) => `<p>${p}</p>`).join('') + (s ? `<span class="tag">${s.area}</span>` : '');
    this.card.classList.remove('hidden');
    return true;
  }
  closeCard() { this.card.classList.add('hidden'); }

  setClock(t, rain) {
    const h = Math.floor(t), m = Math.floor((t - h) * 60);
    this.clock.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${rain > 0.5 ? ' · chuva' : ''}`;
  }
  setMode(txt) { this.modeEl.textContent = txt; }
}
