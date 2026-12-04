// Éditeur de photo façon « scanner » : 4 coins à placer, redressement de la perspective,
// rotation et effet scan (papier plus blanc, encre plus nette).

const MAX_WORK = 2400;   // taille maximale de l'image pendant l'édition
const MAX_OUT = 2000;    // taille maximale du résultat

async function toCanvas(blob) {
  let src;
  try { src = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch {
    src = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = URL.createObjectURL(blob);
    });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const k = Math.min(1, MAX_WORK / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function rotate90(c) {
  const r = document.createElement('canvas');
  r.width = c.height; r.height = c.width;
  const g = r.getContext('2d');
  g.translate(r.width, 0); g.rotate(Math.PI / 2);
  g.drawImage(c, 0, 0);
  return r;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Transformation projective : carré unité -> quadrilatère (p0 haut-gauche, p1 haut-droite, p2 bas-droite, p3 bas-gauche)
function squareToQuad([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  return {
    a: p1.x - p0.x + g * p1.x, b: p3.x - p0.x + h * p3.x, c: p0.x,
    d: p1.y - p0.y + g * p1.y, e: p3.y - p0.y + h * p3.y, f: p0.y, g, h,
  };
}

function warp(src, q) {
  let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, MAX_OUT / Math.max(W, H));
  W = Math.max(1, Math.round(W * k)); H = Math.max(1, Math.round(H * k));
  const sw = src.width, sh = src.height;
  const sd = src.getContext('2d').getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const og = out.getContext('2d');
  const od = og.createImageData(W, H);
  const o = od.data;
  const m = squareToQuad(q);
  for (let y = 0; y < H; y++) {
    const t = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const s = (x + 0.5) / W;
      const z = m.g * s + m.h * t + 1;
      let sx = (m.a * s + m.b * t + m.c) / z - 0.5;
      let sy = (m.d * s + m.e * t + m.f) / z - 0.5;
      if (sx < 0) sx = 0; else if (sx > sw - 1.001) sx = sw - 1.001;
      if (sy < 0) sy = 0; else if (sy > sh - 1.001) sy = sh - 1.001;
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const oi = (y * W + x) * 4;
      o[oi] = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
      o[oi + 1] = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
      o[oi + 2] = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
      o[oi + 3] = 255;
    }
  }
  og.putImageData(od, 0, 0);
  return out;
}

function copyCanvas(c) {
  const r = document.createElement('canvas');
  r.width = c.width; r.height = c.height;
  r.getContext('2d').drawImage(c, 0, 0);
  return r;
}

// Effet scan : étire les niveaux (même réglage pour les 3 couleurs, pour ne pas fausser les teintes)
function scanEffect(c) {
  const r = copyCanvas(c);
  const g = r.getContext('2d');
  const img = g.getImageData(0, 0, r.width, r.height);
  const d = img.data;
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor(d.length / 4 / 200000)) * 4;
  let n = 0;
  for (let i = 0; i < d.length; i += step) { hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++; n++; }
  const pct = p => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * p) return v; } return 255; };
  const lo = pct(0.01), hi = pct(0.97);
  if (hi - lo < 40) return r;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    lut[v] = 255 * Math.pow(x, 1.08);
  }
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  g.putImageData(img, 0, 0);
  return r;
}

