// Vue 3D « Le Président » — bar entre potes (Three.js)
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R', 'A', '2', '★'];
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const ROLE_ICON = { 'Roi': '🫅', 'Prince': '🤴', 'Cardinal': '🧑‍⚖️', 'Évêque': '🧙‍♂️', 'Prêtre': '😇', 'Moine': '🧘', 'Gueux': '🧎', 'Lépreux': '🧟', 'Neutre': '😐' };
const ITEM_EMOJI = { tomato: '🍅', coins: '🪙', baguette: '🥖', fish: '🐟', egg: '🥚', sock: '🧦', banana: '🍌', finger: '🖕' };
export const PALETTE = {
  skin: ['#ffe0c4', '#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#5a3720'],
  hair: ['#141414', '#3b2416', '#6b4423', '#a0522d', '#e2c27a', '#eeeeee', '#7a7a7a', '#3a6fd8'],
  shirt: ['#f4f1ea', '#1f1f24', '#2f5fa8', '#2f8f5b', '#c0392b', '#6d4c9e', '#e0a526', '#1e7f86', '#e86fa6', '#e8792b'],
  style: ['Court', 'Hérissé', 'Long', 'Chauve', 'Afro', 'Chignon'],
};
const EYES = [0x5b3a1e, 0x2e6db4, 0x3f7d3a, 0x6b4a2b];
const HAT_Y = [0.35, 0.38, 0.35, 0.34, 0.47, 0.36];

const TABLE_R = 1.15, TABLE_Y = 0.78, SEAT_R = 1.62, EYE_Y = 1.42, CAM_Z = SEAT_R + 0.27, DEF_PITCH = -0.3, TILT = 0.4;
const CARD_W = 0.16, CARD_H = 0.232;

let renderer = null, scene, camera, canvas, mounted = false, raf = 0, clock;
const players = new Map();
let pileG, pileMap = new Map(), pileRound = -1, pileN = 0, pileKey = '';
let heap, heapShown = 0, heapWant = 0, collecting = 0;
const HEAP_X = 0.58, HEAP_Z = -0.42;
let meId = null, lastS = null, meProps = null, meRing = null, meKey = '', fpArm = null, myLook = null;
let yaw = 0, pitch = DEF_PITCH, drag = null, aimOn = false, aimId = null, lastTap = 0, sentY = 0, sentP = DEF_PITCH, sentT = 0;
const anims = [];
let lamp, neonMat, neonLight, fanBlades, hands, barman, deck = null;
const texCache = new Map(), matCache = new Map();
let H = {};
let dealing = null;
const Q = { frames: 0, acc: 0, level: 0 };
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();

export function setHandlers(h) { H = h || {}; }

// ---------- utilitaires ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function hash(str) { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k) => 1 - Math.pow(1 - k, 3);
function anim(dur, step, end, delay = 0) { const a = { t0: performance.now() + delay, dur, step, end }; anims.push(a); return a; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function cached(key, make) { let t = texCache.get(key); if (!t) { t = make(); texCache.set(key, t); } return t; }
// matériaux partagés (jamais détruits)
function M(color, o = {}) {
  const k = color + '|' + JSON.stringify(o);
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o }); m.userData.shared = true; matCache.set(k, m); }
  return m;
}
function MT(key, o) { return cached('m:' + key, () => { const m = new THREE.MeshStandardMaterial({ roughness: 0.8, ...o }); m.userData.shared = true; return m; }); }
function MB(color, o = {}) { return cached('b:' + color + JSON.stringify(o), () => { const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, ...o }); m.userData.shared = true; return m; }); }
function add(parent, geo, mat, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); parent.add(o); return o; }
function tint(hex, toward, k) { return new THREE.Color(hex).lerp(new THREE.Color(toward), k).getHex(); }
const hexOf = (s) => new THREE.Color(s).getHex();

