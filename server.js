// Serveur Président — Node.js pur, aucune dépendance
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Game, GameError } = require('./game');

const PORT = process.env.PORT || 3000;
const rooms = new Map(); // code -> { game, clients:Set<{res, pid}> }

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s;
  do { s = Array.from({ length: 4 }, () => c[Math.floor(Math.random() * c.length)]).join(''); } while (rooms.has(s));
  return s;
}

function broadcast(room) {
  for (const cl of room.clients) {
    const g = room.game, me = g.byId(cl.pid);
    const rq = !me && g.requests.find((r) => r.id === cl.pid);
    cl.res.write(`data: ${JSON.stringify(rq ? g.requestView(rq) : g.view(me))}\n\n`);
  }
}

// Passe automatique quand le joueur dont c'est le tour n'a aucun coup possible
function scheduleAuto(room) {
  clearTimeout(room.autoT);
  const g = room.game;
  if (g.phase !== 'playing' || !g.turn || !g.trick.plays.length) return;
  const p = g.byId(g.turn);
  if (!p || g.hasLegalPlay(p)) return;
  const v = g.version;
  room.autoT = setTimeout(() => {
    if (g.version !== v || g.turn !== p.id) return;
    try { g.pass(p, true); } catch (e) { return; }
    g.version++;
    broadcast(room);
    scheduleAuto(room);
    scheduleBots(room);
  }, 1300);
}

// Les bots jouent tout seuls (avec un petit temps de réflexion)
const BOT_LINES = { cut: ['Carré ! 😎', 'Coupé, merci au revoir', 'Trop facile', 'Hop, on ferme !'], two: ['Et BIM le 2', 'Pas aujourd\'hui 😏', 'Ça coupe !'], done: ['Fini ! Bisous', 'Je vous attends au bar 🍻', 'GG les gueux'] };
function scheduleBots(room) {
  clearTimeout(room.botT);
  const g = room.game;
  let delay = 0, fn = null;
  if (g.phase === 'exchange') {
    const id = Object.keys(g.pending).find((k) => { const p = g.byId(k), v = g.pending[k]; return p && p.bot && !(v.wait && g.pending[v.wait]); });
    if (id) { delay = 1100; fn = () => { const p = g.byId(id); g.giveBack(p, g.botGive(p)); }; }
  } else if (g.phase === 'playing') {
    const cutter = g.players.find((x) => x.bot && g.cutOption(x));
    const p = g.byId(g.turn);
    if (cutter && Math.random() < 0.65) { delay = 700; fn = () => { g.play(cutter, g.cutOption(cutter), true); botSay(g, cutter, 'cut'); }; }
    else if (p && p.bot) {
      delay = 850 + Math.random() * 750 + (g.trick.plays.length ? 0 : 1600); // laisse le temps de voir le pli rangé
      fn = () => {
        const m = g.botMove(p);
        if (m.pass) g.pass(p);
        else {
          g.play(p, m.ids);
          const last = g.lastTrick && g.lastTrick.plays[g.lastTrick.plays.length - 1];
          if (!p.hand.length) botSay(g, p, 'done');
          else if (last && last.pid === p.id && g.lastTrick.reason === 'two') botSay(g, p, 'two');
        }
      };
    }
  }
  if (!fn) return;
  const v = g.version;
  room.botT = setTimeout(() => {
    if (g.version !== v) return;
    try { fn(); } catch (e) {
      // filet de sécurité : le bot ne doit jamais bloquer la partie
      const p = g.byId(g.turn);
      try { if (p && p.bot) { if (g.trick.plays.length) g.pass(p); else g.play(p, [p.hand[0].id]); } else return; } catch (e2) { return; }
    }
    g.version++;
    broadcast(room);
    scheduleAuto(room);
    scheduleBots(room);
  }, delay);
}
function botSay(g, p, kind) {
  if (Math.random() > 0.45) return;
  const L = BOT_LINES[kind];
  try { g.say(p, L[Math.floor(Math.random() * L.length)]); } catch (e) {}
}

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } });
  });
}

