// Vue 3D « bar entre potes » pour le Président — Three.js
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R', 'A', '2', '★'];
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const ROLE_ICON = { 'Roi': '🫅', 'Prince': '🤴', 'Cardinal': '🧑‍⚖️', 'Évêque': '🧙‍♂️', 'Prêtre': '😇', 'Moine': '🧘', 'Gueux': '🧎', 'Lépreux': '🧟', 'Neutre': '😐' };
const ITEM_EMOJI = { tomato: '🍅', coins: '🪙', baguette: '🥖', fish: '🐟', egg: '🥚', sock: '🧦', banana: '🍌' };

const TABLE_R = 1.15, SEAT_R = 1.62, TABLE_Y = 0.78, HEAD_Y = 1.42;

let renderer = null, scene, camera, canvas, mounted = false, raf = 0, clock;
let players = new Map();   // id -> perso
let pile, pileKey = '', pileCount = 0, lastRound = -1;
let meId = null, lastS = null;
let yaw = 0, pitch = -0.24, drag = null;
const anims = [];          // { t0, dur, step(k), end() }
let lamp, spot, neonMat, neonLight;
const texCache = new Map();

// ---------- utilitaires ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function hash(str) { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
function mat(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o }); }
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function anim(dur, step, end) { anims.push({ t0: performance.now(), dur, step, end }); }
const ease = (k) => 1 - Math.pow(1 - k, 3);