// Fusion des maillages statiques (beaucoup moins d'appels de dessin = plus fluide)
function mergeGeos(list) {
  let n = 0;
  const parts = list.map(({ g, m }) => { const gg = g.index ? g.toNonIndexed() : g.clone(); gg.applyMatrix4(m); n += gg.attributes.position.count; return gg; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const gg of parts) {
    const c = gg.attributes.position.count;
    pos.set(gg.attributes.position.array, o * 3);
    if (gg.attributes.normal) nor.set(gg.attributes.normal.array, o * 3);
    if (gg.attributes.uv) uv.set(gg.attributes.uv.array, o * 2);
    o += c; gg.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
function bake(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map(), rm = [];
  (function walk(o) {
    for (const c of o.children.slice()) {
      if (c.userData.dyn) { bake(c); continue; }
      if (c.isMesh && !c.userData.keep && !Array.isArray(c.material) && !c.geometry.userData.shared) {
        const k = c.material.uuid + (c.castShadow ? 's' : '') + (c.receiveShadow ? 'r' : '');
        if (!buckets.has(k)) buckets.set(k, { mat: c.material, cast: c.castShadow, recv: c.receiveShadow, list: [] });
        buckets.get(k).list.push({ g: c.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld) });
        rm.push(c);
      } else if (!c.isMesh && !c.isSprite && !c.isLight) walk(c);
    }
  })(root);
  for (const c of rm) { c.parent.remove(c); c.geometry.dispose(); }
  for (const b of buckets.values()) {
    const m = new THREE.Mesh(mergeGeos(b.list), b.mat); m.castShadow = b.cast; m.receiveShadow = b.recv; root.add(m);
  }
}
function disposeTree(o) {
  o.traverse((x) => {
    if (x.geometry && !x.isSprite && !x.geometry.userData.shared) x.geometry.dispose();
    const ms = Array.isArray(x.material) ? x.material : [x.material];
    for (const m of ms) { if (!m || m.userData.shared) continue; if (m.map && m.userData.ownMap) m.map.dispose(); m.dispose(); }
  });
}
function removeObj(o) { if (o && o.parent) o.parent.remove(o); if (o) disposeTree(o); }

// ---------- textures ----------
function woodTex(base, rep, seed = 7) {
  return cached('wood' + base + rep, () => canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(0,0,0,${0.04 + r() * 0.12})`; g.lineWidth = 1 + r() * 3; g.beginPath(); const y = r() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + r() * 10 - 5, w * 0.6, y + r() * 10 - 5, w, y + r() * 6 - 3); g.stroke(); }
    for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, (i * h) / 4, w, 2); }
    for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(255,220,170,.05)'; g.fillRect(0, r() * h, w, 1 + r() * 3); }
  }, rep));
}
function feltTex() {
  return cached('felt', () => canvasTex(1024, 1024, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w / 2);
    grd.addColorStop(0, '#34865a'); grd.addColorStop(1, '#174a30');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = 'rgba(226,184,74,.5)'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, h / 2, w * 0.4, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2; g.beginPath(); g.arc(w / 2, h / 2, w * 0.385, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(226,184,74,.22)'; g.font = 'bold 64px Georgia'; g.textAlign = 'center';
    g.fillText('♠ ♥ PRÉSIDENT ♣ ♦', 0, h * 0.33); g.restore();
  }));
}
function brickTex() {
  return cached('brick', () => canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#4a2c1c'; g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < w; x += 64) {
      const c = 105 + r() * 45; g.fillStyle = `rgb(${c},${c * 0.52},${c * 0.36})`; g.fillRect(x + 2, y + 2, 60, 28);
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 2, y + 2, 60, 4);
    }
  }, [5, 2]));
}
function rugTex() {
  return cached('rug', () => canvasTex(512, 512, (g, w, h) => {
    const cols = ['#7a1f2b', '#c47a2c', '#5a1520', '#e2b84a', '#7a1f2b', '#3a1a12'];
    for (let i = 0; i < 12; i++) { g.fillStyle = cols[i % cols.length]; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - i * 20, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(255,230,180,.35)'; g.lineWidth = 3;
    for (let a = 0; a < 24; a++) { g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a / 24 * 6.283) * w / 2, h / 2 + Math.sin(a / 24 * 6.283) * h / 2); g.stroke(); }
  }));
}
function signTex(key, w, h, draw) { return cached('sign' + key, () => canvasTex(w, h, draw)); }
function cardTex(c) {
  return cached('c' + c.id, () => canvasTex(256, 372, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fdfaf2'; rr(g, 3, 3, w - 6, h - 6, 22); g.fill();
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.28)'; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    if (c.r === 13) {
      g.strokeStyle = '#6b21a8'; g.lineWidth = 8; rr(g, 16, 16, w - 32, h - 32, 14); g.stroke();
      g.fillStyle = '#e2b84a'; g.font = 'bold 210px serif'; g.fillText('★', w / 2, h / 2 + 70);
      g.fillStyle = '#6b21a8'; g.font = '900 50px system-ui, sans-serif'; g.fillText('JOKER', w / 2, 74); g.fillText('JOKER', w / 2, h - 34);
      return;
    }
    const red = c.s === 'H' || c.s === 'D';
    g.fillStyle = red ? '#c8102e' : '#141414';
    const lab = LABELS[c.r];
    g.font = `900 ${lab.length > 1 ? 54 : 64}px system-ui, sans-serif`; g.fillText(lab, 40, 68);
    g.font = '50px serif'; g.fillText(SUIT[c.s], 40, 116);
    g.save(); g.translate(w - 40, h - 68); g.rotate(Math.PI); g.font = `900 ${lab.length > 1 ? 54 : 64}px system-ui, sans-serif`; g.fillText(lab, 0, 0); g.font = '50px serif'; g.fillText(SUIT[c.s], 0, 48); g.restore();
    g.font = `900 ${lab.length > 1 ? 140 : 170}px system-ui, sans-serif`; g.fillText(lab, w / 2 + 6, h / 2 + 40);
    g.font = '96px serif'; g.fillText(SUIT[c.s], w / 2 + 6, h / 2 + 140);
  }));
}
function backTex() {
  return cached('back', () => canvasTex(256, 372, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fdfaf2'; rr(g, 3, 3, w - 6, h - 6, 22); g.fill();
    g.fillStyle = '#8a2433'; rr(g, 18, 18, w - 36, h - 36, 14); g.fill();
    g.save(); rr(g, 18, 18, w - 36, h - 36, 14); g.clip();
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 4;
    for (let i = -h; i < w + h; i += 22) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke(); }
    g.restore();
    g.fillStyle = '#e2b84a'; g.font = 'bold 80px serif'; g.textAlign = 'center'; g.fillText('♛', w / 2, h / 2 + 28);
  }));
}
const CARD_GEO = new THREE.PlaneGeometry(CARD_W, CARD_H); CARD_GEO.userData.shared = true;
function cardMat(c, dim) {
  return cached('cm' + c.id + (dim ? 'd' : ''), () => { const m = new THREE.MeshStandardMaterial({ map: cardTex(c), roughness: 0.5, alphaTest: 0.5, side: THREE.DoubleSide, color: dim ? 0xb4b4b4 : 0xffffff }); m.userData.shared = true; return m; });
}
function backMat() { return cached('bm', () => { const m = new THREE.MeshStandardMaterial({ map: backTex(), roughness: 0.55, alphaTest: 0.5, side: THREE.DoubleSide }); m.userData.shared = true; return m; }); }

// ---------- étiquettes ----------
function spriteOf(tex, own = true) {
  const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  m.userData.ownMap = own;
  return new THREE.Sprite(m);
}
function labelSprite(l1, l2, o = {}) {
  const t = canvasTex(512, 156, (g, w, h) => {
    g.fillStyle = o.turn ? 'rgba(226,184,74,.95)' : 'rgba(12,18,14,.8)'; rr(g, 6, 6, w - 12, h - 12, 28); g.fill();
    if (o.turn || o.aim) { g.strokeStyle = o.aim ? '#ff5f7a' : '#fff3c4'; g.lineWidth = 7; g.stroke(); }
    g.textAlign = 'center';
    g.fillStyle = o.turn ? '#2a1d00' : '#ffffff'; g.font = 'bold 54px system-ui, sans-serif'; g.fillText((o.aim ? '🎯 ' : '') + l1, w / 2, 66);
    g.fillStyle = o.turn ? '#3d2b00' : '#f5d77e'; g.font = '36px system-ui, sans-serif'; g.fillText(l2 || '', w / 2, 120);
  });
  const s = spriteOf(t); s.scale.set(0.9, 0.274, 1); s.renderOrder = 10; return s;
}
function bubbleSprite(text) {
  const words = String(text).split(' '); const lines = []; let cur = '';
  const c0 = document.createElement('canvas').getContext('2d'); c0.font = '34px system-ui, sans-serif';
  for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (c0.measureText(t).width > 440 && cur) { lines.push(cur); cur = wd; } else cur = t; }
  if (cur) lines.push(cur);
  const L = lines.slice(0, 3); if (lines.length > 3) L[2] += '…';
  const h = 60 + L.length * 42;
  const t = canvasTex(512, h + 24, (g, w) => {
    g.fillStyle = '#fffdf6'; rr(g, 6, 6, w - 12, h - 6, 24); g.fill();
    g.beginPath(); g.moveTo(w / 2 - 16, h); g.lineTo(w / 2, h + 20); g.lineTo(w / 2 + 16, h); g.fill();
    g.fillStyle = '#1b1b1b'; g.font = '34px system-ui, sans-serif'; g.textAlign = 'center';
    L.forEach((l, i) => g.fillText(l, w / 2, 52 + i * 42));
  });
  const s = spriteOf(t); s.scale.set(0.7, 0.7 * (h + 24) / 512, 1); s.renderOrder = 11; return s;
}
function emojiSprite(e, size = 0.18) {
  const t = cached('e' + e, () => canvasTex(128, 128, (g) => { g.font = '100px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 72); }));
  const s = spriteOf(t, false); s.scale.set(size, size, 1); s.renderOrder = 12; return s;
}

// ---------- le bar ----------
function poster(bar, key, w, h, x, y, z, ry, draw, frameC = 0x2a1a10) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; bar.add(g);
  add(g, new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.03), M(frameC, { roughness: 0.6 }));
  add(g, new THREE.PlaneGeometry(w, h), MT('p' + key, { map: signTex(key, Math.round(w * 400), Math.round(h * 400), draw), roughness: 0.9 }), 0, 0, 0.017);
  return g;
}
function bulbRow(bar, pts, n, sag) {
  const bm = MB(0xffd28a);
  for (let s = 0; s < pts.length - 1; s++) {
    const [x1, z1] = pts[s], [x2, z2] = pts[s + 1];
    for (let i = 0; i <= n; i++) {
      const k = i / n; const y = 3.15 - Math.sin(k * Math.PI * 3) ** 2 * sag;
      add(bar, new THREE.SphereGeometry(0.035, 8, 6), bm, x1 + (x2 - x1) * k, y, z1 + (z2 - z1) * k);
    }
  }
}
function buildBar() {
  scene.background = new THREE.Color(0x1a110b);
  scene.fog = new THREE.Fog(0x1a110b, 9, 19);
  scene.add(new THREE.HemisphereLight(0xffe0b8, 0x3a2414, 0.8));
  const fill = new THREE.DirectionalLight(0xffe2c0, 0.55); fill.position.set(0, 3.5, 4); scene.add(fill);
  const bar = new THREE.Group(); scene.add(bar);
  const W = 5;

  // sol, tapis, murs, plafond, poutres
  const floor = add(bar, new THREE.PlaneGeometry(10, 10), MT('floor', { map: woodTex('#6a4428', [7, 7]), roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  const rug = add(bar, new THREE.CircleGeometry(2.4, 48), MT('rug', { map: rugTex(), roughness: 1 }), 0, 0.006, 0);
  rug.rotation.x = -Math.PI / 2; rug.receiveShadow = true;
  const wallM = MT('wall', { map: brickTex(), roughness: 1 }), panelM = MT('panel', { map: woodTex('#3b2416', [4, 1], 9) });
  [[0, -W, 0], [0, W, Math.PI], [-W, 0, Math.PI / 2], [W, 0, -Math.PI / 2]].forEach(([x, z, ry]) => {
    const w = add(bar, new THREE.PlaneGeometry(10, 3.4), wallM, x, 1.7, z); w.rotation.y = ry;
    const p = add(bar, new THREE.PlaneGeometry(10, 1.0), panelM, x * 0.997, 0.5, z * 0.997); p.rotation.y = ry;
    const rail = add(bar, new THREE.BoxGeometry(10, 0.05, 0.05), M(0x2a180e), x * 0.995, 1.0, z * 0.995); rail.rotation.y = ry;
  });
  const ceil = add(bar, new THREE.PlaneGeometry(10, 10), M(0x24170f), 0, 3.4, 0); ceil.rotation.x = Math.PI / 2;
  for (let i = -4; i <= 4; i += 2) add(bar, new THREE.BoxGeometry(10, 0.16, 0.2), M(0x3a2416), 0, 3.32, i);

  // --- devant : le comptoir ---
  const woodC = MT('counter', { map: woodTex('#6b4226', [2, 1], 5) });
  const counter = add(bar, new THREE.BoxGeometry(5, 1.05, 0.7), woodC, 0, 0.525, -4.2); counter.receiveShadow = true;
  add(bar, new THREE.BoxGeometry(5.2, 0.06, 0.8), M(0x2a1a10, { roughness: 0.35 }), 0, 1.08, -4.2);
  const brass = M(0xc9a24a, { metalness: 0.85, roughness: 0.3 });
  const foot = add(bar, new THREE.CylinderGeometry(0.025, 0.025, 5, 10), brass, 0, 0.18, -3.8); foot.rotation.z = Math.PI / 2;
  for (let i = 0; i < 3; i++) { // pompes à bière
    const x = -0.5 + i * 0.5;
    add(bar, new THREE.CylinderGeometry(0.03, 0.04, 0.32, 12), M(0xd8d8d8, { metalness: 0.9, roughness: 0.2 }), x, 1.27, -4.35);
    add(bar, new THREE.BoxGeometry(0.05, 0.16, 0.05), M([0xc0392b, 0x2f8f5b, 0xe0a526][i]), x, 1.5, -4.32);
  }
  const glassM = M(0xdff0ff, { transparent: true, opacity: 0.3, roughness: 0.1 });
  for (let i = 0; i < 5; i++) add(bar, new THREE.CylinderGeometry(0.035, 0.03, 0.12, 12, 1, true), glassM, 0.9 + i * 0.13, 1.17, -4.05);
  add(bar, new THREE.BoxGeometry(0.34, 0.22, 0.3), M(0x2a2a2a, { roughness: 0.4 }), 1.9, 1.22, -4.3);
  add(bar, new THREE.PlaneGeometry(0.22, 0.08), MB(0x7cff9a), 1.9, 1.29, -4.149);
  // étagères + bouteilles + miroir
  add(bar, new THREE.PlaneGeometry(4.6, 1.5), M(0x3d4a50, { roughness: 0.25, metalness: 0.6 }), 0, 1.95, -4.98);
  const r = rng(42);
  const BOT = [0x2e7d32, 0x8d2f1c, 0xc9a227, 0x1e4e8c, 0x6d3b8a, 0xd98a3a];
  for (let s = 0; s < 3; s++) {
    add(bar, new THREE.BoxGeometry(4.6, 0.05, 0.24), M(0x4a2e1c), 0, 1.4 + s * 0.5, -4.88);
    for (let i = 0; i < 17; i++) {
      const col = BOT[Math.floor(r() * 6)];
      const bm = M(col, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88, emissive: col, emissiveIntensity: 0.3 });
      const hgt = 0.2 + r() * 0.14, x = -2.15 + i * 0.27 + r() * 0.04, y0 = 1.43 + s * 0.5;
      add(bar, new THREE.CylinderGeometry(0.045, 0.05, hgt, 10), bm, x, y0 + hgt / 2, -4.88);
      add(bar, new THREE.CylinderGeometry(0.015, 0.022, 0.08, 8), bm, x, y0 + hgt + 0.04, -4.88);
      add(bar, new THREE.BoxGeometry(0.06, 0.05, 0.005), M(0xf2e6c9), x, y0 + hgt * 0.45, -4.828);
    }
  }
  for (let i = 0; i < 4; i++) { // tabourets
    const x = -1.8 + i * 1.2;
    add(bar, new THREE.CylinderGeometry(0.2, 0.2, 0.07, 18), M(0x7a1f2b, { roughness: 0.5 }), x, 0.75, -3.45);
    add(bar, new THREE.CylinderGeometry(0.03, 0.05, 0.75, 8), M(0x888888, { metalness: 0.8, roughness: 0.3 }), x, 0.37, -3.45);
    const ring = add(bar, new THREE.TorusGeometry(0.15, 0.012, 6, 18), M(0x888888, { metalness: 0.8, roughness: 0.3 }), x, 0.3, -3.45); ring.rotation.x = Math.PI / 2;
  }
  // néon
  neonMat = new THREE.MeshBasicMaterial({ map: signTex('neon', 1024, 256, (g, w) => {
    g.shadowColor = '#ff5fa2'; g.shadowBlur = 40; g.strokeStyle = '#ff8cc0'; g.lineWidth = 6;
    g.font = 'italic bold 140px Georgia'; g.textAlign = 'center'; g.strokeText('Le Président', w / 2, 170);
    g.shadowBlur = 20; g.fillStyle = '#ffe3f1'; g.fillText('Le Président', w / 2, 170);
  }), transparent: true, toneMapped: false });
  neonMat.userData.shared = true;
  add(bar, new THREE.PlaneGeometry(3, 0.75), neonMat, 0, 2.95, -4.96);
  neonLight = new THREE.PointLight(0xff5fa2, 2.2, 6, 2); neonLight.position.set(0, 2.7, -4.3); scene.add(neonLight);

  // --- à gauche : fenêtre, billard, banquette, affiches ---
  const win = new THREE.Group(); win.position.set(-4.97, 1.75, -1.6); win.rotation.y = Math.PI / 2; bar.add(win);
  add(win, new THREE.PlaneGeometry(1.8, 1.2), MT('city', { map: signTex('city', 512, 340, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0a1430'); gr.addColorStop(1, '#2a1a3a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const q = rng(5);
    for (let i = 0; i < 14; i++) { const bw = 20 + q() * 50, bh = 60 + q() * 200, x = q() * w; g.fillStyle = '#0d0d18'; g.fillRect(x, h - bh, bw, bh); for (let k = 0; k < 12; k++) if (q() < 0.5) { g.fillStyle = q() < 0.5 ? '#ffd27a' : '#ffefc4'; g.fillRect(x + 4 + q() * (bw - 10), h - bh + 6 + q() * (bh - 12), 4, 5); } }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,${180 + q() * 70},${120 + q() * 80},${0.2 + q() * 0.4})`; g.beginPath(); g.arc(q() * w, h * 0.7 + q() * h * 0.3, 3 + q() * 10, 0, 7); g.fill(); }
  }), emissive: 0xffffff, emissiveIntensity: 0.55, emissiveMap: signTex('city', 1, 1, () => {}) }), 0, 0, 0);
  const fr = M(0x2a180e);
  for (const [w, h, x, y] of [[1.9, 0.07, 0, 0.63], [1.9, 0.07, 0, -0.63], [0.07, 1.3, -0.93, 0], [0.07, 1.3, 0.93, 0], [0.05, 1.2, 0, 0], [1.8, 0.04, 0, 0]]) add(win, new THREE.BoxGeometry(w, h, 0.06), fr, x, y, 0.02);
  add(win, new THREE.BoxGeometry(2.0, 0.06, 0.18), fr, 0, -0.68, 0.08);
  const pool = new THREE.Group(); pool.position.set(-3.25, 0, -1.6); bar.add(pool);
  add(pool, new THREE.BoxGeometry(1.15, 0.12, 2.1), M(0x1f6b45, { roughness: 1 }), 0, 0.8, 0).receiveShadow = true;
  for (const [w, d, x, z] of [[1.3, 0.12, 0, 1.1], [1.3, 0.12, 0, -1.1], [0.12, 2.3, 0.62, 0], [0.12, 2.3, -0.62, 0]]) add(pool, new THREE.BoxGeometry(w, 0.15, d), MT('poolw', { map: woodTex('#5b3420', [1, 1], 4) }), x, 0.85, z);
  for (const [x, z] of [[-0.5, -0.95], [0.5, -0.95], [-0.5, 0.95], [0.5, 0.95]]) add(pool, new THREE.BoxGeometry(0.12, 0.75, 0.12), M(0x3a2416), x, 0.37, z);
  const BALL = [0xf4f1ea, 0x141414, 0xe0a526, 0x2f5fa8, 0xc0392b, 0x6d4c9e, 0xe8792b, 0x2f8f5b, 0x8a2433];
  BALL.forEach((c, i) => add(pool, new THREE.SphereGeometry(0.03, 12, 10), M(c, { roughness: 0.2 }), (i % 3 - 1) * 0.07 + (i > 5 ? 0.2 : 0), 0.89, -0.4 + Math.floor(i / 3) * 0.065 + (i === 0 ? 0.9 : 0)));
  const cue = add(pool, new THREE.CylinderGeometry(0.008, 0.014, 1.4, 8), M(0xd9b26f), 0.15, 0.89, 0.5); cue.rotation.set(Math.PI / 2, 0, 0.4);
  const booth = M(0x7a1f2b, { roughness: 0.55 });
  add(bar, new THREE.BoxGeometry(0.7, 0.16, 3), booth, -4.6, 0.45, 2.4);
  add(bar, new THREE.BoxGeometry(0.7, 0.37, 3), M(0x3a2416), -4.6, 0.18, 2.4);
  add(bar, new THREE.BoxGeometry(0.14, 0.75, 3), booth, -4.9, 0.9, 2.4);
  add(bar, new THREE.CylinderGeometry(0.4, 0.4, 0.05, 24), MT('counter', {}), -3.85, 0.74, 2.4);
  add(bar, new THREE.CylinderGeometry(0.05, 0.08, 0.72, 10), M(0x2a1a10), -3.85, 0.37, 2.4);
  add(bar, new THREE.CylinderGeometry(0.03, 0.03, 0.09, 10), M(0xfff3d6), -3.85, 0.81, 2.4);
  add(bar, new THREE.SphereGeometry(0.018, 8, 6), MB(0xffb347), -3.85, 0.87, 2.4);
  poster(bar, 'tournoi', 0.75, 1.0, -4.96, 1.9, 1.3, Math.PI / 2, (g, w, h) => {
    g.fillStyle = '#1b2a4a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e2b84a'; g.textAlign = 'center';
    g.font = 'bold 44px Georgia'; g.fillText('GRAND', w / 2, 70); g.fillText('TOURNOI', w / 2, 120);
    g.font = 'bold 36px Georgia'; g.fillText('de Président', w / 2, 166); g.font = '120px serif'; g.fillText('🫅', w / 2, 300);
    g.fillStyle = '#fff'; g.font = 'bold 28px system-ui'; g.fillText('Tous les vendredis', w / 2, 360); g.fillText('21 h', w / 2, 394);
  });
  poster(bar, 'lepreux', 0.8, 0.6, -4.96, 1.85, 3.3, Math.PI / 2, (g, w, h) => {
    g.fillStyle = '#f2e6c9'; g.fillRect(0, 0, w, h); g.fillStyle = '#7a1f2b'; g.textAlign = 'center';
    g.font = 'bold 34px Georgia'; g.fillText('ICI, LE LÉPREUX', w / 2, 80); g.fillText('PAIE SA TOURNÉE', w / 2, 130); g.font = '70px serif'; g.fillText('🍻🧟', w / 2, 210);
  }, 0x5a3a22);

  // --- à droite : juke-box, fléchettes, ardoise, porte-manteau ---
  const jb = new THREE.Group(); jb.position.set(4.45, 0, -1.9); jb.rotation.y = -Math.PI / 2; bar.add(jb);
  add(jb, new THREE.BoxGeometry(0.85, 1.4, 0.5), M(0x7a1f2b, { roughness: 0.4 }), 0, 0.7, 0);
  const arch = add(jb, new THREE.CylinderGeometry(0.425, 0.425, 0.5, 24, 1, false, 0, Math.PI), M(0xd98a3a, { emissive: 0xffa94d, emissiveIntensity: 0.8 }), 0, 1.4, 0); arch.rotation.set(0, Math.PI / 2, Math.PI / 2);
  add(jb, new THREE.PlaneGeometry(0.58, 0.5), MB(0x66e0ff, { transparent: true, opacity: 0.85 }), 0, 0.88, 0.26);
  for (let i = 0; i < 5; i++) add(jb, new THREE.BoxGeometry(0.05, 0.4, 0.02), MB([0xff5fa2, 0xffd28a, 0x7cff9a, 0x66e0ff, 0xff8a3a][i]), -0.24 + i * 0.12, 0.35, 0.26);
  const jl = new THREE.PointLight(0x66e0ff, 1.0, 3.5, 2); jl.position.set(4.0, 1.1, -1.9); scene.add(jl);
  const dart = new THREE.Group(); dart.position.set(4.96, 1.72, 0.9); dart.rotation.y = -Math.PI / 2; bar.add(dart);
  const db = add(dart, new THREE.CylinderGeometry(0.24, 0.24, 0.04, 40), MT('dartb', { map: signTex('dart', 256, 256, (g, w) => {
    g.fillStyle = '#111'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 20; i++) { g.fillStyle = i % 2 ? '#1b1b1b' : '#f2e6c9'; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, 120, i / 20 * 6.283, (i + 1) / 20 * 6.283); g.fill(); }
    for (const [rad, wd] of [[118, 10], [76, 8]]) for (let i = 0; i < 20; i++) { g.strokeStyle = i % 2 ? '#c0392b' : '#2f8f5b'; g.lineWidth = wd; g.beginPath(); g.arc(128, 128, rad, i / 20 * 6.283, (i + 1) / 20 * 6.283); g.stroke(); }
    g.fillStyle = '#2f8f5b'; g.beginPath(); g.arc(128, 128, 16, 0, 7); g.fill(); g.fillStyle = '#c0392b'; g.beginPath(); g.arc(128, 128, 7, 0, 7); g.fill();
  }) }));
  db.rotation.x = Math.PI / 2;
  for (const [x, y] of [[0.05, 0.03], [-0.08, -0.06], [0.02, 0.12]]) { const d = add(dart, new THREE.CylinderGeometry(0.006, 0.006, 0.14, 6), M(0xe0a526), x, y, 0.08); d.rotation.x = Math.PI / 2; }
  poster(bar, 'ardoise', 0.9, 1.1, 4.96, 1.8, 2.9, -Math.PI / 2, (g, w, h) => {
    g.fillStyle = '#1d2420'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f1ea'; g.textAlign = 'center';
    g.font = 'bold 46px "Comic Sans MS", cursive'; g.fillText('L\'ARDOISE', w / 2, 70);
    g.font = '30px "Comic Sans MS", cursive'; g.textAlign = 'left';
    [['Bière pression', '4 €'], ['Mojito', '7 €'], ['Planche apéro', '12 €'], ['Tournée du Roi', 'gratuit'], ['Verre du Lépreux', 'eau']].forEach(([a, b], i) => { g.fillText(a, 30, 140 + i * 58); g.textAlign = 'right'; g.fillText(b, w - 30, 140 + i * 58); g.textAlign = 'left'; });
  }, 0x5a3a22);
  const rack = new THREE.Group(); rack.position.set(4.55, 0, 4.4); bar.add(rack);
  add(rack, new THREE.CylinderGeometry(0.03, 0.03, 1.8, 8), M(0x3a2416), 0, 0.9, 0);
  add(rack, new THREE.CylinderGeometry(0.22, 0.25, 0.04, 16), M(0x3a2416), 0, 0.02, 0);
  add(rack, new THREE.BoxGeometry(0.34, 0.6, 0.12), M(0x5a3a22), -0.12, 1.4, 0.08);
  add(rack, new THREE.BoxGeometry(0.3, 0.5, 0.12), M(0x2f5fa8), 0.12, 1.45, -0.06);

  // --- derrière : porte, horloge, mange-debout ---
  const door = new THREE.Group(); door.position.set(1.9, 0, 4.97); door.rotation.y = Math.PI; bar.add(door);
  add(door, new THREE.BoxGeometry(1.0, 2.1, 0.06), MT('door', { map: woodTex('#5a3420', [1, 1], 13) }), 0, 1.05, 0);
  for (const y of [0.6, 1.5]) add(door, new THREE.BoxGeometry(0.75, 0.6, 0.02), M(0x4a2a18), 0, y, 0.035);
  add(door, new THREE.SphereGeometry(0.035, 10, 8), brass, 0.38, 1.05, 0.06);
  add(door, new THREE.BoxGeometry(1.15, 0.08, 0.08), M(0x2a180e), 0, 2.13, 0);
  add(door, new THREE.PlaneGeometry(0.5, 0.16), MT('sortie', { map: signTex('sortie', 256, 82, (g, w, h) => { g.fillStyle = '#0f8a3a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 50px system-ui'; g.textAlign = 'center'; g.fillText('🏃 SORTIE', w / 2, 60); }), emissive: 0xffffff, emissiveIntensity: 0.6, emissiveMap: signTex('sortie', 1, 1, () => {}) }), 0, 2.4, 0.02);
  const clk = new THREE.Group(); clk.position.set(-1.3, 2.45, 4.96); clk.rotation.y = Math.PI; bar.add(clk);
  const face = add(clk, new THREE.CylinderGeometry(0.24, 0.24, 0.04, 32), MT('clock', { map: signTex('clock', 256, 256, (g, w) => {
    g.fillStyle = '#f7f1e3'; g.beginPath(); g.arc(128, 128, 128, 0, 7); g.fill(); g.fillStyle = '#222'; g.font = 'bold 30px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) { const a = i / 12 * 6.283 - 1.5708; g.fillText(String(i), 128 + Math.cos(a) * 98, 128 + Math.sin(a) * 98); }
  }) }));
  face.rotation.x = Math.PI / 2;
  const cr = add(clk, new THREE.TorusGeometry(0.245, 0.02, 8, 32), M(0x2a180e)); cr.position.z = 0.0;
  hands = [];
  for (const [len, wd] of [[0.13, 0.016], [0.19, 0.01]]) {
    const hg = new THREE.Group(); hg.position.z = 0.03; hg.userData.dyn = true; clk.add(hg);
    add(hg, new THREE.BoxGeometry(wd, len, 0.006), M(0x141414), 0, len / 2 - 0.02, 0); hands.push(hg);
  }
  const ht = new THREE.Group(); ht.position.set(-2.6, 0, 3.9); bar.add(ht);
  add(ht, new THREE.CylinderGeometry(0.32, 0.32, 0.04, 24), MT('counter', {}), 0, 1.08, 0);
  add(ht, new THREE.CylinderGeometry(0.04, 0.04, 1.06, 8), M(0x222222, { metalness: 0.7, roughness: 0.4 }), 0, 0.53, 0);
  add(ht, new THREE.CylinderGeometry(0.25, 0.25, 0.03, 18), M(0x222222, { metalness: 0.7, roughness: 0.4 }), 0, 0.015, 0);
  for (const [x, z] of [[-0.5, 0.1], [0.5, -0.1]]) {
    add(ht, new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16), M(0x7a1f2b, { roughness: 0.5 }), x, 0.78, z);
    add(ht, new THREE.CylinderGeometry(0.025, 0.04, 0.78, 8), M(0x888888, { metalness: 0.8, roughness: 0.3 }), x, 0.39, z);
  }
  for (const x of [-0.1, 0.12]) { add(ht, new THREE.CylinderGeometry(0.04, 0.034, 0.13, 12, 1, true), glassM, x, 1.165, 0.05); add(ht, new THREE.CylinderGeometry(0.036, 0.031, 0.09, 12), M(0xd99a2b), x, 1.145, 0.05); add(ht, new THREE.CylinderGeometry(0.038, 0.037, 0.022, 12), M(0xfff8e8), x, 1.2, 0.05); }
  poster(bar, 'roi', 0.55, 0.7, 0.2, 2.0, 4.96, Math.PI, (g, w, h) => {
    g.fillStyle = '#3a1420'; g.fillRect(0, 0, w, h); g.fillStyle = '#e2b84a'; g.textAlign = 'center'; g.font = 'bold 30px Georgia'; g.fillText('ROI DU MOIS', w / 2, 46);
    g.font = '150px serif'; g.fillText('👑', w / 2, 200); g.font = 'italic 26px Georgia'; g.fillText('« jamais lépreux »', w / 2, 262);
  }, 0xc9a24a);
  // plantes
  for (const [x, z] of [[-4.35, 4.35], [4.35, -4.3], [-4.35, -4.3], [-0.2, 4.45]]) {
    add(bar, new THREE.CylinderGeometry(0.22, 0.17, 0.42, 14), M(0x8a4b2a), x, 0.21, z);
    for (let i = 0; i < 8; i++) { const l = add(bar, new THREE.SphereGeometry(0.22, 10, 8), M(0x2f6b3a), x + Math.cos(i) * 0.13, 0.66 + (i % 3) * 0.13, z + Math.sin(i) * 0.13); l.scale.set(0.45, 1.4, 0.45); l.rotation.z = Math.cos(i * 2) * 0.6; }
  }
  // guirlandes sur les 4 murs
  bulbRow(bar, [[-4.85, -4.85], [4.85, -4.85], [4.85, 4.85], [-4.85, 4.85], [-4.85, -4.85]], 18, 0.22);
  const warm1 = new THREE.PointLight(0xffb36b, 2.3, 9, 2); warm1.position.set(-3, 2.6, 1.8); scene.add(warm1);
  const warm2 = new THREE.PointLight(0xffb36b, 2.3, 9, 2); warm2.position.set(3, 2.6, 1.8); scene.add(warm2);

  // ventilateur de plafond
  add(bar, new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), M(0x222222), 2.6, 3.25, 2.4);
  fanBlades = new THREE.Group(); fanBlades.position.set(2.6, 3.08, 2.4); fanBlades.userData.dyn = true; bar.add(fanBlades);
  add(fanBlades, new THREE.CylinderGeometry(0.08, 0.08, 0.08, 14), M(0x5a3a22));
  for (let i = 0; i < 4; i++) { const b = add(fanBlades, new THREE.BoxGeometry(0.55, 0.012, 0.11), M(0x6b4226), Math.cos(i * 1.5708) * 0.33, 0, Math.sin(i * 1.5708) * 0.33); b.rotation.y = -i * 1.5708; }

  // table ronde
  const topM = [MT('tw', { map: woodTex('#5b3420') }), MT('felt', { map: feltTex(), roughness: 1 }), M(0x2a1a10)];
  const ttop = add(bar, new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.06, 64), topM, 0, TABLE_Y - 0.03, 0); ttop.receiveShadow = true; ttop.userData.keep = true;
  const rim = add(bar, new THREE.TorusGeometry(TABLE_R, 0.065, 12, 64), MT('rim', { map: woodTex('#6b3d22', null, 2), roughness: 0.45 }), 0, TABLE_Y, 0);
  rim.rotation.x = Math.PI / 2; rim.castShadow = true; rim.receiveShadow = true;
  add(bar, new THREE.CylinderGeometry(0.12, 0.16, TABLE_Y, 16), M(0x2a1a10), 0, TABLE_Y / 2, 0);
  add(bar, new THREE.CylinderGeometry(0.5, 0.55, 0.05, 24), M(0x2a1a10), 0, 0.025, 0);

  // suspension au-dessus de la table
  lamp = new THREE.Group(); lamp.position.set(0, 3.4, 0); scene.add(lamp);
  add(lamp, new THREE.CylinderGeometry(0.008, 0.008, 1.1, 6), M(0x111111), 0, -0.55, 0);
  add(lamp, new THREE.ConeGeometry(0.4, 0.3, 28, 1, true), M(0x1f3b2c, { side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 }), 0, -1.2, 0);
  add(lamp, new THREE.SphereGeometry(0.07, 12, 10), MB(0xffe2b0), 0, -1.3, 0);
  const spot = new THREE.SpotLight(0xffd29a, 26, 6, 0.95, 0.55, 1.6); spot.position.set(0, 2.15, 0);
  spot.target.position.set(0, 0, 0); spot.castShadow = true;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  spot.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048); spot.shadow.bias = -0.0005; spot.shadow.radius = 3;
  scene.add(spot); scene.add(spot.target);

  bake(bar);
  barman = buildChar({ skin: 2, hair: 0, shirt: 1, style: 0, beard: true }, 'Barman', 99, { seated: false, table: false });
  barman.root.position.set(-1.3, 0, -4.56);
  scene.add(barman.root);
  setPose(barman, 'wipe', true);
}

