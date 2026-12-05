// Carnet de goshuins en 3D (accordéon), en CSS 3D.
// pages : [{ photoId, cls }] — la 1re est la couverture, la dernière le dos.
// Les pages sont reliées bord à bord et pliées en zigzag ; la page regardée est à plat.

const DEG = Math.PI / 180;
const FOLD = 58;          // pliure des pages voisines (degrés) quand le carnet est ouvert
const CLOSED = 88;        // pliure quand le carnet est fermé (pages presque de profil)

export function mountAccordion(stage, pages, { photoURL, onTap, onChange, start = null }) {
  const RANGE = 2.2;   // pages dessinées de part et d'autre de la page regardée
  stage.innerHTML = `<div class="acc-floor"></div><div class="acc"><div class="acc-strip">${pages.map((p, i) => `
    <div class="acc-panel ${p.cls || ''}" data-i="${i}">
      <div class="acc-face acc-front"${p.photoId ? ` data-src="${p.photoId}"` : ''}></div>
      <div class="acc-face acc-back"></div>
      <div class="acc-shade"></div>
    </div>`).join('')}</div></div>`;
  const strip = stage.querySelector('.acc-strip');
  const panels = [...stage.querySelectorAll('.acc-panel')];
  const n = panels.length;
  panels.forEach(pn => {
    const face = pn.querySelector('[data-src]');
    if (face) photoURL(face.dataset.src).then(u => { if (u) face.style.backgroundImage = `url("${u}")`; });
  });

  let W = 0, H = 0;
  let f = start != null ? start : Math.min(0.5, n - 1);   // page regardée (0.5 = couverture et 1re page côte à côte)
  let open = 1;         // 0 = fermé, 1 = ouvert
  let target = null, anim = 0, openTarget = 1;

  const size = () => {
    const r = stage.getBoundingClientRect();
    H = Math.min(r.height * 0.72, (r.width * 0.5) * 16 / 11);
    W = H * 11 / 16;
    panels.forEach(p => { p.style.width = W + 'px'; p.style.height = H + 'px'; p.style.marginTop = (-H / 2) + 'px'; });
  };

  const angleFor = i => {
    const d = Math.abs(i - f);
    if (d < 1e-3) return 0;
    const opened = FOLD * Math.min(1, d);
    const a = CLOSED + (opened - CLOSED) * open;
    return (i % 2 ? -1 : 1) * a * Math.min(1, d * 3);
  };

  function layout() {
    let x = 0, z = 0;
    const pos = [];
    for (let i = 0; i < n; i++) {
      const phi = angleFor(i);
      pos.push({ x, z, phi });
      x += W * Math.cos(phi * DEG);
      z -= W * Math.sin(phi * DEG);
    }
    // Centre de la page regardée (interpolé entre deux pages pendant le défilement)
    const k = Math.min(n - 1, Math.max(0, Math.floor(f))), fr = Math.min(1, Math.max(0, f - k));
    const center = i => { const p = pos[i]; return { x: p.x + W / 2 * Math.cos(p.phi * DEG), z: p.z - W / 2 * Math.sin(p.phi * DEG) }; };
    const c0 = center(k), c1 = center(Math.min(n - 1, k + 1));
    const cx = c0.x + (c1.x - c0.x) * fr, cz = c0.z + (c1.z - c0.z) * fr;
    pos.forEach((p, i) => {
      const el = panels[i];
      el.style.transform = `translate3d(${p.x - cx}px, 0, ${p.z - cz}px) rotateY(${p.phi}deg)`;
      const s = Math.sin(Math.abs(p.phi) * DEG);
      el.querySelector('.acc-shade').style.opacity = (0.5 * s).toFixed(3);
      el.classList.toggle('left', p.phi < 0);
      el.style.visibility = Math.abs(i - f) > RANGE ? 'hidden' : 'visible';
    });
    onChange?.(Math.round(f), open);
  }

  const clampF = v => Math.min(n - 1, Math.max(0, v));
  function tick() {
    anim = 0;
    let moving = false;
    if (target != null) {
      f += (target - f) * 0.18;
      if (Math.abs(target - f) < 0.002) { f = target; target = null; } else moving = true;
    }
    if (Math.abs(openTarget - open) > 0.002) { open += (openTarget - open) * 0.14; moving = true; }
    else open = openTarget;
    layout();
    if (moving) anim = requestAnimationFrame(tick);
  }
  const kick = () => { if (!anim) anim = requestAnimationFrame(tick); };
  const goTo = i => { target = clampF(Math.round(i)); if (openTarget < 1) openTarget = 1; kick(); };

  // Glisser (doigt / souris)
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    stage.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, f0: f, t: performance.now(), v: 0, lastX: e.clientX, lastT: performance.now(), moved: false,
      panel: e.target.closest('.acc-panel') };
    target = null;
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 6) drag.moved = true;
    if (!drag.moved) return;
    if (openTarget < 1) { openTarget = 1; kick(); }
    const now = performance.now();
    drag.v = (e.clientX - drag.lastX) / Math.max(1, now - drag.lastT);
    drag.lastX = e.clientX; drag.lastT = now;
    f = clampF(drag.f0 - dx / (W * 0.9));
    layout();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) {
      const i = d.panel ? +d.panel.dataset.i : null;
      if (open < 0.5) { openTarget = 1; kick(); return; }
      if (i != null && i !== Math.round(f)) goTo(i);
      else if (i != null) onTap?.(i);
      return;
    }
    goTo(f - d.v * 220 / W);
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  // Molette / pavé tactile
  let wheelT = 0;
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    if (openTarget < 1) { openTarget = 1; kick(); }
    target = null;
    f = clampF(f + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / 400);
    layout();
    clearTimeout(wheelT);
    wheelT = setTimeout(() => goTo(f), 140);
  }, { passive: false });
  const key = e => {
    if (e.key === 'ArrowRight') goTo(Math.round(f) + 1);
    else if (e.key === 'ArrowLeft') goTo(Math.round(f) - 1);
  };
  window.addEventListener('keydown', key);
  const onResize = () => { size(); layout(); };
  window.addEventListener('resize', onResize);

  size();
  layout();
  return {
    open() { openTarget = 1; kick(); },
    close() { openTarget = 0; target = 0; kick(); },
    goTo,
    destroy() { cancelAnimationFrame(anim); window.removeEventListener('keydown', key); window.removeEventListener('resize', onResize); },
  };
}
