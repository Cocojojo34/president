// Moteur du jeu Président — règles de la bande à Joseph
'use strict';

const LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R', 'A', '2', 'Joker'];
const NAMES = ['3', '4', '5', '6', '7', '8', '9', '10', 'Valet', 'Dame', 'Roi', 'As', '2', 'Joker'];
const SUITS = ['S', 'H', 'D', 'C']; // pique, coeur, carreau, trèfle
const TWO = 12;
const JOKER = 13;
const COMBO = ['simple', 'double', 'triple', 'carré'];

function makeDeck(withJokers) {
  const deck = [];
  for (let r = 0; r < 13; r++) for (const s of SUITS) deck.push({ id: LABELS[r] + s, r, s });
  if (withJokers) {
    deck.push({ id: 'JK1', r: JOKER, s: 'X' });
    deck.push({ id: 'JK2', r: JOKER, s: 'X' });
  }
  return deck;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const sortHand = (h, rev = false) => h.sort((a, b) => (a.r === JOKER || b.r === JOKER || !rev ? a.r - b.r : b.r - a.r) || SUITS.indexOf(a.s) - SUITS.indexOf(b.s));

function rid(n = 8) {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}

function roleNames(n) {
  if (n < 3) return new Array(n).fill('Prêtre');
  const top = n >= 4 ? ['Roi', 'Prince'] : ['Roi'];
  const bottom = n >= 4 ? ['Gueux', 'Lépreux'] : ['Lépreux'];
  const CLERGE = [[], ['Prêtre'], ['Évêque', 'Prêtre'], ['Évêque', 'Prêtre', 'Moine'], ['Cardinal', 'Évêque', 'Prêtre', 'Moine']];
  return [...top, ...CLERGE[n - top.length - bottom.length], ...bottom];
}

class GameError extends Error {}

// Apparence choisie dans le salon : peau, cheveux, t-shirt, coiffure, barbe
const LOOK_MAX = { skin: 6, hair: 8, shirt: 10, style: 6 };
function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const o = {};
  for (const [k, n] of Object.entries(LOOK_MAX)) {
    const v = Number(l[k]);
    o[k] = Number.isInteger(v) && v >= 0 && v < n ? v : Math.floor(Math.random() * n);
  }
  o.beard = !!l.beard;
  return o;
}

class Game {
  constructor(code) {
    this.code = code;
    this.players = []; // ordre = ordre autour de la table
    this.phase = 'lobby'; // lobby | exchange | playing | results
    this.options = { jokers: false };
    this.log = [];
    this.round = 0;
    this.prevRanking = null;
    this.roles = {}; // id -> rôle (issu de la manche précédente)
    this.tally = {}; // id -> { pres, tdc }
    this.lastActivity = Date.now();
    this.emotes = [];
    this.announces = [];
    this.annSeq = 0;
    this.requests = []; // demandes pour rejoindre en cours de partie
    this.chat = [];
    this.throws = [];
    this.fxSeq = 0;
    this.version = 0;
    this.resetRoundState();
  }

  resetRoundState() {
    this.trick = { plays: [], out: new Set(), passed: new Set(), lastPlayer: null, forcedOff: false, trap: null };
    this.lastTrick = null;
    this.finished = [];
    this.bad = [];
    this.doomed = []; // ont joué sur la dernière carte du Roi
    this.revolution = false;
    this.turn = null;
    this.pending = {}; // id -> { to, n }
    this.received = {}; // id -> [cardIds] reçus lors de l'échange
    this.results = null;
  }

  // ---------- joueurs ----------
  byId(id) { return this.players.find((p) => p.id === id); }
  byToken(t) { return this.players.find((p) => p.token === t); }
  reqByToken(t) { return this.requests.find((r) => r.token === t); }
  name(id) { const p = this.byId(id); return p ? p.name : '?'; }

  addPlayer(name, look) {
    name = String(name || '').trim().slice(0, 16);
    if (!name) throw new GameError('Choisis un pseudo');
    if (this.phase === 'exchange' || this.phase === 'playing') throw new GameError('Partie en cours, attends la fin de la manche');
    if (this.players.length >= 8) throw new GameError('Table pleine (8 joueurs max)');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new GameError('Ce pseudo est déjà pris');
    const p = { id: rid(6), token: rid(24), name, hand: [], host: this.players.length === 0, connected: 0, look: cleanLook(look), gaze: null };
    this.players.push(p);
    this.tally[p.id] = { pres: 0, tdc: 0 };
    this.addLog(`${name} rejoint la table`);
    return p;
  }