// ---------- personnages ----------
function addHair(head, style, HR, beard) {
  const cap = (tl, y = 0.185, rx = -0.22) => { const m = add(head, new THREE.SphereGeometry(0.18, 24, 12, 0, Math.PI * 2, 0, Math.PI * tl), HR, 0, y, -0.005); m.rotation.x = rx; return m; };
  switch (style) {
    case 1: { // hérissé
      cap(0.36);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2, el = 0.55 + (i % 2) * 0.35;
        const dir = new THREE.Vector3(Math.cos(a) * Math.sin(el * 0.9), Math.cos(el * 0.9), Math.sin(a) * Math.sin(el * 0.9) - 0.15).normalize();
        const s = add(head, new THREE.ConeGeometry(0.04, 0.12, 5), HR, dir.x * 0.17, 0.17 + dir.y * 0.17, dir.z * 0.17);
        s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      }
      add(head, new THREE.ConeGeometry(0.045, 0.14, 5), HR, 0, 0.36, 0.02);
      break;
    }
    case 2: { // longs
      cap(0.46, 0.185, -0.12);
      const back = add(head, new THREE.CylinderGeometry(0.168, 0.185, 0.34, 20, 1, true, Math.PI * 0.42, Math.PI * 1.16), M(hexOfMat(HR), { side: THREE.DoubleSide, roughness: 0.9 }), 0, 0.05, -0.01);
      back.rotation.y = 0;
      for (const s of [-1, 1]) add(head, new THREE.CapsuleGeometry(0.04, 0.16, 4, 8), HR, s * 0.16, 0.07, 0.05);
      break;
    }
    case 3: // chauve : juste les côtés
      for (const s of [-1, 1]) { const t = add(head, new THREE.SphereGeometry(0.06, 10, 8), HR, s * 0.155, 0.15, -0.04); t.scale.set(0.5, 1, 1.3); }
      { const t = add(head, new THREE.SphereGeometry(0.1, 12, 8), HR, 0, 0.12, -0.12); t.scale.set(1.3, 0.6, 0.6); }
      break;
    case 4: // afro
      add(head, new THREE.SphereGeometry(0.2, 18, 14), HR, 0, 0.26, -0.035);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, el = 0.4 + (i % 3) * 0.35;
        add(head, new THREE.SphereGeometry(0.085, 10, 8), HR, Math.cos(a) * Math.sin(el) * 0.2, 0.26 + Math.cos(el) * 0.17, Math.sin(a) * Math.sin(el) * 0.2 - 0.05);
      }
      break;
    case 5: // chignon
      cap(0.46, 0.185, -0.18);
      add(head, new THREE.SphereGeometry(0.078, 14, 10), HR, 0, 0.35, -0.11);
      { const b = add(head, new THREE.TorusGeometry(0.06, 0.012, 6, 14), M(0xc0392b), 0, 0.31, -0.08); b.rotation.x = 1.0; }
      break;
    default: // court
      cap(0.42);
      for (const s of [-1, 1]) add(head, new THREE.BoxGeometry(0.03, 0.08, 0.05), HR, s * 0.163, 0.14, 0.03);
      { const f = add(head, new THREE.BoxGeometry(0.2, 0.04, 0.06), HR, 0.02, 0.3, 0.12); f.rotation.set(0.5, 0, -0.15); }
  }
  if (beard) {
    const b = add(head, new THREE.SphereGeometry(0.135, 18, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), HR, 0, 0.13, 0.04);
    b.scale.set(1.12, 1.15, 0.98);
    const mu = add(head, new THREE.CapsuleGeometry(0.017, 0.07, 4, 8), HR, 0, 0.118, 0.175); mu.rotation.z = Math.PI / 2;
  }
}
function hexOfMat(m) { return m.color.getHex(); }
function addDrink(root, role) {
  const g = new THREE.Group(); g.position.set(-0.34, TABLE_Y, 0.68); root.add(g);
  add(g, new THREE.CylinderGeometry(0.065, 0.065, 0.006, 20), M(0xc9a066), 0, 0.003, 0);
  const glass = M(0xdff0ff, { transparent: true, opacity: 0.32, roughness: 0.08 });
  const GOLD = M(0xe2b84a, { metalness: 0.9, roughness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.4 });
  const SILVER = M(0xcfd2da, { metalness: 0.9, roughness: 0.22 });
  if (role === 'Roi' || ['Cardinal', 'Évêque', 'Prêtre', 'Moine'].includes(role)) {
    const met = role === 'Roi' ? GOLD : SILVER;
    add(g, new THREE.CylinderGeometry(0.035, 0.042, 0.014, 16), met, 0, 0.013, 0);
    add(g, new THREE.CylinderGeometry(0.008, 0.011, 0.075, 10), met, 0, 0.055, 0);
    add(g, new THREE.CylinderGeometry(0.048, 0.022, 0.07, 18, 1, true), M(met.color.getHex(), { metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }), 0, 0.125, 0);
    add(g, new THREE.CylinderGeometry(0.044, 0.044, 0.004, 18), M(0x5a0a18, { roughness: 0.2 }), 0, 0.148, 0);
    if (role === 'Roi') for (let i = 0; i < 3; i++) for (let k = 0; k < 3 + i; k++) add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.007, 16), GOLD, 0.12 + i * 0.065, 0.006 + k * 0.008, -0.04 - (i % 2) * 0.05);
  } else if (role === 'Prince') {
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.006, 16), glass, 0, 0.009, 0);
    add(g, new THREE.CylinderGeometry(0.005, 0.005, 0.08, 8), glass, 0, 0.05, 0);
    add(g, new THREE.SphereGeometry(0.045, 16, 10, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), M(0xdff0ff, { transparent: true, opacity: 0.32, roughness: 0.08, side: THREE.DoubleSide }), 0, 0.125, 0);
    add(g, new THREE.SphereGeometry(0.04, 14, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45), M(0x6b0f1f, { roughness: 0.2 }), 0, 0.125, 0);
  } else if (role === 'Gueux' || role === 'Lépreux') {
    const tin = M(role === 'Gueux' ? 0x8a8a86 : 0x9a9080, { metalness: role === 'Gueux' ? 0.6 : 0.1, roughness: 0.6 });
    add(g, new THREE.CylinderGeometry(0.04, 0.036, 0.085, 14), tin, 0, 0.045, 0);
    const hd = add(g, new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), tin, 0.045, 0.05, 0); hd.rotation.z = -Math.PI / 2;
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.004, 14), M(role === 'Gueux' ? 0x9fc3d8 : 0x7a8a5a), 0, 0.075, 0);
    if (role === 'Lépreux') add(g, new THREE.BoxGeometry(0.012, 0.04, 0.004), M(0x1b1b1b), 0.03, 0.06, 0.03);
  } else {
    add(g, new THREE.CylinderGeometry(0.042, 0.035, 0.15, 16, 1, true), glass, 0, 0.078, 0);
    add(g, new THREE.CylinderGeometry(0.039, 0.033, 0.115, 16), M(0xd99a2b, { emissive: 0x3a1c00, emissiveIntensity: 0.3, roughness: 0.3 }), 0, 0.062, 0);
    add(g, new THREE.CylinderGeometry(0.041, 0.04, 0.028, 16), M(0xfff8e8), 0, 0.132, 0);
  }
  return g;
}
const BROW = { 'Roi': 0.14, 'Gueux': -0.3, 'Lépreux': -0.38, 'Prêtre': -0.08, 'Moine': -0.06, 'Barman': 0.06 };
const MOUTH = { 'Roi': 'smile', 'Prince': 'smile', 'Neutre': 'smile', 'Barman': 'smile', 'Moine': 'smile', 'Gueux': 'frown', 'Lépreux': 'frown' };