export function editPhoto(blob) {
  return new Promise(async resolve => {
    let src;
    try { src = await toCanvas(blob); } catch { resolve(blob); return; }
    let quad, step = 'crop', warped = null, scan = true, done = false;
    const fullQuad = () => [{ x: 0, y: 0 }, { x: src.width, y: 0 }, { x: src.width, y: src.height }, { x: 0, y: src.height }];
    // Cadre de départ légèrement rentré, pour que les poignées soient visibles
    const startQuad = () => {
      const mx = src.width * 0.06, my = src.height * 0.06;
      return [{ x: mx, y: my }, { x: src.width - mx, y: my }, { x: src.width - mx, y: src.height - my }, { x: mx, y: src.height - my }];
    };
    quad = startQuad();

    const el = document.createElement('div');
    el.className = 'editor';
    el.innerHTML = `
      <div class="ed-top">
        <button type="button" class="btn ghost" data-ed="cancel">Annuler</button>
        <b class="ed-title">Recadrer</b>
        <button type="button" class="btn primary small" data-ed="next">Suivant</button>
      </div>
      <div class="ed-stage">
        <canvas class="ed-canvas"></canvas>
        ${[0, 1, 2, 3].map(i => `<div class="ed-h" data-i="${i}"></div>`).join('')}
        <canvas class="ed-loupe" width="240" height="240" hidden></canvas>
      </div>
      <p class="ed-hint">Fais glisser les 4 coins sur les bords du goshuin.</p>
      <div class="ed-bar ed-bar-crop">
        <button type="button" data-ed="rotate">↻ Pivoter</button>
        <button type="button" data-ed="full">Photo entière</button>
      </div>
      <div class="ed-bar ed-bar-result" hidden>
        <button type="button" data-ed="back">‹ Recadrer</button>
        <button type="button" data-ed="scan" class="on">Effet scan</button>
      </div>`;
    document.body.appendChild(el);
    const stage = el.querySelector('.ed-stage');
    const cv = el.querySelector('.ed-canvas');
    const loupe = el.querySelector('.ed-loupe');
    const handles = [...el.querySelectorAll('.ed-h')];
    let view = { k: 1, ox: 0, oy: 0 };

    const finish = res => {
      if (done) return;
      done = true;
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('resize', draw);
      el.remove();
      resolve(res);
    };
    let result = null;
    const onPop = () => finish(result);
    history.pushState({ editor: 1 }, '');
    window.addEventListener('popstate', onPop);

    function draw() {
      const r = stage.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      cv.width = r.width * dpr; cv.height = r.height * dpr;
      cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, r.width, r.height);
      const img = step === 'crop' ? src : (scan ? warped.scan : warped.raw);
      const pad = step === 'crop' ? 28 : 12;
      const k = Math.min((r.width - pad * 2) / img.width, (r.height - pad * 2) / img.height);
      view = { k, ox: (r.width - img.width * k) / 2, oy: (r.height - img.height * k) / 2 };
      g.drawImage(img, view.ox, view.oy, img.width * k, img.height * k);
      handles.forEach(h => { h.hidden = step !== 'crop'; });
      if (step !== 'crop') return;
      const P = quad.map(p => ({ x: view.ox + p.x * k, y: view.oy + p.y * k }));
      g.beginPath();
      g.rect(0, 0, r.width, r.height);
      g.moveTo(P[0].x, P[0].y); P.slice(1).forEach(p => g.lineTo(p.x, p.y)); g.closePath();
      g.fillStyle = 'rgba(10,8,6,.55)';
      g.fill('evenodd');
      g.beginPath();
      g.moveTo(P[0].x, P[0].y); P.slice(1).forEach(p => g.lineTo(p.x, p.y)); g.closePath();
      g.lineWidth = 2; g.strokeStyle = '#f2c14e'; g.stroke();
      P.forEach((p, i) => { handles[i].style.left = p.x + 'px'; handles[i].style.top = p.y + 'px'; });
    }

    // Loupe (x2,5) pour placer les coins précisément
    function drawLoupe(p, clientX) {
      const g = loupe.getContext('2d');
      const size = 240;
      g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
      const sw = 120 / 2.5 / view.k;
      g.drawImage(src, p.x - sw / 2, p.y - sw / 2, sw, sw, 0, 0, size, size);
      g.strokeStyle = '#f2c14e'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(size / 2, size / 2 - 22); g.lineTo(size / 2, size / 2 + 22); g.moveTo(size / 2 - 22, size / 2); g.lineTo(size / 2 + 22, size / 2); g.stroke();
      const r = stage.getBoundingClientRect();
      const left = clientX - r.left < r.width / 2 ? r.width - 132 : 12;
      loupe.style.left = left + 'px';
      loupe.hidden = false;
    }

    handles.forEach(h => {
      h.addEventListener('pointerdown', e => {
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        const i = +h.dataset.i;
        const start = { x: e.clientX, y: e.clientY, p: { ...quad[i] } };
        const move = ev => {
          const nx = start.p.x + (ev.clientX - start.x) / view.k;
          const ny = start.p.y + (ev.clientY - start.y) / view.k;
          quad[i] = { x: Math.min(src.width, Math.max(0, nx)), y: Math.min(src.height, Math.max(0, ny)) };
          draw();
          drawLoupe(quad[i], ev.clientX);
        };
        const up = () => {
          h.removeEventListener('pointermove', move);
          h.removeEventListener('pointerup', up);
          h.removeEventListener('pointercancel', up);
          loupe.hidden = true;
        };
        h.addEventListener('pointermove', move);
        h.addEventListener('pointerup', up);
        h.addEventListener('pointercancel', up);
        drawLoupe(quad[i], e.clientX);
      });
    });

    const setStep = s => {
      step = s;
      el.querySelector('.ed-title').textContent = s === 'crop' ? 'Recadrer' : 'Aperçu';
      el.querySelector('[data-ed="next"]').textContent = s === 'crop' ? 'Suivant' : 'Utiliser';
      el.querySelector('.ed-bar-crop').hidden = s !== 'crop';
      el.querySelector('.ed-bar-result').hidden = s === 'crop';
      el.querySelector('.ed-hint').textContent = s === 'crop'
        ? 'Fais glisser les 4 coins sur les bords du goshuin.'
        : 'L\'effet scan éclaircit le papier et renforce l\'encre.';
      draw();
    };

    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-ed]');
      if (!b) return;
      const a = b.dataset.ed;
      if (a === 'cancel') history.back();
      else if (a === 'rotate') { src = rotate90(src); quad = startQuad(); draw(); }
      else if (a === 'full') { quad = fullQuad(); draw(); }
      else if (a === 'back') setStep('crop');
      else if (a === 'scan') { scan = !scan; b.classList.toggle('on', scan); draw(); }
      else if (a === 'next') {
        if (step === 'crop') {
          b.disabled = true; b.textContent = '…';
          await new Promise(r => setTimeout(r, 30));
          const raw = warp(src, quad);
          warped = { raw, scan: scanEffect(raw) };
          b.disabled = false;
          setStep('result');
        } else {
          const out = scan ? warped.scan : warped.raw;
          out.toBlob(res => { result = res || blob; history.back(); }, 'image/jpeg', 0.9);
        }
      }
    });
    window.addEventListener('resize', draw);
    requestAnimationFrame(draw);
  });
}