  removePlayer(id, by) {
    const p = this.byId(id);
    if (!p) return;
    if (by && by.id !== id && !by.host) throw new GameError("Seul l'hôte peut exclure");
    const kicked = by && by.id !== id;
    if (this.phase === 'playing' && p.hand.length) {
      // sa main est défaussée et la partie continue sans lui
      const wasTurn = this.turn === id;
      const leading = !this.trick.plays.length;
      const nextLead = this.nextInSeat(id, this.active().filter((x) => x.id !== id));
      p.hand = [];
      if (this.trick.trap && this.trick.trap.target === id) this.trick.trap = null;
      if (wasTurn) {
        if (leading) this.turn = nextLead ? nextLead.id : null;
        else { this.trick.out.add(id); this.advance(id); }
      }
    }
    if (this.phase === 'exchange') {
      for (const [gid, v] of Object.entries(this.pending)) if (gid === id || v.to === id) delete this.pending[gid];
      p.hand = [];
    }
    if (this.starter === id) {
      const nx = this.nextInSeat(id, this.players.filter((x) => x.id !== id));
      this.starter = nx ? nx.id : null;
    }
    this.players = this.players.filter((x) => x.id !== id);
    this.finished = this.finished.filter((x) => x !== id);
    this.bad = this.bad.filter((x) => x !== id);
    this.doomed = this.doomed.filter((x) => x !== id);
    if (p.host && this.players.length) (this.players.find((x) => !x.bot) || this.players[0]).host = true;
    this.addLog(`${p.name} ${kicked ? 'a été exclu de la table' : 'quitte la table'}`);
    if (this.phase === 'exchange' && !Object.keys(this.pending).length) this.beginPlay();
    if (this.phase === 'playing') {
      if (this.checkGameOver()) return;
      const t = this.byId(this.turn);
      if (!t || !t.hand.length) { const a = this.active()[0]; this.turn = a ? a.id : null; }
    }
  }