function buildChar(look, role, seed, opts = {}) {
  role = role || 'Neutre';
  const L = look || {}, r = rng(seed);
  const pal = (k, i) => hexOf(PALETTE[k][clamp(i | 0, 0, PALETTE[k].length - 1)]);
  let skinC = pal('skin', L.skin ?? 1);
  if (role === 'Lépreux') skinC = tint(skinC, 0x8fae6a, 0.5);
  const hairC = pal('hair', L.hair ?? 1), shirt0 = pal('shirt', L.shirt ?? 2), style = clamp(L.style | 0, 0, 5);
  let shirtC = shirt0;
  if (role === 'Gueux') shirtC = tint(shirt0, 0x6b5a45, 0.55); else if (role === 'Lépreux') shirtC = tint(shirt0, 0x5f5a4c, 0.65);
  const pantsC = role === 'Roi' ? 0x3a1420 : role === 'Gueux' || role === 'Lépreux' ? 0x4a4036 : role === 'Barman' ? 0x1b1b1b : 0x2b3550;
  const SK = M(skinC, { roughness: 0.62 }), HR = M(hairC, { roughness: 0.9 }), SH = M(shirtC, { roughness: 0.85 }), PA = M(pantsC);
  const GOLD = M(0xe2b84a, { metalness: 0.9, roughness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.4 });
  const seated = opts.seated !== false, hipY = seated ? 0.56 : 0.98;
  const root = new THREE.Group();

  if (seated) { // chaise + jambes
    const ch = M(0x4a2e1c), ch2 = M(0x3a2416);
    add(root, new THREE.BoxGeometry(0.5, 0.06, 0.46), ch, 0, 0.5, -0.04);
    add(root, new THREE.BoxGeometry(0.5, 0.08, 0.04), ch, 0, 1.08, -0.27);
    add(root, new THREE.BoxGeometry(0.5, 0.06, 0.04), ch, 0, 0.82, -0.27);
    for (const [x, z, h] of [[-0.21, 0.15, 0.5], [0.21, 0.15, 0.5], [-0.21, -0.25, 1.1], [0.21, -0.25, 1.1]]) add(root, new THREE.BoxGeometry(0.045, h, 0.045), ch2, x, h / 2, z);
    for (const s of [-1, 1]) {
      const th = add(root, new THREE.CapsuleGeometry(0.083, 0.3, 4, 10), PA, s * 0.1, 0.585, 0.15); th.rotation.x = Math.PI / 2;
      add(root, new THREE.CapsuleGeometry(0.07, 0.34, 4, 10), PA, s * 0.1, 0.32, 0.33);
      const sh = add(root, new THREE.BoxGeometry(0.11, 0.07, 0.2), M(role === 'Gueux' || role === 'Lépreux' ? 0x5a4632 : 0x1b1b1b, { roughness: 0.5 }), s * 0.1, 0.04, 0.38); sh.scale.y = 1;
    }
    if (role === 'Gueux') add(root, new THREE.BoxGeometry(0.08, 0.01, 0.08), M(0x7a6a4a), 0.1, 0.672, 0.2);
  }

  const upper = new THREE.Group(); upper.userData.dyn = true; upper.position.y = hipY; root.add(upper);
  const torso = add(upper, new THREE.CylinderGeometry(0.2, 0.165, 0.5, 20), SH, 0, 0.27, 0); torso.scale.z = 0.72;
  for (const s of [-1, 1]) { const sp = add(upper, new THREE.SphereGeometry(0.09, 14, 10), SH, s * 0.19, 0.47, 0); sp.scale.set(1, 0.8, 0.76); }
  { const c = add(upper, new THREE.TorusGeometry(0.075, 0.018, 6, 18), M(tint(shirtC, 0x000000, 0.25)), 0, 0.52, 0); c.rotation.x = Math.PI / 2; }
  { const b = add(upper, new THREE.CylinderGeometry(0.168, 0.168, 0.05, 20), M(0x2a1d14, { roughness: 0.5 }), 0, 0.04, 0); b.scale.z = 0.74; }
  add(upper, new THREE.BoxGeometry(0.05, 0.035, 0.01), M(0xb8b8b8, { metalness: 0.8, roughness: 0.3 }), 0, 0.04, 0.125);
  add(upper, new THREE.CylinderGeometry(0.055, 0.062, 0.13, 12), SK, 0, 0.56, 0);

  // tête (pivot au cou)
  const head = new THREE.Group(); head.userData.dyn = true; head.position.y = 0.6; upper.add(head);
  { const sk = add(head, new THREE.SphereGeometry(0.17, 28, 20), SK, 0, 0.17, 0); sk.scale.set(1, 1.06, 0.98); }
  { const j = add(head, new THREE.SphereGeometry(0.13, 18, 12), SK, 0, 0.1, 0.03); j.scale.set(1.05, 0.82, 1); }
  for (const s of [-1, 1]) { const e = add(head, new THREE.SphereGeometry(0.042, 10, 8), SK, s * 0.168, 0.165, -0.005); e.scale.set(0.5, 1, 0.8); }
  { const n = add(head, new THREE.SphereGeometry(0.033, 12, 10), SK, 0, 0.15, 0.172); n.scale.set(1, 1, 1.35); }
  const eyes = new THREE.Group(); eyes.userData.dyn = true; eyes.position.set(0, 0.188, 0.138); head.add(eyes);
  const iris = M(EYES[seed % 4], { roughness: 0.3 });
  for (const s of [-1, 1]) {
    add(eyes, new THREE.SphereGeometry(0.036, 14, 10), M(0xffffff, { roughness: 0.25 }), s * 0.062, 0, 0);
    add(eyes, new THREE.SphereGeometry(0.022, 12, 8), iris, s * 0.062, 0, 0.025);
    add(eyes, new THREE.SphereGeometry(0.012, 8, 6), M(0x0a0a0a, { roughness: 0.2 }), s * 0.062, 0, 0.039);
    add(eyes, new THREE.SphereGeometry(0.006, 6, 4), MB(0xffffff), s * 0.062 + 0.008, 0.009, 0.045);
  }
  const bw = BROW[role] ?? 0;
  for (const s of [-1, 1]) { const b = add(head, new THREE.BoxGeometry(0.075, 0.018, 0.02), HR, s * 0.064, 0.245, 0.156); b.rotation.z = s * bw; }
  const mouthZ = L.beard ? 0.192 : 0.158, mk = MOUTH[role] || 'line', MO = M(0x6a2a2a, { roughness: 0.5 });
  if (mk === 'smile') { const m = add(head, new THREE.TorusGeometry(0.045, 0.011, 6, 14, Math.PI), MO, 0, 0.105, mouthZ); m.rotation.z = Math.PI; }
  else if (mk === 'frown') add(head, new THREE.TorusGeometry(0.04, 0.011, 6, 14, Math.PI), MO, 0, 0.065, mouthZ);
  else add(head, new THREE.BoxGeometry(0.06, 0.013, 0.012), MO, 0, 0.085, mouthZ);
  if (role !== 'Lépreux') for (const s of [-1, 1]) { const c = add(head, new THREE.SphereGeometry(0.032, 10, 8), M(0xe89a8a, { transparent: true, opacity: 0.5 }), s * 0.1, 0.125, 0.135); c.scale.set(1, 0.6, 0.35); }
  addHair(head, role === 'Moine' ? 3 : style, HR, L.beard);

  // bras : épaule -> coude -> main (avec le majeur caché pour le geste)
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.userData.dyn = true; sh.position.set(s * 0.215, 0.46, 0); sh.rotation.order = 'YXZ'; upper.add(sh);
    add(sh, new THREE.CapsuleGeometry(0.066, 0.16, 4, 10), SH, 0, -0.12, 0);
    const el = new THREE.Group(); el.userData.dyn = true; el.position.y = -0.26; sh.add(el);
    add(el, new THREE.CapsuleGeometry(0.05, 0.18, 4, 10), role === 'Roi' || role === 'Cardinal' || role === 'Évêque' ? SH : SK, 0, -0.12, 0);
    const hand = new THREE.Group(); hand.userData.dyn = true; hand.position.y = -0.25; el.add(hand);
    { const p = add(hand, new THREE.SphereGeometry(0.052, 12, 10), SK); p.scale.set(1, 1.1, 0.72); }
    { const t = add(hand, new THREE.CapsuleGeometry(0.017, 0.035, 4, 6), SK, -s * 0.042, -0.01, 0.022); t.rotation.z = -s * 0.6; }
    const finger = add(hand, new THREE.CapsuleGeometry(0.016, 0.075, 4, 8), SK, 0, -0.085, 0); finger.visible = false; finger.userData.keep = true;
    if (role === 'Lépreux') { const bd = add(el, new THREE.TorusGeometry(0.053, 0.02, 6, 14), M(0xeee6d2), 0, -0.11, 0); bd.rotation.x = Math.PI / 2; }
    if (role === 'Roi') { const rg = add(hand, new THREE.TorusGeometry(0.02, 0.006, 6, 12), GOLD, s * 0.03, -0.045, 0); rg.rotation.y = Math.PI / 2; }
    arms.push({ sh, el, hand, finger, s });
  }
  const fan = new THREE.Group(); fan.userData.dyn = true; fan.position.set(0, 0.36, 0.33); fan.rotation.x = -0.32; upper.add(fan);

  // ----- accessoires automatiques selon le rôle -----
  const hatY = role === 'Moine' ? HAT_Y[3] : HAT_Y[style];
  const sideM = (c, o = {}) => M(c, { side: THREE.DoubleSide, ...o });
  const cross = (par, x, y, z, m, sc = 1) => { add(par, new THREE.BoxGeometry(0.018 * sc, 0.085 * sc, 0.01), m, x, y, z); add(par, new THREE.BoxGeometry(0.055 * sc, 0.018 * sc, 0.01), m, x, y + 0.017 * sc, z); };
  if (role === 'Roi') {
    const cr = new THREE.Group(); cr.position.y = hatY - 0.02; head.add(cr);
    add(cr, new THREE.CylinderGeometry(0.128, 0.133, 0.08, 24, 1, true), sideM(0xe2b84a, { metalness: 0.9, roughness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.4 }), 0, 0.04, 0);
    { const v = add(cr, new THREE.SphereGeometry(0.122, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0x8e1020, { roughness: 0.7 }), 0, 0.05, 0); v.scale.y = 0.75; }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(cr, new THREE.ConeGeometry(0.026, 0.085, 6), GOLD, Math.cos(a) * 0.126, 0.12, Math.sin(a) * 0.126);
      add(cr, new THREE.SphereGeometry(0.014, 8, 6), GOLD, Math.cos(a) * 0.126, 0.17, Math.sin(a) * 0.126);
      add(cr, new THREE.SphereGeometry(0.017, 10, 8), M([0xc8283c, 0x2e6db4, 0x2f8f5b][i % 3], { emissive: [0x550000, 0x0a2050, 0x0a3a1a][i % 3], roughness: 0.15 }), Math.cos(a) * 0.134, 0.04, Math.sin(a) * 0.134);
    }
    add(cr, new THREE.SphereGeometry(0.022, 10, 8), GOLD, 0, 0.2, 0); cross(cr, 0, 0.23, 0, GOLD, 0.7);
    add(upper, new THREE.CylinderGeometry(0.25, 0.4, 0.66, 26, 1, true, Math.PI * 0.62, Math.PI * 0.76), sideM(0xa0182a, { roughness: 0.75 }), 0, 0.24, -0.02);
    const er = add(upper, new THREE.TorusGeometry(0.2, 0.058, 10, 28), M(0xf4f0e8, { roughness: 1 }), 0, 0.5, 0); er.rotation.x = Math.PI / 2; er.scale.set(1, 0.8, 1);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; add(upper, new THREE.SphereGeometry(0.011, 6, 4), M(0x111111), Math.cos(a) * 0.2, 0.55, Math.sin(a) * 0.16); }
    const ch = add(upper, new THREE.TorusGeometry(0.12, 0.011, 6, 24), GOLD, 0, 0.43, 0.1); ch.rotation.x = 1.15;
    const md = add(upper, new THREE.CylinderGeometry(0.045, 0.045, 0.014, 18), GOLD, 0, 0.32, 0.148); md.rotation.x = Math.PI / 2;
    add(upper, new THREE.SphereGeometry(0.018, 10, 8), M(0xc8283c, { emissive: 0x550000, roughness: 0.15 }), 0, 0.32, 0.158);
    if (opts.table !== false) { const sc = new THREE.Group(); sc.position.set(0.33, 0, -0.08); sc.rotation.z = 0.18; root.add(sc); add(sc, new THREE.CylinderGeometry(0.013, 0.013, 1.05, 8), GOLD, 0, 0.53, 0); add(sc, new THREE.SphereGeometry(0.045, 14, 10), GOLD, 0, 1.08, 0); add(sc, new THREE.SphereGeometry(0.02, 8, 6), M(0x2e6db4, { emissive: 0x0a2050 }), 0, 1.13, 0); }
  } else if (role === 'Prince') {
    const ti = add(head, new THREE.TorusGeometry(0.152, 0.014, 8, 30), M(0xdadbe6, { metalness: 0.95, roughness: 0.15 }), 0, hatY - 0.06, 0); ti.rotation.x = Math.PI / 2 - 0.22;
    add(head, new THREE.ConeGeometry(0.03, 0.08, 4), M(0xdadbe6, { metalness: 0.95, roughness: 0.15 }), 0, hatY + 0.0, 0.13);
    add(head, new THREE.OctahedronGeometry(0.026), M(0x3aa0ff, { emissive: 0x1050aa, roughness: 0.1 }), 0, hatY - 0.03, 0.155);
    add(upper, new THREE.CylinderGeometry(0.24, 0.31, 0.42, 22, 1, true, Math.PI * 0.62, Math.PI * 0.76), sideM(0x22408a), 0, 0.33, -0.02);
    const co = add(upper, new THREE.TorusGeometry(0.15, 0.03, 8, 22), M(0xf5f0e6), 0, 0.52, 0); co.rotation.x = Math.PI / 2;
    const sa = add(upper, new THREE.BoxGeometry(0.06, 0.56, 0.02), M(0x3a6fd8), 0, 0.27, 0.142); sa.rotation.z = 0.62;
    add(upper, new THREE.SphereGeometry(0.02, 8, 6), GOLD, 0.08, 0.36, 0.15);
  } else if (role === 'Cardinal') {
    { const z = add(head, new THREE.SphereGeometry(0.1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0xb01c2e), 0, hatY - 0.03, -0.01); z.scale.y = 0.6; }
    add(upper, new THREE.CylinderGeometry(0.22, 0.31, 0.24, 24, 1, true, 0.28, Math.PI * 2 - 0.56), sideM(0xb01c2e), 0, 0.43, 0);
    for (let i = 0; i < 5; i++) add(upper, new THREE.SphereGeometry(0.012, 6, 4), M(0x7a0f1d), 0, 0.08 + i * 0.07, 0.146);
    const ch = add(upper, new THREE.TorusGeometry(0.1, 0.008, 6, 20), GOLD, 0, 0.44, 0.09); ch.rotation.x = 1.15;
    cross(upper, 0, 0.3, 0.152, GOLD);
  } else if (role === 'Évêque') {
    const mi = new THREE.Group(); mi.position.y = hatY - 0.03; mi.scale.z = 0.6; head.add(mi);
    { const c = add(mi, new THREE.ConeGeometry(0.17, 0.34, 4), M(0xf4f0e8), 0, 0.17, 0); c.rotation.y = Math.PI / 4; }
    { const c = add(mi, new THREE.CylinderGeometry(0.165, 0.17, 0.04, 4), GOLD, 0, 0.02, 0); c.rotation.y = Math.PI / 4; }
    for (const z of [-1, 1]) { const b = add(mi, new THREE.BoxGeometry(0.035, 0.3, 0.006), GOLD, 0, 0.16, z * 0.062); b.rotation.x = -z * 0.47; }
    cross(mi, 0, 0.12, 0.09, M(0xc8283c), 0.9);
    for (const s of [-1, 1]) add(upper, new THREE.BoxGeometry(0.06, 0.5, 0.02), M(0x6a2a8e), s * 0.075, 0.24, 0.146);
    cross(upper, 0, 0.33, 0.158, GOLD);
  } else if (role === 'Prêtre') {
    { const c = add(upper, new THREE.TorusGeometry(0.082, 0.022, 6, 18), M(0x111111), 0, 0.535, 0); c.rotation.x = Math.PI / 2; }
    add(upper, new THREE.BoxGeometry(0.035, 0.03, 0.01), M(0xffffff), 0, 0.53, 0.098);
    for (const s of [-1, 1]) { add(upper, new THREE.BoxGeometry(0.05, 0.5, 0.02), M(0x151515), s * 0.075, 0.24, 0.146); cross(upper, s * 0.075, 0.05, 0.158, GOLD, 0.45); }
    cross(upper, 0, 0.3, 0.16, M(0x6b4423));
  } else if (role === 'Moine') {
    { const h = add(head, new THREE.SphereGeometry(0.215, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), sideM(0x5a3d22, { roughness: 1 }), 0, 0.14, -0.05); h.rotation.x = -1.35; }
    { const t = add(head, new THREE.TorusGeometry(0.15, 0.035, 8, 24), HR, 0, 0.24, -0.01); t.rotation.x = Math.PI / 2 + 0.2; }
    add(upper, new THREE.BoxGeometry(0.17, 0.5, 0.02), M(0x6b4a2b, { roughness: 1 }), 0, 0.25, 0.145);
    { const b = add(upper, new THREE.TorusGeometry(0.175, 0.017, 6, 22), M(0xd9c38a), 0, 0.07, 0); b.rotation.x = Math.PI / 2; b.scale.y = 0.75; }
    add(upper, new THREE.CapsuleGeometry(0.012, 0.2, 4, 6), M(0xd9c38a), 0.06, -0.06, 0.13);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; add(upper, new THREE.SphereGeometry(0.011, 6, 4), M(0x5a3d22), Math.cos(a) * 0.1, 0.47 - Math.max(0, Math.sin(a)) * 0.08, Math.sin(a) * 0.08 + 0.05); }
    cross(upper, 0, 0.34, 0.15, M(0x5a3d22), 0.6);
  } else if (role === 'Gueux') {
    const hat = new THREE.Group(); hat.position.y = hatY - 0.04; hat.rotation.set(-0.1, 0, 0.18); head.add(hat);
    add(hat, new THREE.CylinderGeometry(0.27, 0.27, 0.012, 22), M(0xc9a95a, { roughness: 1 }));
    add(hat, new THREE.CylinderGeometry(0.12, 0.145, 0.11, 16), M(0xc9a95a, { roughness: 1 }), 0, 0.06, 0);
    add(hat, new THREE.CylinderGeometry(0.146, 0.146, 0.025, 16), M(0x6b4a2b), 0, 0.02, 0);
    { const hole = add(hat, new THREE.CircleGeometry(0.035, 10), M(0x2a1a10), 0.18, 0.008, 0.05); hole.rotation.x = -Math.PI / 2; }
    const PC = [0x4a6b3a, 0x8a6a3a, 0x3a3a5a, 0x6b2a2a];
    for (let i = 0; i < 4; i++) { const p = add(upper, new THREE.BoxGeometry(0.07, 0.07, 0.012), M(PC[i]), (r() - 0.5) * 0.22, 0.1 + r() * 0.32, 0.142); p.rotation.z = r(); }
    for (let i = 0; i < 3; i++) add(upper, new THREE.CircleGeometry(0.018, 8), M(0x1b120a), (r() - 0.5) * 0.25, 0.12 + r() * 0.3, 0.146);
    for (let i = 0; i < 5; i++) { const d = add(head, new THREE.SphereGeometry(0.022, 6, 4), M(0x4a3a28, { transparent: true, opacity: 0.55 }), (r() - 0.5) * 0.2, 0.08 + r() * 0.12, 0.155); d.scale.z = 0.3; }
  } else if (role === 'Lépreux') {
    const BD = M(0xeee6d2, { roughness: 1 });
    { const b = add(head, new THREE.TorusGeometry(0.173, 0.03, 8, 28), BD, 0, 0.21, 0); b.rotation.x = Math.PI / 2 - 0.25; }
    { const b = add(head, new THREE.TorusGeometry(0.176, 0.025, 8, 28), BD, 0, 0.17, 0); b.rotation.set(0.4, Math.PI / 2, 0); }
    add(head, new THREE.BoxGeometry(0.06, 0.04, 0.02), BD, 0.07, 0.12, 0.16);
    for (let i = 0; i < 7; i++) { const a = (r() - 0.5) * 2.4; add(head, new THREE.SphereGeometry(0.019, 6, 6), M(i % 2 ? 0x6b7d4a : 0x8a5a4a), Math.sin(a) * 0.165, 0.06 + r() * 0.2, Math.cos(a) * 0.165); }
    { const c = add(upper, new THREE.TorusGeometry(0.09, 0.006, 6, 16), M(0x5a3a22), 0, 0.5, 0.02); c.rotation.x = 1.1; }
    add(upper, new THREE.SphereGeometry(0.038, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), M(0xb08a3a, { metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide }), 0, 0.4, 0.15);
    add(upper, new THREE.SphereGeometry(0.012, 6, 4), M(0x5a4a2a), 0, 0.375, 0.15);
    for (let i = 0; i < 3; i++) add(upper, new THREE.CircleGeometry(0.02, 8), M(0x1b120a), (r() - 0.5) * 0.25, 0.1 + r() * 0.3, 0.146);
  } else if (role === 'Barman') {
    add(upper, new THREE.BoxGeometry(0.3, 0.45, 0.015), M(0xf4f1ea), 0, 0.16, 0.142);
    add(upper, new THREE.BoxGeometry(0.09, 0.03, 0.27), M(0xf4f1ea), -0.19, 0.53, 0.0);
    for (const s of [-1, 1]) { const b = add(upper, new THREE.ConeGeometry(0.025, 0.05, 4), M(0x7a1f2b), s * 0.025, 0.535, 0.09); b.rotation.z = s * Math.PI / 2; }
    add(arms[0].hand, new THREE.CylinderGeometry(0.035, 0.03, 0.1, 12, 1, true), M(0xdff0ff, { transparent: true, opacity: 0.4, roughness: 0.08 }), 0, -0.04, 0.05);
  }
  if (opts.table !== false && seated) addDrink(root, role);

  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  eyes.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  bake(root);
  const flies = [];
  if (role === 'Gueux' || role === 'Lépreux') {
    for (let i = 0; i < (role === 'Lépreux' ? 2 : 1); i++) {
      const f = new THREE.Group(); root.add(f);
      add(f, new THREE.SphereGeometry(0.012, 6, 4), M(0x111111));
      for (const s of [-1, 1]) { const w = add(f, new THREE.PlaneGeometry(0.02, 0.012), M(0xffffff, { transparent: true, opacity: 0.6, side: THREE.DoubleSide }), s * 0.012, 0.006, 0); w.rotation.x = -Math.PI / 2; }
      flies.push({ f, ph: r() * 6.28 });
    }
  }
  return { root, upper, head, eyes, arms, fan, role, hipY, flies, phase: r() * 6.28, nextBlink: performance.now() + 1000 + r() * 3000, pose: null };
}

