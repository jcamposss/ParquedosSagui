// Controles de toque (celular / tablet): joystick analógico à esquerda, arrastar a tela para olhar,
// pinça para zoom e botões de ação à direita. Os botões disparam os mesmos eventos de teclado do desktop.
export const IS_TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && matchMedia('(hover: none)').matches;

const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));

export function setupTouch(player) {
  document.body.classList.add('touch');
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div id="joy"><div id="joy-k"></div></div>
    <div id="tbtn-main">
      <button data-k="Space" class="big" aria-label="Pular">⤒<small>pular</small></button>
      <button data-k="KeyF" aria-label="Chutar bola">⚽<small>chutar</small></button>
      <button data-k="KeyB" aria-label="Bicicleta">🚲<small>bike</small></button>
      <button data-k="KeyQ" aria-label="Cair">🤸<small>cair</small></button>
      <button data-k="run" id="tb-run" aria-label="Correr">🏃<small>correr</small></button>
    </div>
    <div id="tbtn-top">
      <button data-k="KeyE" aria-label="Informações">ⓘ</button>
      <button data-k="KeyM" aria-label="Mapa">🗺</button>
      <button data-k="KeyV" aria-label="Câmera">🎥</button>
      <button data-k="KeyT" aria-label="Hora do dia">🕒</button>
      <button data-k="KeyR" aria-label="Chuva">🌧</button>
      <button data-k="KeyH" aria-label="Ajuda">?</button>
    </div>`;
  document.getElementById('hud').appendChild(root);

  // ---- joystick
  const joy = root.querySelector('#joy'), knob = root.querySelector('#joy-k');
  let jid = null, c0 = [0, 0];
  const R = () => joy.clientWidth * 0.42;
  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
  joy.addEventListener('pointerdown', (e) => {
    e.preventDefault(); if (jid !== null) return;
    jid = e.pointerId; joy.setPointerCapture(e.pointerId);
    const r = joy.getBoundingClientRect(); c0 = [r.left + r.width / 2, r.top + r.height / 2];
    move(e);
  });
  const move = (e) => {
    if (e.pointerId !== jid) return;
    let dx = e.clientX - c0[0], dy = e.clientY - c0[1];
    const l = Math.hypot(dx, dy), r = R();
    if (l > r) { dx *= r / l; dy *= r / l; }
    setKnob(dx, dy);
    let x = dx / r, y = dy / r; const m = Math.hypot(x, y);
    if (m < 0.12) { x = 0; y = 0; } else { const s = (m - 0.12) / 0.88 / m; x *= s; y *= s; }
    player.touchMove.x = x; player.touchMove.y = y;
  };
  const end = (e) => { if (e.pointerId !== jid) return; jid = null; setKnob(0, 0); player.touchMove.x = player.touchMove.y = 0; };
  joy.addEventListener('pointermove', move);
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);

  // ---- botões
  for (const b of root.querySelectorAll('button')) {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); b.classList.add('on');
      if (k === 'run') { player.touchRun = !player.touchRun; b.classList.toggle('lock', player.touchRun); return; }
      key(k, true);
    });
    const up = () => { b.classList.remove('on'); if (k !== 'run') key(k, false); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // o aviso "E sobre…" vira um botão
  const pr = document.getElementById('prompt'); pr.querySelector('b').textContent = 'ⓘ';
  pr.addEventListener('pointerdown', (e) => { e.preventDefault(); key('KeyE', true); key('KeyE', false); });
  // a ficha e a ajuda fecham com um toque nelas
  for (const id of ['card', 'help']) document.getElementById(id).addEventListener('click', () => { key('Escape', true); key('Escape', false); });
  // evita zoom por gesto/toque duplo no iOS
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