  // Rejoindre : direct avant la 1re manche, sinon demande à valider par l'hôte
  join(name, look) {
    if (this.round === 0 && this.phase === 'lobby') return { p: this.addPlayer(name, look), pending: false };
    name = String(name || '').trim().slice(0, 16);
    if (!name) throw new GameError('Choisis un pseudo');
    if (this.players.length + this.requests.length >= 8) throw new GameError('Table pleine (8 joueurs max)');
    if ([...this.players, ...this.requests].some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new GameError('Ce pseudo est déjà pris');
    const r = { id: rid(6), token: rid(24), name, connected: 0, look: cleanLook(look) };
    this.requests.push(r);
    this.addLog(`${name} demande à rejoindre la table`);
    return { p: r, pending: true };
  }

  accept(by, reqId) {
    if (!by.host) throw new GameError("Seul l'hôte peut accepter");
    const r = this.requests.find((x) => x.id === reqId);
    if (!r) throw new GameError('Demande introuvable');
    if (this.players.length >= 8) throw new GameError('Table pleine (8 joueurs max)');
    this.requests = this.requests.filter((x) => x !== r);
    const inRound = this.phase === 'exchange' || this.phase === 'playing';
    this.players.push({ id: r.id, token: r.token, name: r.name, hand: [], host: false, connected: r.connected, spec: inRound, look: r.look || cleanLook(), gaze: null });
    this.tally[r.id] = { pres: 0, tdc: 0 };
    this.addLog(`${r.name} rejoint la table${inRound ? ' (jouera la prochaine manche en Neutre)' : ' (Neutre)'}`);
  }

  refuse(by, reqId) {
    const r = this.requests.find((x) => x.id === reqId);
    if (!r) return false;
    if (!by.host) throw new GameError("Seul l'hôte peut refuser");
    this.requests = this.requests.filter((x) => x !== r);
    this.addLog(`La demande de ${r.name} a été refusée`);
    return true;
  }

  requestView(r) {
    return { code: this.code, waiting: true, name: r.name, phase: this.phase, players: this.players.map((p) => p.name) };
  }

  addLog(msg) {
    this.log.push(msg);
    if (this.log.length > 60) this.log.shift();
  }

  active() { return this.players.filter((p) => p.hand.length > 0); }

  nextInSeat(fromId, list) {
    const ids = new Set(list.map((p) => p.id));
    const n = this.players.length;
    const start = this.players.findIndex((p) => p.id === fromId);
    for (let k = 1; k <= n; k++) {
      const p = this.players[(start + k + n) % n];
      if (ids.has(p.id)) return p;
    }
    return null;
  }

  // ---------- manche ----------
  setOption(by, key, val) {
    if (!by.host) throw new GameError("Seul l'hôte peut changer les options");
    if (this.phase === 'exchange' || this.phase === 'playing') throw new GameError('Pas pendant une manche');
    if (key === 'jokers') this.options.jokers = !!val;
  }

  start(by) {
    if (!by.host) throw new GameError("Seul l'hôte peut lancer");
    if (this.phase === 'exchange' || this.phase === 'playing') throw new GameError('Manche déjà en cours');
    if (this.players.length < 3) throw new GameError('Il faut au moins 3 joueurs');
    this.resetRoundState();
    this.round++;
    const deck = shuffle(makeDeck(this.options.jokers));
    this.players.forEach((p) => { p.hand = []; p.spec = false; });
    deck.forEach((c, i) => this.players[i % this.players.length].hand.push(c));
    this.players.forEach((p) => sortHand(p.hand));
    this.addLog(`— Manche ${this.round} —`);

    // rôles de la manche précédente, parmi les joueurs encore là
    const ranking = (this.prevRanking || []).filter((id) => this.byId(id));
    this.roles = {};
    if (ranking.length >= 3) {
      const rn = roleNames(ranking.length);
      ranking.forEach((id, i) => (this.roles[id] = rn[i]));
      this.players.forEach((p) => { if (!this.roles[p.id]) this.roles[p.id] = 'Neutre'; });
    }

    if (ranking.length >= 3) {
      const n = ranking.length;
      const pres = ranking[0], tdc = ranking[n - 1];
      // chacun donne lui-même : lépreux/gueux leurs meilleures cartes, roi/prince celles de leur choix
      this.pending[tdc] = { to: pres, n: 2, best: true };
      this.pending[pres] = { to: tdc, n: 2, best: false, wait: tdc };
      if (n >= 4) {
        const vp = ranking[1], vtdc = ranking[n - 2];
        this.pending[vtdc] = { to: vp, n: 1, best: true };
        this.pending[vp] = { to: vtdc, n: 1, best: false, wait: vtdc };
      }
      this.starter = tdc;
      this.phase = 'exchange';
    } else {
      const holder = this.players.find((p) => p.hand.some((c) => c.id === 'DH'));
      this.starter = holder.id;
      this.addLog(`${holder.name} a la dame de cœur et commence`);
      this.beginPlay();
    }
  }

  forceGive(fromId, toId, n) {
    const from = this.byId(fromId), to = this.byId(toId);
    const best = from.hand.filter((c) => c.r !== JOKER).sort((a, b) => b.r - a.r).slice(0, n);
    from.hand = from.hand.filter((c) => !best.includes(c));
    to.hand.push(...best);
    sortHand(to.hand);
    this.received[toId] = best.map((c) => c.id);
    this.addLog(`${from.name} donne ses ${n > 1 ? n + ' meilleures cartes' : 'meilleure carte'} à ${to.name}`);
  }

  giveBack(p, ids) {
    if (this.phase !== 'exchange') throw new GameError("Pas de phase d'échange");
    const pend = this.pending[p.id];
    if (!pend) throw new GameError("Tu n'as rien à donner");
    if (pend.wait && this.pending[pend.wait]) throw new GameError(`Attends l'offrande de ${this.name(pend.wait)}`);
    ids = [...new Set(ids || [])];
    if (ids.length !== pend.n) throw new GameError(`Choisis exactement ${pend.n} carte${pend.n > 1 ? 's' : ''}`);
    const cards = ids.map((id) => p.hand.find((c) => c.id === id));
    if (cards.some((c) => !c)) throw new GameError('Carte introuvable');
    if (cards.some((c) => c.r === JOKER)) throw new GameError('Les jokers ne se donnent pas');
    if (pend.best) {
      const top = p.hand.filter((c) => c.r !== JOKER).map((c) => c.r).sort((a, b) => b - a).slice(0, pend.n);
      const given = cards.map((c) => c.r).sort((a, b) => b - a);
      if (top.join() !== given.join()) throw new GameError(pend.n > 1 ? `Tu dois donner tes ${pend.n} meilleures cartes` : 'Tu dois donner ta meilleure carte');
    }
    const to = this.byId(pend.to);
    p.hand = p.hand.filter((c) => !cards.includes(c));
    to.hand.push(...cards);
    sortHand(to.hand);
    this.received[to.id] = cards.map((c) => c.id);
    delete this.pending[p.id];
    this.addLog(`${p.name} donne ${pend.n} carte${pend.n > 1 ? 's' : ''} à ${to.name}`);
    const role = this.roles[p.id];
    const PH = {
      'Lépreux': ['Veuillez accepter cette offrande, mon Roi.', 'Pitié mon Roi, prenez mes plus belles cartes…', 'Voici mes trésors, ô grand Roi.'],
      'Gueux': ['Voici mon humble offrande, mon Prince.', 'Pour vous, mon Prince…'],
      'Roi': ['Tiens, lépreux.', 'Tiens lépreux, et estime-toi heureux.', 'Ramasse ça, lépreux.'],
      'Prince': ['Tenez, gueux.', 'Tenez gueux, ne me remerciez pas.'],
    }[role];
    if (PH) {
      const ICON = { 'Lépreux': '🧟', 'Gueux': '🧎', 'Roi': '🫅', 'Prince': '🤴' }[role];
      this.announces.push({ id: ++this.annSeq, t: Date.now(), who: `${ICON} ${p.name} (${role}) à ${to.name}`, text: `« ${PH[Math.floor(Math.random() * PH.length)]} »` });
      if (this.announces.length > 10) this.announces.shift();
    }
    if (!Object.keys(this.pending).length) {
      this.addLog(`${this.name(this.starter)} (lépreux) commence`);
      this.beginPlay();
    }
  }

  beginPlay() {
    this.phase = 'playing';
    const st = this.byId(this.starter);
    this.turn = st && st.hand.length ? st.id : (this.active()[0] || {}).id || null;
  }

  // ---------- force des cartes (révolution = ordre inversé) ----------
  str(r) { return r === JOKER ? 99 : this.revolution ? TWO - r : r; }
  best() { return this.revolution ? 0 : TWO; }

  // ---------- pli ----------
  top() { const pl = this.trick.plays; return pl[pl.length - 1] || null; }

  streak() {
    const pl = this.trick.plays;
    if (!pl.length) return 0;
    const r = pl[pl.length - 1].rank;
    let s = 0;
    for (let i = pl.length - 1; i >= 0 && pl[i].rank === r; i--) s += pl[i].n;
    return s;
  }

  // "6 ou ta gueule" : les deux derniers coups ont la même valeur
  forcedRank() {
    const pl = this.trick.plays;
    if (pl.length < 2 || this.trick.forcedOff) return null;
    const a = pl[pl.length - 1], b = pl[pl.length - 2];
    return a.rank === b.rank && a.rank !== JOKER && a.rank !== this.best() ? a.rank : null;
  }

  checkPlay(p, ids, cut = false) {
    if (this.phase !== 'playing') throw new GameError('Pas de manche en cours');
    if (!cut && this.turn !== p.id) throw new GameError("Ce n'est pas ton tour");
    if (cut && !p.hand.length) throw new GameError("Tu n'as plus de cartes");
    ids = [...new Set(ids || [])];
    const cards = ids.map((id) => p.hand.find((c) => c.id === id));
    if (cards.some((c) => !c)) throw new GameError('Carte introuvable');
    const n = cards.length;
    if (n < 1 || n > 4) throw new GameError('Pose de 1 à 4 cartes');
    const nat = cards.filter((c) => c.r !== JOKER);
    if (nat.some((c) => c.r !== nat[0].r)) throw new GameError('Les cartes doivent avoir la même valeur (jokers à part)');
    // Joker(s) seul(s) sur un « … ou ta gueule » : ils remplacent la carte demandée
    const forcedNow = this.trick.plays.length ? this.forcedRank() : null;
    const rank = nat.length ? nat[0].r : forcedNow !== null ? forcedNow : JOKER;
    if (n === 4) {
      // 4 cartes pareilles d'un coup = révolution
      if (cut) throw new GameError('Une révolution se pose à ton tour');
      if (rank === JOKER) throw new GameError('Il faut 4 cartes de même valeur');
      return { cards, n, rank, closing: true, quad: true };
    }
    const top = this.top();
    let closing = false;
    if (top) {
      const streak = this.streak();
      closing = rank === top.rank && rank !== JOKER && rank !== this.best() && n >= top.n && streak + n >= 4;
      if (cut) {
        if (top.pid === p.id) throw new GameError('Tu ne peux pas couper ton propre coup');
        if (!closing) throw new GameError('Ces cartes ne ferment pas le carré');
        return { cards, n, rank, closing };
      }
      const forced = this.forcedRank();
      if (forced !== null) {
        if (rank !== forced) throw new GameError(`${NAMES[forced]} ou ta gueule ! Pose un ${NAMES[forced]} ou passe`);
        if (n !== top.n && !closing) throw new GameError(`Il faut un ${COMBO[top.n - 1]} de ${NAMES[forced]}`);
      } else if (!closing) {
        if (n !== top.n) {
          if (rank === top.rank && n < top.n) throw new GameError('On ne ferme pas le carré avec moins de cartes que le coup précédent');
          throw new GameError(`Il faut jouer un ${COMBO[top.n - 1]}`);
        }
        if (this.str(rank) < this.str(top.rank)) throw new GameError(`Il faut ${NAMES[top.rank]} ou plus fort`);
      }
    }
    if (cut) throw new GameError('Rien à couper');
    return { cards, n, rank, closing };
  }

  play(p, ids, outOfTurn = false) {
    const { cards, n, rank, quad } = this.checkPlay(p, ids, outOfTurn);
    const best0 = this.best();
    if (this.trick.trap) {
      this.trick.trap = null;
      if (!this.doomed.includes(p.id)) this.doomed.push(p.id);
      this.addLog(`${p.name} joue sur la dernière carte du Roi : direction lépreux !`);
    }
    p.hand = p.hand.filter((c) => !cards.includes(c));
    const top = this.top();
    this.trick.plays.push({ pid: p.id, name: p.name, cards, rank, n });
    this.trick.passed.clear();
    this.trick.forcedOff = false;
    this.trick.lastPlayer = p.id;
    this.received[p.id] = [];

    const streak = this.streak();
    const carre = quad || (rank !== JOKER && rank !== best0 && streak >= 4);
    const cut = rank === JOKER || rank === best0 || carre;
    let what = `${COMBO[n - 1]} ${NAMES[rank]}`;
    if (rank === JOKER) what = n === 1 ? 'un Joker' : `${n} Jokers`;
    let msg = `${p.name} ${outOfTurn ? 'coupe avec' : 'pose'} ${what}`;
    if (quad) msg += ' — RÉVOLUTION !';
    else if (carre) msg += ' — carré fermé !';
    else if (!cut && top && top.rank === rank) msg += ` — ${NAMES[rank]} ou ta gueule !`;
    this.addLog(msg);

    let kingDone = false;
    if (!p.hand.length && this.doomed.includes(p.id)) {
      this.addLog(`${p.name} n'a plus de cartes mais reste lépreux`);
    } else if (!p.hand.length) {
      const isBad = cards.some((c) => c.r === best0); // finir sur un joker est permis
      if (isBad) {
        this.bad.push(p.id);
        this.addLog(`${p.name} finit sur un ${NAMES[best0]} : direction lépreux !`);
      } else {
        this.finished.push(p.id);
        kingDone = this.finished.length === 1;
        this.addLog(`${p.name} n'a plus de cartes (${this.finished.length}${this.finished.length === 1 ? 'er' : 'e'})`);
      }
    }
    if (quad) {
      this.revolution = !this.revolution;
      this.players.forEach((x) => sortHand(x.hand, this.revolution));
      this.addLog(this.revolution ? '🔄 Révolution : le 3 devient la plus forte, le 2 la plus faible !' : "🔄 Contre-révolution : retour à l'ordre normal");
    }
    if (this.checkGameOver()) return;
    if (cut) this.endTrick(p.id, quad ? 'revolution' : carre ? 'carre' : rank === JOKER ? 'joker' : 'two');
    else {
      this.advance(p.id);
      // Le Roi vient de poser sa dernière carte : le suivant doit passer (et relance)
      if (kingDone && this.trick.plays.length) {
        this.trick.trap = { king: p.id, target: this.turn };
      }
    }
  }

  pass(p, auto = false) {
    if (this.phase !== 'playing') throw new GameError('Pas de manche en cours');
    if (this.turn !== p.id) throw new GameError("Ce n'est pas ton tour");
    if (!this.trick.plays.length) throw new GameError('Tu commences le pli, tu dois jouer');
    if (this.trick.trap && this.trick.trap.target === p.id) {
      const king = this.trick.trap.king;
      this.addLog(`${p.name} passe${auto ? ' (aucun coup possible)' : ''}`);
      return this.endTrick(king, 'roi', p.id);
    }
    const forced = this.forcedRank();
    this.trick.passed.add(p.id);
    if (forced === null) this.trick.out.add(p.id);
    else this.trick.forcedOff = true; // "X ou ta gueule" ne bloque que ce joueur
    this.addLog(`${p.name} passe${auto ? ' (aucun coup possible)' : ''}${forced !== null ? ' (pourra revenir dans le pli)' : ''}`);
    this.advance(p.id);
  }

  advance(fromId) {
    const lp = this.trick.lastPlayer;
    const cands = this.active().filter((x) => x.id !== lp && !this.trick.out.has(x.id) && !this.trick.passed.has(x.id));
    if (!cands.length) return this.endTrick(lp, 'pass');
    this.turn = this.nextInSeat(fromId, cands).id;
  }

  endTrick(winnerId, reason, leaderId = null) {
    this.lastTrick = { plays: this.trick.plays, winner: this.name(winnerId), reason };
    this.trick = { plays: [], out: new Set(), passed: new Set(), lastPlayer: null, forcedOff: false, trap: null };
    let leader = this.byId(leaderId || winnerId);
    if (!leader || !leader.hand.length) leader = this.nextInSeat(winnerId, this.active());
    this.turn = leader.id;
    if (reason === 'pass') this.addLog(`Tout le monde passe : ${this.name(winnerId)} ramasse`);
    if (leader.id !== winnerId) this.addLog(`${leader.name} reprend la main`);
  }

  checkGameOver() {
    const act = this.active().filter((p) => !this.doomed.includes(p.id));
    if (act.length > 1) return false;
    const ranking = [...this.finished, ...act.map((p) => p.id), ...[...this.bad].reverse(), ...this.doomed];
    const rn = roleNames(ranking.length);
    this.results = ranking.map((id, i) => ({ id, name: this.name(id), role: rn[i], bad: this.bad.includes(id), doomed: this.doomed.includes(id) }));
    if (ranking.length >= 3) {
      this.tally[ranking[0]].pres++;
      this.tally[ranking[ranking.length - 1]].tdc++;
    }
    this.prevRanking = ranking;
    this.phase = 'results';
    this.turn = null;
    this.players.forEach((p) => (p.hand = []));
    this.addLog(`Manche terminée : ${this.results[0].name} est Roi !`);
    return true;
  }

  // ---------- coups possibles (passe auto, aide visuelle, bouton Couper) ----------
  tries(p) {
    const jk = p.hand.filter((c) => c.r === JOKER);
    const groups = {};
    p.hand.forEach((c) => { if (c.r !== JOKER) (groups[c.r] = groups[c.r] || []).push(c); });
    const out = [];
    for (const r in groups) {
      const g = groups[r];
      for (let k = 1; k <= 4; k++) {
        const nat = Math.min(g.length, k);
        if (nat + jk.length >= k) out.push([...g.slice(0, nat), ...jk.slice(0, k - nat)].map((c) => c.id));
      }
    }
    for (let k = 1; k <= jk.length; k++) out.push(jk.slice(0, k).map((c) => c.id));
    return out;
  }

  legal(p, ids, cut = false) {
    try { this.checkPlay(p, ids, cut); return true; } catch (e) { if (e instanceof GameError) return false; throw e; }
  }

  playableRanks(p) {
    if (this.phase !== 'playing' || this.turn !== p.id) return null;
    const ok = new Set();
    for (const ids of this.tries(p)) {
      if (!this.legal(p, ids)) continue;
      ids.forEach((id) => ok.add(p.hand.find((c) => c.id === id).r));
    }
    return [...ok];
  }

  hasLegalPlay(p) { return this.tries(p).some((ids) => this.legal(p, ids)); }

  cutOption(p) {
    const top = this.top();
    if (this.phase !== 'playing' || !top || !p.hand.length || top.pid === p.id) return null;
    const k = Math.max(top.n, 4 - this.streak());
    if (k > 3) return null;
    const nat = p.hand.filter((c) => c.r === top.rank && c.r !== JOKER);
    const jk = p.hand.filter((c) => c.r === JOKER);
    if (!nat.length || nat.length + jk.length < k) return null;
    const ids = [...nat, ...jk].slice(0, k).map((c) => c.id);
    return this.legal(p, ids, true) ? ids : null;
  }

  emote(p, e) {
    const ALLOWED = ['😂', '🔥', '😡', '😱', '👑', '🧟', '👏', '🤡'];
    if (!ALLOWED.includes(e)) throw new GameError('Emoji inconnu');
    const now = Date.now();
    const last = this.emotes.filter((x) => x.pid === p.id).pop();
    if (last && now - last.t < 800) return;
    this.emotes.push({ pid: p.id, e, t: now });
    if (this.emotes.length > 20) this.emotes.shift();
  }

  // ---------- chat et projectiles ----------
  say(p, text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!text) return;
    const now = Date.now();
    const last = this.chat.filter((m) => m.pid === p.id).pop();
    if (last && now - last.t < 600) throw new GameError('Doucement sur le chat 😅');
    this.chat.push({ id: ++this.fxSeq, pid: p.id, name: p.name, text, t: now });
    if (this.chat.length > 60) this.chat.shift();
  }