// poses des bras : [épaule x, épaule y (vers l'intérieur), coude x]
const POSES = { hold: [-0.35, 0.38, -1.57], rest: [-0.85, 0.22, -0.75], wipe: [-0.6, 0.3, -1.3] };
function setPose(c, name, instant) {
  c.pose = name;
  if (instant) for (const a of c.arms) { const P = POSES[name]; a.sh.rotation.set(P[0], -a.s * P[1], 0); a.el.rotation.x = P[2]; }
}
function animArms(c, k, t) {
  if (c.busyUntil && performance.now() < c.busyUntil) return;
  const P = POSES[c.pose] || POSES.rest;
  for (const a of c.arms) {
    let px = P[0], ex = P[2];
    if (c.pose === 'wipe' && a.s < 0) { px += Math.sin(t * 3.2) * 0.12; ex += Math.cos(t * 3.2) * 0.25; }
    a.sh.rotation.x += (px - a.sh.rotation.x) * k;
    a.sh.rotation.y += (-a.s * P[1] - a.sh.rotation.y) * k;
    a.sh.rotation.z += (0 - a.sh.rotation.z) * k;
    a.el.rotation.x += (ex - a.el.rotation.x) * k;
    a.hand.rotation.x += (0 - a.hand.rotation.x) * k;
  }
}
// éventail de cartes : un seul maillage fusionné (fluide même à 20 cartes)
function setFan(c, n) {
  if (c.fanN === n) return;
  c.fanN = n;
  for (const o of c.fan.children.slice()) { c.fan.remove(o); o.geometry.dispose(); }
  if (!n) return;
  const step = Math.min(0.15, 1.6 / n), list = [];
  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * step;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(a) * 0.1, Math.cos(a) * 0.1 - 0.05, -i * 0.0016), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -a), new THREE.Vector3(0.62, 0.62, 0.62));
    list.push({ g: CARD_GEO, m });
  }
  const mesh = new THREE.Mesh(mergeGeos(list), backMat()); mesh.castShadow = true; c.fan.add(mesh);
}