// ---------- textures ----------
function woodTex(base, rep) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const r = rng(7);
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(0,0,0,${0.05 + r() * 0.12})`; g.lineWidth = 1 + r() * 3; g.beginPath(); const y = r() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + r() * 10 - 5, w * 0.6, y + r() * 10 - 5, w, y + r() * 6 - 3); g.stroke(); }
    for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, (i * h) / 4, w, 2); }
  }, rep);
}
function feltTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w / 2);
    grd.addColorStop(0, '#2f7a50'); grd.addColorStop(1, '#174a30');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.08})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = 'rgba(226,184,74,.55)'; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(226,184,74,.35)'; g.font = 'bold 34px Georgia'; g.textAlign = 'center'; g.fillText('PRÉSIDENT', 0, 12); g.restore();
  });
}
function brickTex() {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#3a2418'; g.fillRect(0, 0, w, h);
    const r = rng(11);
    for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < w; x += 64) {
      const c = 90 + r() * 40; g.fillStyle = `rgb(${c},${c * 0.5},${c * 0.35})`; g.fillRect(x + 2, y + 2, 60, 28);
    }
  }, [4, 2]);
}
function cardTex(c) {
  const key = 'c' + c.id;
  if (texCache.has(key)) return texCache.get(key);
  const t = canvasTex(160, 230, (g, w, h) => {
    g.fillStyle = '#fbf8f1'; rr(g, 2, 2, w - 4, h - 4, 14); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 3; g.stroke();
    if (c.r === 13) {
      g.fillStyle = '#e2b84a'; g.font = '90px serif'; g.textAlign = 'center'; g.fillText('★', w / 2, h / 2 + 20);
      g.fillStyle = '#6b21a8'; g.font = 'bold 26px sans-serif'; g.fillText('JOKER', w / 2, h - 30);
    } else {
      const red = c.s === 'H' || c.s === 'D';
      g.fillStyle = red ? '#c8283c' : '#1b1b1b';
      g.font = 'bold 44px sans-serif'; g.textAlign = 'left'; g.fillText(LABELS[c.r], 12, 50);
      g.font = '36px serif'; g.fillText(SUIT[c.s], 14, 90);
      g.font = '96px serif'; g.textAlign = 'center'; g.fillText(SUIT[c.s], w / 2, h / 2 + 50);
    }
  });
  texCache.set(key, t); return t;
}
function backTex() {
  if (texCache.has('back')) return texCache.get('back');
  const t = canvasTex(160, 230, (g, w, h) => {
    g.fillStyle = '#fbf8f1'; rr(g, 2, 2, w - 4, h - 4, 14); g.fill();
    g.fillStyle = '#8a2433'; rr(g, 12, 12, w - 24, h - 24, 10); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 3;
    for (let i = -h; i < w; i += 16) { g.beginPath(); g.moveTo(i, 12); g.lineTo(i + h, h); g.stroke(); }
  });
  texCache.set('back', t); return t;
}
const CARD_GEO = new THREE.PlaneGeometry(0.16, 0.23);
const PILE_SCALE = 1.75;
function cardMesh(c, faceUp = true) {
  const m = new THREE.Mesh(CARD_GEO, new THREE.MeshStandardMaterial({ map: faceUp ? cardTex(c) : backTex(), roughness: 0.6, side: THREE.DoubleSide }));
  m.castShadow = true; m.receiveShadow = true; return m;
}

// ---------- étiquettes (nom au-dessus de la tête, bulles) ----------
function labelSprite(lines, opts = {}) {
  const t = canvasTex(512, 150, (g, w, h) => {
    g.fillStyle = opts.turn ? 'rgba(226,184,74,.92)' : 'rgba(10,20,14,.78)'; rr(g, 6, 6, w - 12, h - 12, 26); g.fill();
    if (opts.turn) { g.strokeStyle = '#fff3c4'; g.lineWidth = 5; g.stroke(); }
    g.textAlign = 'center';
    g.fillStyle = opts.turn ? '#2a1d00' : '#ffffff'; g.font = 'bold 50px system-ui, sans-serif'; g.fillText(lines[0], w / 2, 62);
    g.fillStyle = opts.turn ? '#3d2b00' : '#f5d77e'; g.font = '36px system-ui, sans-serif'; g.fillText(lines[1] || '', w / 2, 116);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(0.9, 0.264, 1); s.renderOrder = 10; return s;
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
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(0.66, 0.66 * (h + 24) / 512, 1); s.renderOrder = 11; return s;
}
function emojiSprite(e, size = 0.18) {
  const key = 'e' + e;
  let t = texCache.get(key);
  if (!t) { t = canvasTex(128, 128, (g) => { g.font = '100px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 72); }); texCache.set(key, t); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(size, size, 1); s.renderOrder = 12; return s;
}

// ---------- le bar ----------
function buildBar() {
  scene.background = new THREE.Color(0x140d08);
  scene.fog = new THREE.Fog(0x140d08, 6, 14);
  scene.add(new THREE.HemisphereLight(0xffd9a8, 0x2a1a10, 0.55));

  // sol + murs + plafond
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0xffffff, { map: woodTex('#5a3a22', [6, 6]), roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const wallM = mat(0xffffff, { map: brickTex(), roughness: 1 });
  const panelM = mat(0xffffff, { map: woodTex('#3b2416', [3, 1]) });
  [[0, -5, 0], [0, 5, Math.PI], [-5, 0, Math.PI / 2], [5, 0, -Math.PI / 2]].forEach(([x, z, ry], i) => {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.4), wallM); w.position.set(x, 1.7, z); w.rotation.y = ry; scene.add(w);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.0), panelM); p.position.set(x * 0.998, 0.5, z * 0.998); p.rotation.y = ry; scene.add(p);
  });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0x1a120c)); ceil.rotation.x = Math.PI / 2; ceil.position.y = 3.4; scene.add(ceil);

  // comptoir + étagères + bouteilles
  const counter = new THREE.Mesh(new THREE.BoxGeometry(5, 1.05, 0.7), mat(0xffffff, { map: woodTex('#6b4226', [2, 1]) }));
  counter.position.set(0, 0.525, -4.2); counter.castShadow = counter.receiveShadow = true; scene.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.06, 0.8), mat(0x2a1a10, { roughness: 0.4 })); top.position.set(0, 1.08, -4.2); scene.add(top);
  const r = rng(42);
  for (let s = 0; s < 2; s++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.05, 0.3), mat(0x4a2e1c)); shelf.position.set(0, 1.6 + s * 0.55, -4.85); scene.add(shelf);
    for (let i = 0; i < 16; i++) {
      const col = [0x2e7d32, 0x8d2f1c, 0xc9a227, 0x1e4e8c, 0x6d3b8a, 0xd98a3a][Math.floor(r() * 6)];
      const bm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85, emissive: col, emissiveIntensity: 0.25 });
      const hgt = 0.22 + r() * 0.14;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, hgt, 10), bm); b.position.set(-2.1 + i * 0.28 + r() * 0.05, 1.63 + s * 0.55 + hgt / 2, -4.85); scene.add(b);
      const n = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.08, 8), bm); n.position.set(b.position.x, b.position.y + hgt / 2 + 0.04, -4.85); scene.add(n);
    }
  }
  // tabourets de bar
  for (let i = 0; i < 4; i++) {
    const st = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16), mat(0x7a1f2b)); seat.position.y = 0.75; st.add(seat);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.75, 8), mat(0x888888, { metalness: 0.8, roughness: 0.3 })); leg.position.y = 0.37; st.add(leg);
    st.position.set(-1.8 + i * 1.2, 0, -3.5); scene.add(st);
  }

  // enseigne néon
  const neonTex = canvasTex(1024, 256, (g, w, h) => {
    g.shadowColor = '#ff5fa2'; g.shadowBlur = 40; g.strokeStyle = '#ff8cc0'; g.lineWidth = 6;
    g.font = 'italic bold 140px Georgia'; g.textAlign = 'center'; g.strokeText('Le Président', w / 2, 170);
    g.shadowBlur = 20; g.fillStyle = '#ffe3f1'; g.fillText('Le Président', w / 2, 170);
  });
  neonMat = new THREE.MeshBasicMaterial({ map: neonTex, transparent: true, toneMapped: false });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.75), neonMat); neon.position.set(0, 2.75, -4.95); scene.add(neon);
  neonLight = new THREE.PointLight(0xff5fa2, 2.2, 6, 2); neonLight.position.set(0, 2.6, -4.4); scene.add(neonLight);

  // guirlande lumineuse
  const bulbM = new THREE.MeshBasicMaterial({ color: 0xffd28a, toneMapped: false });
  for (const [x1, z1, x2, z2] of [[-4.9, -4.9, 4.9, -4.9], [-4.9, -4.9, -4.9, 4.9], [4.9, -4.9, 4.9, 4.9]]) {
    for (let i = 0; i <= 18; i++) {
      const k = i / 18, x = x1 + (x2 - x1) * k, z = z1 + (z2 - z1) * k, y = 3.15 - Math.sin(k * Math.PI * 3) ** 2 * 0.25;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), bulbM); bulb.position.set(x * 0.98, y, z * 0.98); scene.add(bulb);
    }
  }
  const warm1 = new THREE.PointLight(0xffb36b, 1.4, 7, 2); warm1.position.set(-3.5, 2.6, 2); scene.add(warm1);
  const warm2 = new THREE.PointLight(0xffb36b, 1.4, 7, 2); warm2.position.set(3.5, 2.6, 2); scene.add(warm2);

  // plantes
  for (const [x, z] of [[-4.3, 4.3], [4.3, 4.3], [-4.3, -3.2], [4.3, -3.2]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.4, 14), mat(0x8a4b2a)); pot.position.set(x, 0.2, z); scene.add(pot);
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mat(0x2f6b3a)); leaf.scale.set(0.5, 1.4, 0.5);
      leaf.position.set(x + Math.cos(i) * 0.12, 0.65 + (i % 3) * 0.12, z + Math.sin(i) * 0.12); leaf.rotation.z = Math.cos(i * 2) * 0.6; scene.add(leaf);
    }
  }
  // juke-box
  const jb = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, 0.5), mat(0x7a1f2b, { roughness: 0.4 })); body.position.y = 0.7; jb.add(body);
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 20, 1, false, 0, Math.PI), mat(0xd98a3a, { emissive: 0xffa94d, emissiveIntensity: 0.7 })); arch.rotation.z = Math.PI / 2; arch.rotation.y = Math.PI / 2; arch.position.y = 1.4; jb.add(arch);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.5), new THREE.MeshBasicMaterial({ color: 0x66e0ff, toneMapped: false, transparent: true, opacity: 0.8 })); glow.position.set(0, 0.85, 0.26); jb.add(glow);
  jb.position.set(4.2, 0, 0.5); jb.rotation.y = -Math.PI / 2; scene.add(jb);
  const jl = new THREE.PointLight(0x66e0ff, 1.2, 4, 2); jl.position.set(3.8, 1.1, 0.5); scene.add(jl);

  // table ronde
  const tbl = new THREE.Group();
  const topM = [mat(0xffffff, { map: woodTex('#5b3420') }), mat(0xffffff, { map: feltTex(), roughness: 1 }), mat(0x2a1a10)];
  const ttop = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.06, 48), topM); ttop.position.y = TABLE_Y - 0.03; ttop.receiveShadow = true; tbl.add(ttop);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 0.06, 10, 48), mat(0xffffff, { map: woodTex('#6b3d22'), roughness: 0.5 })); rim.rotation.x = Math.PI / 2; rim.position.y = TABLE_Y; rim.castShadow = true; tbl.add(rim);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, TABLE_Y, 16), mat(0x2a1a10)); leg.position.y = TABLE_Y / 2; tbl.add(leg);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.05, 24), mat(0x2a1a10)); base.position.y = 0.025; tbl.add(base);
  scene.add(tbl);

  // suspension au-dessus de la table
  lamp = new THREE.Group(); lamp.position.set(0, 3.4, 0);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.1, 6), mat(0x111111)); cord.position.y = -0.55; lamp.add(cord);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.3, 24, 1, true), mat(0x1f3b2c, { side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 })); shade.position.y = -1.2; lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe2b0, toneMapped: false })); bulb.position.y = -1.3; lamp.add(bulb);
  scene.add(lamp);
  spot = new THREE.SpotLight(0xffd29a, 26, 6, 0.95, 0.55, 1.6); spot.position.set(0, 2.15, 0);
  spot.target.position.set(0, 0, 0); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0005;
  scene.add(spot); scene.add(spot.target);
}

// ---------- personnages ----------
const SKINS = [0xf1c9a5, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const HAIRS = [0x2b1b12, 0x5a3a22, 0xd9b26f, 0x111111, 0x8a3b1c, 0x777777];
const SHIRTS = [0x3b6ea8, 0x2f8f5b, 0xb5523b, 0x6d4c9e, 0xc79a2b, 0x2d6d73, 0x9e3d6b];

function buildChar(role, seed) {
  const r = rng(seed);
  const g = new THREE.Group();
  const skinC = role === 'Lépreux' ? 0x9fb38a : SKINS[Math.floor(r() * SKINS.length)];
  const hairC = HAIRS[Math.floor(r() * HAIRS.length)];
  let shirtC = SHIRTS[Math.floor(r() * SHIRTS.length)];
  if (role === 'Roi') shirtC = 0x8e1b2a; else if (role === 'Prince') shirtC = 0x2b4f9e;
  else if (role === 'Cardinal') shirtC = 0xb01c2e; else if (role === 'Évêque') shirtC = 0x5b2a86;
  else if (role === 'Prêtre') shirtC = 0x1a1a1a; else if (role === 'Moine') shirtC = 0x6b4a2b;
  else if (role === 'Gueux') shirtC = 0x7a5a3a; else if (role === 'Lépreux') shirtC = 0x6f6a5e;
  const skin = mat(skinC), shirt = mat(shirtC), hair = mat(hairC), dark = mat(0x1b1b1b);

  // chaise
  const chair = new THREE.Group();
  const cs = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.45), mat(0x4a2e1c)); cs.position.set(0, 0.5, -0.05); chair.add(cs);
  const cb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), mat(0x4a2e1c)); cb.position.set(0, 0.82, -0.27); chair.add(cb);
  for (const [x, z] of [[-0.21, 0.13], [0.21, 0.13], [-0.21, -0.23], [0.21, -0.23]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), mat(0x3a2416)); l.position.set(x, 0.25, z); chair.add(l); }
  chair.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.add(chair);

  // corps
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.3, 6, 14), shirt); torso.position.y = 0.98; torso.scale.set(1.05, 1, 0.78); g.add(torso);
  const legs = new THREE.Group();
  for (const s of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.3, 4, 8), mat(0x2d2d3a)); thigh.rotation.x = Math.PI / 2; thigh.position.set(s * 0.1, 0.6, 0.15); legs.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.35, 4, 8), mat(0x2d2d3a)); shin.position.set(s * 0.1, 0.32, 0.32); legs.add(shin);
  }
  g.add(legs);

  // tête
  const head = new THREE.Group(); head.position.y = HEAD_Y;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.165, 24, 18), skin); head.add(skull);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), mat(0xffffff, { roughness: 0.3 })); eye.position.set(s * 0.058, 0.025, 0.138); head.add(eye);
    const pup = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), dark); pup.position.set(s * 0.058, 0.025, 0.166); head.add(pup);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.012), hair); brow.position.set(s * 0.058, 0.075, 0.15); brow.rotation.z = s * (role === 'Gueux' || role === 'Lépreux' ? 0.25 : -0.1); head.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), skin); ear.position.set(s * 0.162, 0, 0); ear.scale.set(0.6, 1, 1); head.add(ear);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), skin); nose.position.set(0, -0.015, 0.165); nose.scale.set(1, 1, 1.3); head.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.01, 0.01), mat(0x5a2a2a)); mouth.position.set(0, -0.075, 0.148); head.add(mouth);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.172, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2.1), hair);
  if (role !== 'Lépreux' && role !== 'Moine') { hairCap.position.y = 0.012; hairCap.rotation.x = -0.25; head.add(hairCap); }
  if (r() < 0.35 && !['Prince', 'Moine', 'Lépreux'].includes(role)) { // barbe
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), role === 'Roi' ? mat(0xdedede) : hair);
    beard.position.set(0, -0.05, 0.06); beard.scale.set(1.1, 1, 0.9); head.add(beard);
  }
  g.add(head);

  // tenue / accessoires selon le rôle
  const gold = mat(0xe2b84a, { metalness: 0.9, roughness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.4 });
  if (role === 'Roi') {
    const crown = new THREE.Group(); crown.position.y = 0.17;
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.125, 0.08, 16, 1, true), gold));
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 6), gold); const a = (i / 6) * Math.PI * 2; sp.position.set(Math.cos(a) * 0.115, 0.075, Math.sin(a) * 0.115); crown.add(sp); }
    for (let i = 0; i < 3; i++) { const j = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), mat(0xc8283c, { emissive: 0x550000 })); const a = (i / 3) * Math.PI * 2 + 1.57; j.position.set(Math.cos(a) * 0.125, 0, Math.sin(a) * 0.125); crown.add(j); }
    head.add(crown);
    const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.36, 0.7, 20, 1, true, Math.PI * 0.55, Math.PI * 0.9), mat(0xb01c2e, { side: THREE.DoubleSide })); cape.position.y = 0.95; cape.rotation.y = Math.PI; g.add(cape);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 8, 20), mat(0xf5f0e6)); collar.rotation.x = Math.PI / 2; collar.position.y = 1.22; g.add(collar);
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 6, 20), gold); chain.position.set(0, 1.1, 0.13); chain.rotation.x = 0.3; g.add(chain);
  } else if (role === 'Prince') {
    const tiara = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.015, 8, 20), mat(0xd8d8e0, { metalness: 0.9, roughness: 0.2 })); tiara.rotation.x = Math.PI / 2 - 0.25; tiara.position.y = 0.11; head.add(tiara);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), mat(0x3aa0ff, { emissive: 0x1050aa })); gem.position.set(0, 0.13, 0.14); head.add(gem);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 8, 20), mat(0xf5f0e6)); collar.rotation.x = Math.PI / 2; collar.position.y = 1.22; g.add(collar);
  } else if (role === 'Cardinal') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xb01c2e)); cap.position.y = 0.12; head.add(cap);
  } else if (role === 'Évêque') {
    const mitre = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 4), mat(0xf5f0e6)); mitre.position.y = 0.26; mitre.rotation.y = Math.PI / 4; mitre.scale.z = 0.6; head.add(mitre);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.01), gold); band.position.set(0, 0.25, 0.06); head.add(band);
  } else if (role === 'Prêtre') {
    const col = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 20), mat(0xffffff)); col.rotation.x = Math.PI / 2; col.position.y = 1.24; g.add(col);
  } else if (role === 'Moine') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), mat(0x5a3d22, { side: THREE.DoubleSide })); hood.position.set(0, 0.02, -0.03); hood.rotation.x = -0.5; head.add(hood);
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 6, 20), mat(0xd9c38a)); rope.rotation.x = Math.PI / 2; rope.position.y = 0.82; g.add(rope);
  } else if (role === 'Gueux') {
    for (let i = 0; i < 4; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.01), mat([0x4a6b3a, 0x8a6a3a, 0x3a3a5a, 0x6b2a2a][i])); p.position.set((r() - 0.5) * 0.25, 0.85 + r() * 0.3, 0.16); p.rotation.z = r(); g.add(p); }
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.24, 0.1, 14), mat(0xc9a95a)); hat.position.y = 0.17; hat.rotation.z = 0.15; head.add(hat);
    const stub = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(0x3a3028, { transparent: true, opacity: 0.45 })); stub.position.set(0, -0.04, 0.05); head.add(stub);
  } else if (role === 'Lépreux') {
    const bandM = mat(0xefe9d8);
    const b1 = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.03, 8, 24), bandM); b1.rotation.x = Math.PI / 2 - 0.2; b1.position.y = 0.06; head.add(b1);
    const b2 = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 24), bandM); b2.rotation.y = Math.PI / 2; b2.rotation.x = 0.5; head.add(b2);
    for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), mat(0x6b7d4a)); const a = r() * 6.28; sp.position.set(Math.cos(a) * 0.15, (r() - 0.5) * 0.15, Math.abs(Math.sin(a)) * 0.15); head.add(sp); }
  } else if (r() < 0.5) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.3), mat(SHIRTS[Math.floor(r() * SHIRTS.length)])); cap.position.y = 0.02; head.add(cap);
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), cap.material); visor.position.set(0, 0.06, 0.12); head.add(visor);
  }

  // bras (pivot à l'épaule, mains posées sur la table)
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.25, 1.18, 0.02);
    const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.42, 4, 10), shirt); up.position.y = -0.27; pivot.add(up);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), skin); hand.position.y = -0.55; pivot.add(hand);
    pivot.rotation.x = -0.95; pivot.rotation.z = s * 0.12;
    g.add(pivot); arms.push(pivot);
  }

  // éventail de cartes (dos visibles par les autres)
  const fan = new THREE.Group(); fan.position.set(0.02, 1.0, 0.34); fan.rotation.x = -0.35; g.add(fan);

  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, head, torso, arms, fan };
}

// ---------- montage ----------
export function mount() {
  if (mounted) return;
  mounted = true;
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    canvas = renderer.domElement; canvas.id = 'c3d';
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(62, 1, 0.05, 40); camera.rotation.order = 'YXZ';
    clock = new THREE.Clock();
    buildBar();
    pile = new THREE.Group(); pile.position.y = TABLE_Y + 0.004; scene.add(pile);
    bindLook();
  }
  const game = document.getElementById('game');
  document.body.insertBefore(canvas, game);
  window.addEventListener('resize', resize); resize();
  loop();
}
export function unmount() {
  if (!mounted) return;
  mounted = false; cancelAnimationFrame(raf);
  window.removeEventListener('resize', resize);
  if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
}
function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  camera.aspect = w / h; camera.fov = w < h ? 72 : 60; camera.updateProjectionMatrix();
}
function bindLook() {
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw, pitch }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    yaw = Math.max(-2.2, Math.min(2.2, drag.yaw + (e.clientX - drag.x) * 0.006));
    pitch = Math.max(-1.0, Math.min(0.45, drag.pitch + (e.clientY - drag.y) * 0.005));
  });
  const up = () => { drag = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('dblclick', recenter);
}
export function recenter() {
  const y0 = yaw, p0 = pitch;
  anim(400, (k) => { yaw = y0 * (1 - ease(k)); pitch = p0 + (-0.24 - p0) * ease(k); });
}

// ---------- boucle ----------
function loop() {
  raf = requestAnimationFrame(loop);
  if (document.hidden) return;
  frame();
}
export function frame() {
  if (!renderer) return;
  const t = clock.getElapsedTime();
  const now = performance.now();
  for (let i = anims.length - 1; i >= 0; i--) {
    const a = anims[i]; const k = Math.min(1, (now - a.t0) / a.dur);
    if (k >= 0) a.step(k);
    if (k >= 1) { anims.splice(i, 1); a.end && a.end(); }
  }
  // ambiance : lampe qui se balance, néon qui vacille
  if (lamp) { lamp.rotation.z = Math.sin(t * 0.7) * 0.025; lamp.rotation.x = Math.cos(t * 0.5) * 0.02; }
  if (neonLight) { const f = Math.random() < 0.01 ? 0.3 : 1; neonLight.intensity = 2.2 * f; neonMat.opacity = 0.75 + 0.25 * f; }
  // persos : respiration, tête vers le joueur dont c'est le tour
  const turnP = lastS && players.get(lastS.turn);
  players.forEach((p, id) => {
    p.c.torso.scale.y = 1 + Math.sin(t * 1.6 + p.phase) * 0.015;
    let look = Math.sin(t * 0.4 + p.phase) * 0.15;
    if (turnP && turnP !== p) {
      const v = new THREE.Vector3(); turnP.c.head.getWorldPosition(v); p.c.group.worldToLocal(v);
      look = Math.atan2(v.x, v.z) * 0.6;
    }
    p.c.head.rotation.y += (Math.max(-1, Math.min(1, look)) - p.c.head.rotation.y) * 0.06;
    if (p.ring) { p.ring.visible = !!(lastS && lastS.turn === id && lastS.phase === 'playing'); p.ring.material.opacity = 0.55 + Math.sin(t * 5) * 0.3; }
    if (p.bubble && now > p.bubbleUntil) { p.bubble.material.opacity -= 0.04; if (p.bubble.material.opacity <= 0) { p.anchor.remove(p.bubble); p.bubble = null; } }
  });
  camera.rotation.set(pitch, yaw, 0);
  renderer.render(scene, camera);
}

// ---------- état du jeu -> scène ----------
function seatAngle(k, N, i0) { return ((k - i0) / N) * Math.PI * 2; }

export function update(S) {
  if (!renderer || !S || !S.me) return;
  lastS = S; meId = S.me.id;
  const N = S.players.length, i0 = Math.max(0, S.players.findIndex((p) => p.id === meId));
  // caméra : à ma place, les yeux à hauteur de tête
  camera.position.set(0, 1.5, SEAT_R + 0.32);

  const seen = new Set();
  S.players.forEach((p, k) => {
    seen.add(p.id);
    if (p.id === meId) return;
    const role = p.role || 'Neutre';
    const ang = seatAngle(k, N, i0);
    let P = players.get(p.id);
    const outfit = role + '|' + p.name;
    if (!P || P.outfit !== outfit) {
      if (P) scene.remove(P.root);
      const c = buildChar(role, hash(p.id + p.name));
      const root = new THREE.Group(); root.add(c.group);
      const anchor = new THREE.Group(); anchor.position.y = 1.86; root.add(anchor);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffd46b, transparent: true, opacity: 0.8, toneMapped: false }));
      ring.rotation.x = Math.PI / 2; ring.position.set(0, TABLE_Y + 0.008, SEAT_R - TABLE_R + 0.35); ring.visible = false;
      root.add(ring);
      scene.add(root);
      P = { root, c, anchor, ring, outfit, phase: Math.random() * 6, label: null, labelKey: '', fanN: -1, bubble: null, bubbleUntil: 0 };
      players.set(p.id, P);
    }
    // placement autour de la table, face au centre
    P.root.position.set(Math.sin(ang) * SEAT_R, 0, Math.cos(ang) * SEAT_R);
    P.root.rotation.y = ang + Math.PI;
    // étiquette : nom + rôle + cartes
    let st = `${p.count} carte${p.count > 1 ? 's' : ''}`;
    if (p.spec) st = 'prochaine manche'; else if (p.doomed) st = '🧟 condamné'; else if (p.bad) st = 'fini sur un 2';
    else if (p.place) st = `${p.place}${p.place === 1 ? 'er' : 'e'} 🎉`; else if (S.phase === 'playing' && p.out) st += ' · passe';
    const line2 = `${p.role ? (ROLE_ICON[p.role] || '') + ' ' + p.role + ' · ' : ''}${st}`;
    const turn = S.turn === p.id && S.phase === 'playing';
    const key = p.name + '|' + line2 + '|' + turn + '|' + p.connected;
    if (key !== P.labelKey) {
      if (P.label) P.anchor.remove(P.label);
      P.label = labelSprite([(p.connected ? '' : '💤 ') + p.name, line2], { turn });
      P.anchor.add(P.label); P.labelKey = key;
    }
    // éventail de cartes dans les mains
    const fanN = Math.min(p.count, 10);
    if (fanN !== P.fanN) {
      P.c.fan.clear();
      for (let i = 0; i < fanN; i++) {
        const m = cardMesh(null, false); m.scale.setScalar(0.8);
        const a = (i - (fanN - 1) / 2) * 0.13;
        m.position.set(Math.sin(a) * 0.12, Math.cos(a) * 0.12 - 0.12, -i * 0.002); m.rotation.z = -a;
        P.c.fan.add(m);
      }
      P.fanN = fanN;
    }
  });
  // joueurs partis
  for (const [id, P] of players) if (!seen.has(id) || id === meId) { scene.remove(P.root); players.delete(id); }

  updatePile(S, N, i0);
}

function playOrigin(pid) {
  if (pid === meId) return new THREE.Vector3(0, 1.05, SEAT_R - 0.25);
  const P = players.get(pid);
  if (!P) return new THREE.Vector3(0, 1.2, 0);
  const v = new THREE.Vector3(0, 1.05, 0.3); P.c.group.localToWorld(v); return v;
}
function reachArm(pid) {
  const P = players.get(pid); if (!P) return;
  const arm = P.c.arms[1];
  anim(420, (k) => { const s = Math.sin(k * Math.PI); arm.rotation.x = -0.95 - s * 0.55; arm.rotation.z = 0.12 - s * 0.25; });
}
function updatePile(S, N, i0) {
  const plays = S.trick.plays || [];
  const key = S.round + ':' + plays.map((p) => p.cards.map((c) => c.id).join(',')).join('|');
  if (key === pileKey) return;
  const prevCount = pileCount;
  // pli ramassé : les cartes glissent vers le gagnant puis disparaissent
  if (!plays.length && prevCount && S.round === lastRound && pile.children.length) {
    const old = pile.children.slice();
    let target = new THREE.Vector3(0, 0, 0);
    const w = S.lastTrick && S.players.find((p) => p.name === S.lastTrick.winner);
    if (w) { const k = S.players.indexOf(w); const a = seatAngle(k, N, i0); target = new THREE.Vector3(Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9); }
    old.forEach((m) => { const p0 = m.position.clone(); anim(450, (k) => { m.position.lerpVectors(p0, new THREE.Vector3(target.x, p0.y, target.z), ease(k)); m.material.opacity = 1 - k; m.material.transparent = true; }, () => pile.remove(m)); });
  } else {
    pile.clear();
  }
  // on reconstruit la pile (6 derniers coups)
  const shown = plays.slice(-6);
  shown.forEach((pl, j) => {
    const isNew = j === shown.length - 1 && plays.length > prevCount && S.round === lastRound;
    const r = rng(hash(pl.cards.map((c) => c.id).join()));
    const d = shown.length - 1 - j;
    const baseX = -d * 0.06 + (r() - 0.5) * 0.06, baseZ = -d * 0.05 + (r() - 0.5) * 0.04, rot = (r() - 0.5) * 0.5;
    pl.cards.forEach((c, i) => {
      const m = cardMesh(c, true); m.scale.setScalar(PILE_SCALE);
      m.rotation.x = -Math.PI / 2; m.rotation.z = rot + (i - (pl.cards.length - 1) / 2) * 0.12;
      const final = new THREE.Vector3((baseX + (i - (pl.cards.length - 1) / 2) * 0.075) * PILE_SCALE, j * 0.003 + i * 0.001, baseZ * PILE_SCALE);
      m.position.copy(final);
      if (d > 0) m.material.color.setScalar(0.78);
      pile.add(m);
      if (isNew) {
        const from = playOrigin(pl.pid); from.y -= pile.position.y;
        m.position.copy(from); m.visible = false;
        anim(340, (k) => { m.visible = true; const e = ease(k); m.position.lerpVectors(from, final, e); m.position.y += Math.sin(k * Math.PI) * 0.25; }, () => m.position.copy(final));
      }
    });
    if (isNew && pl.pid !== meId) reachArm(pl.pid);
  });
  pileKey = key; pileCount = plays.length; lastRound = S.round;
}

// ---------- effets : projectiles, réactions, bulles ----------
function headPos(pid) {
  if (pid === meId) { const v = new THREE.Vector3(0, -0.15, -0.35); camera.localToWorld(v); return v; }
  const P = players.get(pid); if (!P) return null;
  const v = new THREE.Vector3(); P.c.head.getWorldPosition(v); return v;
}
export function throwFx(x) {
  if (!renderer) return;
  const a = headPos(x.from), b = headPos(x.to); if (!a || !b) return;
  const e = ITEM_EMOJI[x.item] || '❓', n = x.item === 'coins' ? 8 : 1;
  for (let i = 0; i < n; i++) {
    const s = emojiSprite(e, 0.16); s.position.copy(a); scene.add(s);
    const jit = new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.25);
    const end = b.clone().add(n > 1 ? jit : new THREE.Vector3());
    const lift = 0.6 + Math.random() * 0.3;
    anim(700, (k) => { if (k < 0) return; s.position.lerpVectors(a, end, k); s.position.y += Math.sin(k * Math.PI) * lift; s.material.rotation = k * 8; }, () => scene.remove(s));
    anims[anims.length - 1].t0 += i * 60;
  }
  setTimeout(() => {
    const burst = emojiSprite(x.item === 'tomato' ? '💥' : x.item === 'coins' ? '✨' : x.item === 'egg' ? '🍳' : '💫', 0.3);
    burst.position.copy(b); scene.add(burst);
    anim(900, (k) => { burst.scale.setScalar(0.3 + k * 0.25); burst.material.opacity = 1 - k; }, () => scene.remove(burst));
    const P = players.get(x.to);
    if (P) { const h = P.c.head; anim(450, (k) => { h.rotation.z = Math.sin(k * Math.PI * 6) * 0.25 * (1 - k); }, () => { h.rotation.z = 0; }); }
    if (x.item === 'tomato' && P) { // tache de tomate sur le visage pendant 3 s
      const splat = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), new THREE.MeshBasicMaterial({ color: 0xc8283c, transparent: true, opacity: 0.85 }));
      splat.position.set(0.03, 0.02, 0.168); P.c.head.add(splat);
      setTimeout(() => P.c.head.remove(splat), 3000);
    }
  }, 700 + (n - 1) * 60);
}
export function emote(x) {
  if (!renderer) return;
  const pos = headPos(x.pid); if (!pos) return;
  const s = emojiSprite(x.e, 0.22); s.position.copy(pos).add(new THREE.Vector3(0, 0.25, 0)); scene.add(s);
  const y0 = s.position.y;
  anim(1800, (k) => { s.position.y = y0 + k * 0.4; s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; }, () => scene.remove(s));
}
export function say(m) {
  if (!renderer) return;
  const P = players.get(m.pid); if (!P) return;
  if (P.bubble) P.anchor.remove(P.bubble);
  P.bubble = bubbleSprite(m.text); P.bubble.position.y = 0.26; P.anchor.add(P.bubble);
  P.bubbleUntil = performance.now() + 5000;
}