  throwAt(p, item, targetId) {
    const ROYAL = ['Roi', 'Prince'], LOW = ['Gueux', 'Lépreux'];
    const role = this.roles[p.id] || 'Neutre';
    const t = this.byId(targetId);
    if (!t || t.id === p.id) throw new GameError('Cible invalide');
    const trole = this.roles[t.id] || 'Neutre';
    let ok;
    if (LOW.includes(role)) ok = item === 'tomato' && ROYAL.includes(trole);
    else if (ROYAL.includes(role)) ok = item === 'coins';
    else ok = ['baguette', 'fish', 'egg', 'sock', 'banana'].includes(item);
    if (!ok) throw new GameError('Tu ne peux pas lancer ça');
    const now = Date.now();
    const last = this.throws.filter((x) => x.from === p.id).pop();
    if (last && now - last.t < 1200) return;
    this.throws.push({ id: ++this.fxSeq, from: p.id, to: t.id, item, t: now });
    if (this.throws.length > 20) this.throws.shift();
  }

  setLook(p, look) { p.look = cleanLook(look); }

  // Regard en direct (où le joueur tourne la tête), en radians
  setGaze(p, y, x) {
    const c = (v, m) => Math.max(-m, Math.min(m, Number(v) || 0));
    p.gaze = { y: Math.round(c(y, 2.5) * 100) / 100, p: Math.round(c(x, 1.2) * 100) / 100 };
    return p.gaze;
  }