// ---------- montage ----------
export function mount() {
  if (mounted) return;
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    Q.pr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(Q.pr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    canvas = renderer.domElement; canvas.id = 'c3d';
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(62, 1, 0.05, 40); camera.rotation.order = 'YXZ';
    camera.position.set(0, EYE_Y, CAM_Z); scene.add(camera);
    clock = new THREE.Clock();
    buildBar();
    pileG = new THREE.Group(); pileG.position.y = TABLE_Y + 0.003; scene.add(pileG);
    meRing = ring(); meRing.position.set(0, TABLE_Y + 0.006, 0.82); scene.add(meRing);
    // la défausse : le tas des plis rangés, sur le côté de la table
    const edge = M(0xf4efe2, { roughness: 0.7 });
    heap = new THREE.Mesh(new THREE.BoxGeometry(CARD_W * 1.2, 1, CARD_H * 1.2), [edge, edge, backMat(), edge, edge, edge]);
    heap.position.set(HEAP_X, 0, HEAP_Z); heap.rotation.y = 0.35; heap.castShadow = true; heap.receiveShadow = true; heap.visible = false; pileG.add(heap);
    bindLook();
  }
  mounted = true;
  document.body.insertBefore(canvas, document.getElementById('game'));
  window.addEventListener('resize', resize); resize();
  clock.getDelta();
  loop();
}
export function unmount() {
  if (!mounted) return;
  mounted = false; cancelAnimationFrame(raf);
  window.removeEventListener('resize', resize);
  if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
}
function ring() {
  const m = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.013, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffd46b, transparent: true, opacity: 0.8, toneMapped: false }));
  m.rotation.x = Math.PI / 2; m.visible = false; return m;
}
function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  camera.aspect = w / h; camera.fov = w < h ? 74 : 58; camera.updateProjectionMatrix();
}
function bindLook() {
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw, pitch, t: performance.now(), moved: false, id: e.pointerId }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true; aimOn = true;
    yaw = clamp(drag.yaw + dx * 0.006, -3.1, 3.1);
    pitch = clamp(drag.pitch + dy * 0.005, -1.1, 0.5);
  });
  const up = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved || performance.now() - d.t > 400) return;
    const now = performance.now();
    if (now - lastTap < 320) { lastTap = 0; recenter(); return; }
    lastTap = now;
    tapAt(e.clientX, e.clientY);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', () => { drag = null; });
}
const ray = new THREE.Raycaster();
function tapAt(x, y) {
  const v = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
  ray.setFromCamera(v, camera);
  const roots = [...players.values()].map((P) => P.root);
  const hit = ray.intersectObjects(roots, true)[0];
  if (!hit) return;
  let o = hit.object; while (o && !o.userData.pid) o = o.parent;
  if (o) lookAtPlayer(o.userData.pid);
}
export function lookAtPlayer(pid) {
  const P = players.get(pid); if (!P) return;
  aimOn = true;
  const y0 = yaw, p0 = pitch, y1 = P.yawFromCam, p1 = -0.08;
  anim(380, (k) => { yaw = y0 + (y1 - y0) * ease(k); pitch = p0 + (p1 - p0) * ease(k); });
}
export function recenter() {
  aimOn = false;
  const y0 = yaw, p0 = pitch;
  anim(400, (k) => { yaw = y0 * (1 - ease(k)); pitch = p0 + (DEF_PITCH - p0) * ease(k); });
}

// ---------- boucle ----------
function loop() {
  raf = requestAnimationFrame(loop);
  if (document.hidden) return;
  frame();
}
export function frame() {
  if (!renderer) return;
  const dt = Math.min(0.1, clock.getDelta()), t = clock.elapsedTime, now = performance.now();
  const k = 1 - Math.exp(-dt * 9);
  for (let i = anims.length - 1; i >= 0; i--) {
    const a = anims[i]; const kk = (now - a.t0) / a.dur;
    if (kk < 0) continue;
    a.step(Math.min(1, kk));
    if (kk >= 1) { anims.splice(i, 1); a.end && a.end(); }
  }
  if (lamp) { lamp.rotation.z = Math.sin(t * 0.7) * 0.02; lamp.rotation.x = Math.cos(t * 0.5) * 0.015; }
  if (neonLight) { const f = Math.random() < 0.008 ? 0.35 : 1; neonLight.intensity = 2.2 * f; neonMat.opacity = 0.78 + 0.22 * f; }
  if (fanBlades) fanBlades.rotation.y += dt * 2.2;
  if (hands) { const d = new Date(); hands[0].rotation.z = -((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2; hands[1].rotation.z = -(d.getMinutes() + d.getSeconds() / 60) / 60 * Math.PI * 2; }
  if (barman) { animArms(barman, k, t); barman.head.rotation.y = Math.sin(t * 0.35) * 0.7; barman.head.rotation.x = 0.15 + Math.sin(t * 0.5) * 0.05; blink(barman, now); }

  const turnId = lastS && lastS.phase === 'playing' ? lastS.turn : null;
  const turnP = turnId && players.get(turnId);
  let best = null, bd = 0.28;
  players.forEach((P, id) => {
    P.upper.position.y = P.hipY + Math.sin(t * 1.6 + P.phase) * 0.005;
    // regard : celui du vrai joueur (en direct), sinon il suit la partie
    let gy, gp;
    if (P.force && now < P.force.until) { gy = P.force.y; gp = P.force.p; }
    else if (P.gaze) { gy = P.gaze.y; gp = P.gaze.p; }
    else {
      gp = -0.25; gy = Math.sin(t * 0.4 + P.phase) * 0.2;
      if (turnId && turnId !== id) {
        if (turnId === meId) tmpV.copy(camera.position); else if (turnP) tmpV.set(turnP.root.position.x, 1.35, turnP.root.position.z); else tmpV.set(0, TABLE_Y, 0);
        P.root.worldToLocal(tmpV); gy = Math.atan2(tmpV.x, tmpV.z) * 0.85;
      }
    }
    const tw = clamp(gy * 0.35, -0.55, 0.55);
    P.upper.rotation.y += (tw - P.upper.rotation.y) * k;
    P.head.rotation.y += (clamp(gy - tw, -1.15, 1.15) - P.head.rotation.y) * k;
    if (!P.shake) P.head.rotation.x += (clamp(-gp, -0.5, 0.55) - P.head.rotation.x) * k;
    animArms(P, k, t);
    blink(P, now);
    for (const fl of P.flies) { const a = t * 6 + fl.ph; fl.f.position.set(Math.cos(a) * 0.24, 1.42 + Math.sin(t * 9 + fl.ph) * 0.07, Math.sin(a * 1.3) * 0.2 + 0.05); fl.f.rotation.y = -a; }
    if (P.ring) { P.ring.visible = turnId === id; P.ring.material.opacity = 0.55 + Math.sin(t * 5) * 0.3; }
    if (P.bubble && now > P.bubbleUntil) { P.bubble.material.opacity -= 0.04; if (P.bubble.material.opacity <= 0) { removeObj(P.bubble); P.bubble = null; } }
    const d = Math.abs(Math.atan2(Math.sin(P.yawFromCam - yaw), Math.cos(P.yawFromCam - yaw)));
    if (aimOn && d < bd) { bd = d; best = id; }
  });
  if (meRing) { meRing.visible = turnId === meId && !!meId; meRing.material.opacity = 0.55 + Math.sin(t * 5) * 0.3; }
  if (best !== aimId) { aimId = best; refreshLabels(); H.onAim && H.onAim(aimId); }
  // mon regard est envoyé aux autres (limité à ~8 fois par seconde)
  if ((Math.abs(yaw - sentY) > 0.03 || Math.abs(pitch - sentP) > 0.03) && now - sentT > 120) { sentY = yaw; sentP = pitch; sentT = now; H.onGaze && H.onGaze(+yaw.toFixed(2), +pitch.toFixed(2)); }
  camera.rotation.set(pitch, yaw, 0);
  renderer.render(scene, camera);
  adapt(dt);
}
function blink(P, now) {
  if (now < P.nextBlink) return;
  P.nextBlink = now + 2200 + Math.random() * 3500;
  const e = P.eyes; anim(150, (k) => { e.scale.y = 1 - Math.sin(k * Math.PI) * 0.9; }, () => { e.scale.y = 1; });
}
// qualité auto : si ça rame, on allège (résolution puis ombres)
function adapt(dt) {
  Q.frames++; Q.acc += dt;
  if (Q.frames < 90) return;
  const avg = Q.acc / Q.frames; Q.frames = 0; Q.acc = 0;
  if (avg > 0.036 && Q.level < 3) {
    Q.level++;
    if (Q.level === 1 && Q.pr > 1.2) { Q.pr = 1.2; renderer.setPixelRatio(Q.pr); resize(); }
    else if (Q.level <= 2) { renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); }); Q.level = 2; }
    else { Q.pr = 0.9; renderer.setPixelRatio(Q.pr); resize(); }
  }
}