const INDEX = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public', 'index.html') : path.join(__dirname, 'index.html');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(INDEX).pipe(res);
  }

  if (req.method === 'GET' && url.pathname === '/table3d.js') {
    const f = [path.join(__dirname, 'public', 'table3d.js'), path.join(__dirname, 'table3d.js')].find((x) => fs.existsSync(x));
    if (f) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(f).pipe(res);
    }
  }

  if (req.method === 'GET' && url.pathname === '/events') {
    const room = rooms.get((url.searchParams.get('room') || '').toUpperCase());
    const tk = url.searchParams.get('token');
    const me = room && (room.game.byToken(tk) || room.game.reqByToken(tk));
    if (!me) return send(res, 404, { error: 'Partie introuvable' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const cl = { res, pid: me.id };
    room.clients.add(cl);
    me.connected++;
    broadcast(room);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ping);
      room.clients.delete(cl);
      const p = room.game.byId(me.id) || room.game.requests.find((r) => r.id === me.id);
      if (p) p.connected = Math.max(0, p.connected - 1);
      room.game.lastActivity = Date.now();
      broadcast(room);
    });
    return;
  }

  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    const body = await readBody(req);
    const action = url.pathname.slice(5);
    try {
      if (action === 'create') {
        const code = newCode();
        const room = { game: new Game(code), clients: new Set() };
        rooms.set(code, room);
        room.game.options.jokers = !!body.jokers;
        const p = room.game.addPlayer(body.name, body.look);
        return send(res, 200, { room: code, token: p.token });
      }
      const room = rooms.get(String(body.room || '').toUpperCase());
      if (!room) throw new GameError('Partie introuvable (vérifie le code)');
      const g = room.game;
      g.lastActivity = Date.now();
      if (action === 'join') {
        const { p, pending } = g.join(body.name, body.look);
        broadcast(room);
        return send(res, 200, { room: g.code, token: p.token, pending });
      }
      const rq = g.reqByToken(body.token);
      if (rq && action === 'leave') {
        g.requests = g.requests.filter((r) => r !== rq);
        broadcast(room);
        return send(res, 200, { ok: true });
      }
      const me = g.byToken(body.token);
      if (!me) throw new GameError('Session expirée, rejoins à nouveau');
      if (action === 'gaze') { // regard en direct : message léger, sans renvoyer tout l'état
        const gz = g.setGaze(me, body.y, body.p);
        const msg = `event: gaze\ndata: ${JSON.stringify({ pid: me.id, y: gz.y, p: gz.p })}\n\n`;
        for (const cl of room.clients) if (cl.pid !== me.id) cl.res.write(msg);
        return send(res, 200, { ok: true });
      }
      switch (action) {
        case 'start': g.start(me); break;
        case 'option': g.setOption(me, body.key, body.value); break;
        case 'play': g.play(me, body.cards); break;
        case 'pass': g.pass(me); break;
        case 'cut': g.play(me, body.cards, true); break;
        case 'emote': g.emote(me, body.e); break;
        case 'give': g.giveBack(me, body.cards); break;
        case 'auto': g.autoAct(me, body.target); break;
        case 'leave': g.removePlayer(me.id, me); break;
        case 'kick': if (!g.refuse(me, body.target)) g.removePlayer(body.target, me); break;
        case 'accept': g.accept(me, body.target); break;
        case 'chat': g.say(me, body.text); break;
        case 'throw': g.throwAt(me, body.item, body.target); break;
        case 'gesture': g.gesture(me, body.target); break;
        case 'look': g.setLook(me, body.look); break;
        case 'addbot': g.addBot(me); break;
        default: throw new GameError('Action inconnue');
      }
      const cosmetic = ['chat', 'throw', 'emote', 'gesture', 'look'].includes(action);
      if (!cosmetic) g.version++;
      broadcast(room);
      if (!cosmetic) { scheduleAuto(room); scheduleBots(room); }
      return send(res, 200, { ok: true });
    } catch (e) {
      if (e instanceof GameError) return send(res, 400, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Erreur serveur' });
    }
  }

  res.writeHead(404);
  res.end('404');
});

// Nettoyage des parties abandonnées (3 h sans activité ni joueur connecté)
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.clients.size && now - room.game.lastActivity > 3 * 3600 * 1000) rooms.delete(code);
  }
}, 10 * 60 * 1000);

server.listen(PORT, () => console.log(`Président en ligne sur http://localhost:${PORT}`));