  // Doigt d'honneur en regardant un joueur
  gesture(p, targetId) {
    const t = this.byId(targetId);
    if (!t || t.id === p.id) throw new GameError('Cible invalide');
    const now = Date.now();
    const last = this.throws.filter((x) => x.from === p.id && x.item === 'finger').pop();
    if (last && now - last.t < 1500) return;
    this.throws.push({ id: ++this.fxSeq, from: p.id, to: t.id, item: 'finger', t: now });
    if (this.throws.length > 20) this.throws.shift();
  }

  // ---------- bots ----------
  addBot(by) {
    if (!by.host) throw new GameError("Seul l'hôte peut ajouter un bot");
    if (this.players.length + this.requests.length >= 8) throw new GameError('Table pleine (8 joueurs max)');
    const NAMES_B = ['Bot Gégé', 'Bot Momo', 'Bot Lulu', 'Bot Dédé', 'Bot Titi', 'Bot Riri', 'Bot Fifi', 'Bot Nono'];
    const taken = new Set([...this.players, ...this.requests].map((x) => x.name.toLowerCase()));
    const name = NAMES_B.find((n) => !taken.has(n.toLowerCase())) || 'Bot ' + rid(3);
    const inRound = this.phase === 'exchange' || this.phase === 'playing';
    const p = { id: rid(6), token: rid(24), name, hand: [], host: false, connected: 0, bot: true, spec: inRound, look: cleanLook(), gaze: null };
    this.players.push(p);
    this.tally[p.id] = { pres: 0, tdc: 0 };
    this.addLog(`🤖 ${name} s'installe à la table${inRound ? ' (jouera la prochaine manche)' : ''}`);
    return p;
  }