// ---------- état du jeu -> scène ----------
function defLook(id) { const r = rng(hash(id)); return { skin: Math.floor(r() * 6), hair: Math.floor(r() * 8), shirt: Math.floor(r() * 10), style: Math.floor(r() * 6), beard: r() < 0.3 }; }
function seatPos(k, N, i0) { const a = ((k - i0) / N) * Math.PI * 2; return { a, x: Math.sin(a) * SEAT_R, z: Math.cos(a) * SEAT_R }; }

export function update(S) {
  if (!renderer || !S || !S.me) return;
  lastS = S; meId = S.me.id;
  const N = S.players.length, i0 = Math.max(0, S.players.findIndex((p) => p.id === meId));
  const meP = S.players[i0];
  if (meP) {
    myLook = meP.look || defLook(meId);
    const mk = meP.role || 'Neutre';
    if (mk !== meKey) { if (meProps) removeObj(meProps); meProps = new THREE.Group(); addDrink(meProps, mk); meProps.position.set(0, 0, SEAT_R); meProps.rotation.y = Math.PI; scene.add(meProps); meKey = mk; }
  }
  const seen = new Set();
  S.players.forEach((p, k) => {
    seen.add(p.id);
    if (p.id === meId) return;
    const role = p.role || 'Neutre', look = p.look || defLook(p.id);
    const outfit = role + '|' + JSON.stringify(look);
    let P = players.get(p.id);
    if (!P || P.outfit !== outfit) {
      const old = P;
      const c = buildChar(look, role, hash(p.id), {});
      P = Object.assign(c, { outfit, label: null, labelKey: '', fanN: -1, bubble: null, bubbleUntil: 0, gaze: old ? old.gaze : (p.gaze ? { ...p.gaze } : null), force: null });
      P.root.userData.pid = p.id;
      P.anchor = new THREE.Group(); P.anchor.position.y = 2.0; P.root.add(P.anchor);
      P.ring = ring(); P.ring.position.set(0, TABLE_Y + 0.006, 0.8); P.root.add(P.ring);
      setPose(P, 'rest', true);
      if (old) { scene.remove(old.root); disposeTree(old.root); }
      scene.add(P.root); players.set(p.id, P);
    }
    const sp = seatPos(k, N, i0);
    P.root.position.set(sp.x, 0, sp.z); P.root.rotation.y = sp.a + Math.PI;
    P.yawFromCam = Math.atan2(-sp.x, -(sp.z - CAM_Z));
    if (!P.gaze && p.gaze) P.gaze = { ...p.gaze };
    let st = `${p.count} carte${p.count > 1 ? 's' : ''}`;
    if (S.phase === 'lobby') st = p.host ? 'hôte' : 'prêt';
    else if (p.spec) st = 'prochaine manche'; else if (p.doomed) st = '🧟 condamné'; else if (p.bad) st = 'fini sur un 2';
    else if (p.place) st = `${p.place}${p.place === 1 ? 'er' : 'e'} 🎉`; else if (S.phase === 'playing' && p.out) st += ' · passe';
    P.l1 = (p.connected ? '' : '💤 ') + p.name;
    P.l2 = `${p.role ? (ROLE_ICON[p.role] || '') + ' ' + p.role + ' · ' : ''}${st}`;
    P.turn = S.turn === p.id && S.phase === 'playing';
    P.count = p.spec ? 0 : p.count;
    const outNow = S.phase === 'playing' && (p.out || p.passed) && S.trick.plays.length > 0;
    if (outNow && P.wasOut === false) popText(P, '💨 Passe');
    P.wasOut = outNow;
    setLabel(P, p.id);
    refreshFan(P, p.id);
  });
  for (const [id, P] of players) if (!seen.has(id) || id === meId) { removeObj(P.root); players.delete(id); }
  updatePile(S, N, i0);
}
function setLabel(P, id) {
  const aim = aimId === id;
  const key = P.l1 + '|' + P.l2 + '|' + P.turn + '|' + aim;
  if (key === P.labelKey) return;
  if (P.label) removeObj(P.label);
  P.label = labelSprite(P.l1, P.l2, { turn: P.turn, aim }); P.anchor.add(P.label); P.labelKey = key;
  if (P.bubble) P.bubble.position.y = 0.3;
}
function refreshLabels() { players.forEach((P, id) => P.l1 && setLabel(P, id)); }
function refreshFan(P, id) {
  const n = dealing ? Math.min(P.count, dealing.dealt.get(id) || 0) : P.count;
  setFan(P, n);
  const want = n > 0 ? 'hold' : 'rest';
  if (P.pose !== want) setPose(P, want);
}

function playOrigin(pid) {
  if (pid === meId) return new THREE.Vector3(0, 1.0, SEAT_R - 0.15);
  const P = players.get(pid);
  if (!P) return new THREE.Vector3(0, 1.2, 0);
  const v = new THREE.Vector3(); P.fan.getWorldPosition(v); return v;
}
function reachArm(pid) {
  const P = players.get(pid); if (!P) return;
  const a = P.arms[0];
  P.busyUntil = performance.now() + 450;
  const x0 = a.sh.rotation.x, e0 = a.el.rotation.x;
  anim(450, (k) => { const s = Math.sin(k * Math.PI); a.sh.rotation.x = x0 + (-1.25 - x0) * s; a.el.rotation.x = e0 + (-0.25 - e0) * s; });
}
// cible de chaque carte de la pile : le dernier coup est grand et penché vers moi
function pileTargets(plays) {
  const shown = plays.slice(-5), out = new Map();
  shown.forEach((pl, j) => {
    const d = shown.length - 1 - j, last = d === 0, n = pl.cards.length;
    const q = rng(hash(pl.cards.map((c) => c.id).join()));
    const sc = last ? 1.45 : 1.15;
    const gap = CARD_W * sc * (last ? (n > 2 ? 0.62 : 0.72) : 0.42);
    const bx = last ? 0 : (q() - 0.5) * 0.24, bz = last ? 0.14 : -0.08 - d * 0.06 + (q() - 0.5) * 0.05, rot = last ? 0 : (q() - 0.5) * 0.7;
    pl.cards.forEach((c, i) => {
      const off = (i - (n - 1) / 2) * gap;
      const x = bx + Math.cos(rot) * off, z = bz - Math.sin(rot) * off;
      const y = last ? (CARD_H * sc / 2) * Math.sin(TILT) + 0.012 + i * 0.003 : 0.002 + j * 0.004 + i * 0.0012;
      out.set(c.id, { c, x, y, z, rx: last ? -Math.PI / 2 + TILT : -Math.PI / 2, rz: last ? 0 : rot + (i - (n - 1) / 2) * 0.05, s: sc, dim: !last, pid: pl.pid, last, lastOf: j === shown.length - 1 });
    });
  });
  return out;
}
function tweenTo(m, T, dur, from) {
  const id = (m.userData.tw = (m.userData.tw || 0) + 1);
  const p0 = from ? from.clone() : m.position.clone(), r0x = m.rotation.x, r0z = m.rotation.z, s0 = m.scale.x;
  const p1 = new THREE.Vector3(T.x, T.y, T.z);
  if (from) { m.position.copy(from); m.visible = false; }
  anim(dur, (k) => {
    if (m.userData.tw !== id) return;
    const e = ease(k); m.visible = true;
    m.position.lerpVectors(p0, p1, e); if (from) m.position.y += Math.sin(k * Math.PI) * 0.3;
    m.rotation.x = r0x + (T.rx - r0x) * e; m.rotation.z = r0z + (T.rz - r0z) * e; m.scale.setScalar(s0 + (T.s - s0) * e);
  });
}
function fadeAway(m, to, dur) {
  m.material = m.material.clone(); m.material.transparent = true; m.material.userData = {};
  const p0 = m.position.clone(); m.userData.tw = (m.userData.tw || 0) + 1;
  anim(dur, (k) => { if (to) m.position.lerpVectors(p0, to, ease(k)); m.material.opacity = 1 - k; }, () => { pileG.remove(m); m.material.dispose(); });
}
function setHeap(n) {
  heapShown = Math.max(0, n);
  heap.visible = heapShown > 0;
  heap.scale.y = Math.max(1, heapShown) * 0.0016;
  heap.position.y = heap.scale.y / 2;
}
function placeCard(T, isNew) {
  let m = pileMap.get(T.c.id);
  const mat = cardMat(T.c, T.dim);
  if (!m) {
    m = new THREE.Mesh(CARD_GEO, mat); m.castShadow = true; m.receiveShadow = true;
    m.rotation.set(T.rx, 0, T.rz); m.scale.setScalar(T.s); m.position.set(T.x, T.y, T.z);
    pileG.add(m); pileMap.set(T.c.id, m);
    if (isNew && T.lastOf) { const from = playOrigin(T.pid); from.y -= pileG.position.y; m.rotation.x = -Math.PI / 2; m.scale.setScalar(0.6); tweenTo(m, T, 380, from); return T.pid; }
  } else { m.material = mat; tweenTo(m, T, 300); }
  return null;
}
function updatePile(S, N, i0) {
  const plays = S.trick.plays || [], lt = S.lastTrick;
  const ltKey = lt && lt.plays ? lt.plays.map((p) => p.cards.map((c) => c.id).join(',')).join('|') + lt.reason : '';
  const key = S.round + ':' + plays.map((p) => p.cards.map((c) => c.id).join(',')).join('|') + (plays.length ? '' : '#' + ltKey);
  // nombre de cartes déjà rangées dans la défausse
  if (S.phase === 'playing') {
    const deckN = S.options && S.options.jokers ? 54 : 52;
    heapWant = deckN - S.players.reduce((a, p) => a + (p.count || 0), 0) - plays.reduce((a, p) => a + p.cards.length, 0);
  } else heapWant = 0;
  const had = pileN > 0 || pileMap.size > 0;
  const willCollect = key !== pileKey && !plays.length && had && lt && S.round === pileRound;
  if (!collecting && !willCollect) setHeap(heapWant);
  if (key === pileKey) return;
  pileKey = key;
  if (S.round !== pileRound) { for (const m of pileMap.values()) pileG.remove(m); pileMap.clear(); pileRound = S.round; pileN = 0; collecting = 0; setHeap(heapWant); if (!plays.length) return; }
  if (!plays.length) { if (had && lt) collectTrick(S, lt); pileN = 0; return; }
  const targets = pileTargets(plays);
  const isNew = plays.length > pileN;
  for (const [id, m] of pileMap) if (!targets.has(id)) { fadeAway(m, null, 300); pileMap.delete(id); }
  let newPid = null;
  for (const T of targets.values()) newPid = placeCard(T, isNew) || newPid;
  if (newPid && newPid !== meId) reachArm(newPid);
  pileN = plays.length;
}
// Fin du pli : on montre la carte qui ferme, puis celui qui a gagné range le pli dans la défausse
function collectTrick(S, lt) {
  const T = lt.plays && lt.plays.length ? pileTargets(lt.plays) : new Map();
  const known = new Set(pileMap.keys());
  let closer = null;
  for (const t of T.values()) { const p = placeCard(t, !known.has(t.c.id)); if (p) closer = p; }
  if (closer && closer !== meId) reachArm(closer);
  const meshes = [...pileMap.values()]; pileMap.clear();
  const w = S.players.find((p) => p.name === lt.winner);
  const HOLD = closer ? 1250 : 850;
  if (w && w.id !== meId) anim(1, () => {}, () => reachArm(w.id), HOLD - 200);
  collecting++;
  const base = heapShown;
  meshes.forEach((m, i) => {
    let st = null;
    const jx = (Math.random() - 0.5) * 0.02, jz = (Math.random() - 0.5) * 0.02, rz = 0.35 + (Math.random() - 0.5) * 0.3;
    anim(560, (k) => {
      if (!st) { m.userData.tw = (m.userData.tw || 0) + 1; st = { p: m.position.clone(), rx: m.rotation.x, rz: m.rotation.z, s: m.scale.x }; }
      const e = ease(k), y1 = (base + i + 1) * 0.0016 + 0.004;
      m.position.set(st.p.x + (HEAP_X + jx - st.p.x) * e, st.p.y + (y1 - st.p.y) * e + Math.sin(k * Math.PI) * 0.12, st.p.z + (HEAP_Z + jz - st.p.z) * e);
      m.rotation.x = st.rx + (Math.PI / 2 - st.rx) * e; m.rotation.z = st.rz + (-rz - st.rz) * e;
      m.scale.setScalar(st.s + (1.2 - st.s) * e);
      if (k > 0.5 && m.material !== backMat()) m.material = backMat();
    }, () => { pileG.remove(m); setHeap(Math.max(heapShown, base + i + 1)); if (i === meshes.length - 1) { collecting = Math.max(0, collecting - 1); if (!collecting) setHeap(Math.max(heapWant, heapShown)); } }, HOLD + i * 50);
  });
  if (!meshes.length) collecting = Math.max(0, collecting - 1);
}

// ---------- distribution animée ----------
export function deal(order, counts) {
  if (!renderer || !mounted) return 0;
  const left = new Map(counts), seq = [];
  let more = true;
  while (more) { more = false; for (const pid of order) { const n = left.get(pid) || 0; if (n > 0) { seq.push(pid); left.set(pid, n - 1); more = true; } } }
  if (!seq.length) return 0;
  dealing = { dealt: new Map() };
  players.forEach((P, id) => refreshFan(P, id));
  if (deck) removeObj(deck);
  deck = new THREE.Group(); deck.position.set(0, TABLE_Y + 0.004, 0); scene.add(deck);
  const dk = [];
  for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(CARD_GEO, backMat()); m.rotation.x = -Math.PI / 2; m.scale.setScalar(1.3); m.position.y = i * 0.004; deck.add(m); dk.push(m); }
  const SH = 700;
  anim(SH, (k) => dk.forEach((m, i) => { const s = i % 2 ? 1 : -1, w = Math.sin(k * Math.PI * 2); m.position.x = s * Math.abs(w) * 0.16; m.rotation.z = s * Math.abs(w) * 0.25; }));
  const step = Math.min(30, 1100 / seq.length);
  seq.forEach((pid, i) => {
    const m = new THREE.Mesh(CARD_GEO, backMat()); m.visible = false; m.rotation.x = -Math.PI / 2; m.scale.setScalar(1.1); scene.add(m);
    const from = new THREE.Vector3(0, TABLE_Y + 0.06, 0);
    anim(300, (k) => {
      const to = pid === meId ? tmpV2.set(0, 1.0, CAM_Z - 0.3) : playOrigin(pid);
      m.visible = true; m.position.lerpVectors(from, to, ease(k)); m.position.y += Math.sin(k * Math.PI) * 0.2; m.rotation.z = k * 6;
    }, () => {
      scene.remove(m);
      if (!dealing) return;
      dealing.dealt.set(pid, (dealing.dealt.get(pid) || 0) + 1);
      const P = players.get(pid); if (P) refreshFan(P, pid);
    }, SH + i * step);
  });
  const total = SH + seq.length * step + 320;
  anim(total, () => {}, () => { dealing = null; removeObj(deck); deck = null; players.forEach((P, id) => refreshFan(P, id)); });
  return total;
}

// ---------- effets : projectiles, réactions, bulles, regards, geste ----------
function headPos(pid) {
  if (pid === meId) { const v = new THREE.Vector3(0, -0.15, -0.35); camera.localToWorld(v); return v; }
  const P = players.get(pid); if (!P) return null;
  const v = new THREE.Vector3(0, 0.17, 0); P.head.localToWorld(v); return v;
}
function shakeHead(P) {
  P.shake = true; const h = P.head;
  anim(500, (k) => { h.rotation.z = Math.sin(k * Math.PI * 6) * 0.25 * (1 - k); h.rotation.x = -0.25 * Math.sin(k * Math.PI); }, () => { h.rotation.z = 0; P.shake = false; });
  P.nextBlink = 0;
}
export function throwFx(x) {
  if (!renderer || !mounted) return;
  if (x.item === 'finger') return finger(x);
  const a = headPos(x.from), b = headPos(x.to); if (!a || !b) return;
  const e = ITEM_EMOJI[x.item] || '❓', n = x.item === 'coins' ? 8 : 1;
  for (let i = 0; i < n; i++) {
    const s = emojiSprite(e, 0.16); s.position.copy(a); s.visible = false; scene.add(s);
    const end = b.clone().add(n > 1 ? new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.25) : new THREE.Vector3());
    const lift = 0.6 + Math.random() * 0.3;
    anim(700, (k) => { s.visible = true; s.position.lerpVectors(a, end, k); s.position.y += Math.sin(k * Math.PI) * lift; s.material.rotation = k * 8; }, () => removeObj(s), i * 60);
  }
  const P = players.get(x.from);
  if (P) { P.force = { y: localYawTo(P, b), p: -0.05, until: performance.now() + 1500 }; reachArm(x.from); }
  setTimeout(() => {
    const burst = emojiSprite(x.item === 'tomato' ? '💥' : x.item === 'coins' ? '✨' : x.item === 'egg' ? '🍳' : '💫', 0.3);
    burst.position.copy(b); scene.add(burst);
    anim(900, (k) => { burst.scale.setScalar(0.3 + k * 0.25); burst.material.opacity = 1 - k; }, () => removeObj(burst));
    const T = players.get(x.to);
    if (T) {
      shakeHead(T);
      if (x.item === 'tomato' || x.item === 'egg') {
        const sp = new THREE.Mesh(new THREE.CircleGeometry(0.075, 14), new THREE.MeshStandardMaterial({ color: x.item === 'tomato' ? 0xc8283c : 0xfff3c4, transparent: true, opacity: 0.9, roughness: 0.3 }));
        sp.position.set(0.03, 0.19, 0.17); T.head.add(sp);
        setTimeout(() => removeObj(sp), 3500);
      }
    }
  }, 700 + (n - 1) * 60);
}
function localYawTo(P, worldPt) { tmpV.copy(worldPt); P.root.worldToLocal(tmpV); return Math.atan2(tmpV.x, tmpV.z); }
export function finger(x) {
  if (!renderer || !mounted) return;
  const b = headPos(x.to);
  if (x.from === meId) fpFinger();
  else {
    const P = players.get(x.from);
    if (P && b) {
      P.force = { y: localYawTo(P, b), p: -0.05, until: performance.now() + 2000 };
      const a = P.arms[0]; P.busyUntil = performance.now() + 1700; a.finger.visible = true;
      const x0 = a.sh.rotation.x, e0 = a.el.rotation.x, y0 = a.sh.rotation.y;
      anim(1700, (k) => { const s = k < 0.2 ? ease(k / 0.2) : k > 0.8 ? 1 - ease((k - 0.8) / 0.2) : 1; a.sh.rotation.x = x0 + (-1.75 - x0) * s; a.sh.rotation.y = y0 * (1 - s); a.el.rotation.x = e0 + (-0.55 - e0) * s + Math.sin(k * 30) * 0.04 * s; }, () => { a.finger.visible = false; });
      const s = emojiSprite('🖕', 0.2); s.position.set(0, 0.3, 0); P.anchor.add(s);
      anim(1800, (k) => { s.position.y = 0.3 + k * 0.25; s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; }, () => removeObj(s));
    }
  }
  const T = players.get(x.to);
  if (T) { setTimeout(() => shakeHead(T), 500); T.force = { y: localYawTo(T, headPos(x.from) || new THREE.Vector3()), p: 0, until: performance.now() + 1800 }; }
}
function fpFinger() {
  if (fpArm) removeObj(fpArm);
  const L = myLook || {};
  const SK = M(hexOf(PALETTE.skin[L.skin ?? 1]), { roughness: 0.62 }), SH = M(hexOf(PALETTE.shirt[L.shirt ?? 2]), { roughness: 0.85 });
  fpArm = new THREE.Group(); fpArm.scale.setScalar(0.85); camera.add(fpArm);
  const arm = new THREE.Group(); fpArm.add(arm); arm.rotation.set(-0.25, 0, -0.2);
  add(arm, new THREE.CapsuleGeometry(0.05, 0.28, 4, 10), SH, 0, -0.2, 0);
  add(arm, new THREE.CapsuleGeometry(0.042, 0.1, 4, 10), SK, 0, -0.02, 0);
  { const f = add(arm, new THREE.SphereGeometry(0.055, 12, 10), SK, 0, 0.07, 0); f.scale.set(1.1, 0.9, 0.8); }
  add(arm, new THREE.CapsuleGeometry(0.016, 0.08, 4, 8), SK, 0, 0.16, 0.0);
  fpArm.traverse((o) => { if (o.isMesh) { o.renderOrder = 20; } });
  const p0 = new THREE.Vector3(0.2, -0.75, -0.55), p1 = new THREE.Vector3(0.13, -0.12, -0.5);
  const g = fpArm;
  anim(1600, (k) => { const s = k < 0.2 ? ease(k / 0.2) : k > 0.8 ? 1 - ease((k - 0.8) / 0.2) : 1; g.position.lerpVectors(p0, p1, s); g.rotation.z = Math.sin(k * 26) * 0.05 * s; }, () => { removeObj(g); if (fpArm === g) fpArm = null; });
}
function popText(P, text) {
  const t = canvasTex(256, 96, (g, w, h) => { g.fillStyle = 'rgba(20,14,10,.85)'; rr(g, 4, 4, w - 8, h - 8, 30); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(text, w / 2, 64); });
  const s = spriteOf(t); s.scale.set(0.42, 0.158, 1); s.renderOrder = 13; s.position.y = -0.3; P.anchor.add(s);
  anim(1500, (k) => { s.position.y = -0.3 + k * 0.15; s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; }, () => removeObj(s));
}
export function gaze(pid, y, p) { const P = players.get(pid); if (P) P.gaze = { y, p }; }
export function emote(x) {
  if (!renderer || !mounted) return;
  const pos = headPos(x.pid); if (!pos) return;
  const s = emojiSprite(x.e, 0.22); s.position.copy(pos).add(new THREE.Vector3(0, 0.32, 0)); scene.add(s);
  const y0 = s.position.y;
  anim(1800, (k) => { s.position.y = y0 + k * 0.4; s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; }, () => removeObj(s));
}
export function say(m) {
  if (!renderer || !mounted) return;
  const P = players.get(m.pid); if (!P) return;
  if (P.bubble) removeObj(P.bubble);
  P.bubble = bubbleSprite(m.text); P.bubble.position.y = 0.3; P.anchor.add(P.bubble);
  P.bubbleUntil = performance.now() + 5000;
}

// ---------- aperçu du perso dans le salon ----------
let pv = null;
export function preview(el, look, role) {
  if (!pv || pv.el !== el) {
    stopPreview();
    const r = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffe0b8, 0x3a2414, 1.1));
    const dl = new THREE.DirectionalLight(0xffd29a, 2.2); dl.position.set(1.5, 3, 2.5); sc.add(dl);
    const rl = new THREE.DirectionalLight(0xff8cc0, 0.8); rl.position.set(-2, 2, -2); sc.add(rl);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 1.35, 3.1); cam.lookAt(0, 1.0, 0);
    pv = { r, sc, cam, el, c: null, key: '', raf: 0, t: 0 };
  }
  const key = JSON.stringify(look) + role;
  if (key !== pv.key) {
    if (pv.c) removeObj(pv.c.root);
    pv.c = buildChar(look, role, 1234, { table: false }); setPose(pv.c, 'hold', true); setFan(pv.c, 8);
    pv.sc.add(pv.c.root); pv.key = key;
  }
  if (!pv.raf) {
    const tick = () => {
      pv.raf = requestAnimationFrame(tick);
      const w = pv.el.clientWidth, h = pv.el.clientHeight;
      if (!w || !h || document.hidden) return;
      if (pv.el.width !== Math.round(w * pv.r.getPixelRatio())) { pv.r.setSize(w, h, false); pv.cam.aspect = w / h; pv.cam.updateProjectionMatrix(); }
      pv.t += 0.016;
      pv.c.root.rotation.y = Math.sin(pv.t * 0.6) * 0.6;
      pv.c.head.rotation.y = Math.sin(pv.t * 0.9) * 0.3;
      pv.c.upper.position.y = pv.c.hipY + Math.sin(pv.t * 1.6) * 0.005;
      blink(pv.c, performance.now());
      const now = performance.now();
      for (let i = anims.length - 1; i >= 0; i--) { if (!mounted) { const a = anims[i]; const kk = (now - a.t0) / a.dur; if (kk < 0) continue; a.step(Math.min(1, kk)); if (kk >= 1) { anims.splice(i, 1); a.end && a.end(); } } }
      pv.r.render(pv.sc, pv.cam);
    };
    tick();
  }
}
export function stopPreview() { if (pv && pv.raf) { cancelAnimationFrame(pv.raf); pv.raf = 0; } }