  // Le bot choisit son coup : petites cartes d'abord, garde ses 2 et jokers, évite de finir sur un 2
  botMove(p) {
    const best = this.best(), lead = !this.trick.plays.length;
    if (!lead && this.trick.trap && this.trick.trap.target === p.id) return { pass: true };
    const cands = this.tries(p).filter((ids) => this.legal(p, ids));
    if (!cands.length) return lead ? { ids: [p.hand[0].id] } : { pass: true };
    const count = {};
    p.hand.forEach((c) => { count[c.r] = (count[c.r] || 0) + 1; });
    const scored = cands.map((ids) => {
      const cards = ids.map((id) => p.hand.find((c) => c.id === id));
      const nat = cards.filter((c) => c.r !== JOKER), r = nat.length ? nat[0].r : JOKER;
      const rest = p.hand.filter((c) => !ids.includes(c.id));
      let sc = r === JOKER ? 60 : this.str(r);
      sc += (cards.length - nat.length) * 25;                       // éviter de griller ses jokers
      if (r === best) sc += p.hand.length > 4 ? 30 : 5;            // garder ses 2 pour la fin
      if (nat.length && count[r] > nat.length && ids.length < 4) sc += 3; // ne pas casser une paire
      if (ids.length === 4) sc = this.str(r) <= 4 ? -5 : sc + 40;  // révolution seulement avec des petites cartes
      if (!rest.length && cards.some((c) => c.r === best)) sc += 500; // finir sur un 2 = lépreux
      if (rest.length && rest.every((c) => c.r === best)) sc += 200;  // sinon on finirait forcément sur un 2
      if (lead) sc -= ids.length * 0.5;                              // en ouverture, vider les groupes
      return { ids, sc, r };
    }).sort((a, b) => a.sc - b.sc);
    const pick = scored[0];
    if (!lead && (pick.sc >= 25 && p.hand.length > 5 && Math.random() < 0.6 || pick.sc >= 200)) return { pass: true };
    return { ids: pick.ids };
  }

  botGive(p) {
    const pend = this.pending[p.id];
    const nj = p.hand.filter((c) => c.r !== JOKER).sort((a, b) => this.str(a.r) - this.str(b.r));
    return (pend.best ? nj.slice(-pend.n) : nj.slice(0, pend.n)).map((c) => c.id);
  }

  // Fait jouer un joueur absent (bouton de l'hôte)
  autoAct(by, targetId) {
    if (!by.host) throw new GameError("Seul l'hôte peut faire ça");
    const t = this.byId(targetId);
    if (!t) throw new GameError('Joueur introuvable');
    if (this.phase === 'exchange' && this.pending[t.id]) {
      const pend = this.pending[t.id];
      const nj = t.hand.filter((c) => c.r !== JOKER);
      const low = pend.best ? nj.slice(-pend.n) : nj.slice(0, pend.n);
      return this.giveBack(t, low.map((c) => c.id));
    }
    if (this.phase !== 'playing' || this.turn !== t.id) throw new GameError("Ce n'est pas à ce joueur");
    if (!this.trick.plays.length) {
      const c = t.hand.find((x) => x.r !== JOKER && x.r !== this.best()) || t.hand[0];
      return this.play(t, [c.id]);
    }
    return this.pass(t);
  }

  // ---------- vue envoyée à un joueur ----------
  view(me) {
    const top = this.top();
    const forced = this.forcedRank();
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      options: this.options,
      me: me ? { id: me.id, host: me.host, hand: me.hand, received: this.received[me.id] || [], playable: this.playableRanks(me), cut: this.cutOption(me) } : null,
      revolution: this.revolution,
      best: this.best(),
      emotes: this.emotes.filter((x) => Date.now() - x.t < 5000),
      announces: this.announces.filter((x) => Date.now() - x.t < 10000),
      requests: this.requests.map((r) => ({ id: r.id, name: r.name })),
      chat: this.chat.slice(-40),
      throws: this.throws.filter((x) => Date.now() - x.t < 5000),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        host: p.host,
        count: p.hand.length,
        connected: !!p.bot || p.connected > 0,
        bot: !!p.bot,
        role: this.roles[p.id] || null,
        out: this.trick.out.has(p.id),
        passed: this.trick.passed.has(p.id),
        place: this.finished.includes(p.id) ? this.finished.indexOf(p.id) + 1 : null,
        bad: this.bad.includes(p.id),
        doomed: this.doomed.includes(p.id),
        spec: !!p.spec,
        tally: this.tally[p.id],
        look: p.look,
        gaze: p.gaze,
      })),
      turn: this.turn,
      trick: {
        plays: this.trick.plays.slice(-6).map((x) => ({ name: x.name, pid: x.pid, cards: x.cards, rank: x.rank, n: x.n })),
        forced,
        forcedName: forced !== null ? NAMES[forced] : null,
        streak: this.streak(),
        need: top ? top.n : 0,
        lastPid: top ? top.pid : null,
      },
      lastTrick: this.lastTrick ? { winner: this.lastTrick.winner, reason: this.lastTrick.reason, plays: this.lastTrick.plays.slice(-5).map((x) => ({ name: x.name, pid: x.pid, cards: x.cards, rank: x.rank, n: x.n })) } : null,
      pending: Object.entries(this.pending).map(([id, v]) => ({ id, name: this.name(id), to: v.to, toName: this.name(v.to), n: v.n, best: !!v.best, waiting: !!(v.wait && this.pending[v.wait]) })),
      results: this.results,
      log: this.log.slice(-40),
    };
  }
}

module.exports = { Game, GameError, makeDeck, LABELS, NAMES, JOKER, TWO, rid };
