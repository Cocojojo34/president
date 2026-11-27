// Moteur du jeu Président — règles de la bande à Joseph
'use strict';

const LABELS = ['3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R', 'A', '2', 'Joker'];
const NAMES = ['3', '4', '5', '6', '7', '8', '9', '10', 'Valet', 'Dame', 'Roi', 'As', '2', 'Joker'];
const SUITS = ['S', 'H', 'D', 'C']; // pique, coeur, carreau, trèfle
const TWO = 12;
const JOKER = 13;
const COMBO = ['simple', 'double', 'triple'];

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

const sortHand = (h) => h.sort((a, b) => a.r - b.r || SUITS.indexOf(a.s) - SUITS.indexOf(b.s));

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
    this.resetRoundState();
  }

  resetRoundState() {
    this.trick = { plays: [], out: new Set(), passed: new Set(), lastPlayer: null, forcedOff: false, trap: null };
    this.lastTrick = null;
    this.finished = [];
    this.bad = [];
    this.doomed = []; // ont joué sur la dernière carte du Roi
    this.turn = null;
    this.pending = {}; // id -> { to, n }
    this.received = {}; // id -> [cardIds] reçus lors de l'échange
    this.results = null;
  }

  // ---------- joueurs ----------
  byId(id) { return this.players.find((p) => p.id === id); }
  byToken(t) { return this.players.find((p) => p.token === t); }
  name(id) { const p = this.byId(id); return p ? p.name : '?'; }

  addPlayer(name) {
    name = String(name || '').trim().slice(0, 16);
    if (!name) throw new GameError('Choisis un pseudo');
    if (this.phase === 'exchange' || this.phase === 'playing') throw new GameError('Partie en cours, attends la fin de la manche');
    if (this.players.length >= 8) throw new GameError('Table pleine (8 joueurs max)');
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new GameError('Ce pseudo est déjà pris');
    const p = { id: rid(6), token: rid(24), name, hand: [], host: this.players.length === 0, connected: 0 };
    this.players.push(p);
    this.tally[p.id] = { pres: 0, tdc: 0 };
    this.addLog(`${name} rejoint la table`);
    return p;
  }

  removePlayer(id, by) {
    if (this.phase === 'exchange' || this.phase === 'playing') throw new GameError('Impossible pendant une manche');
    const p = this.byId(id);
    if (!p) return;
    if (by && by.id !== id && !by.host) throw new GameError("Seul l'hôte peut exclure");
    this.players = this.players.filter((x) => x.id !== id);
    if (p.host && this.players.length) this.players[0].host = true;
    this.addLog(`${p.name} quitte la table`);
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
    this.players.forEach((p) => (p.hand = []));
    deck.forEach((c, i) => this.players[i % this.players.length].hand.push(c));
    this.players.forEach((p) => sortHand(p.hand));
    this.addLog(`— Manche ${this.round} —`);

    // rôles de la manche précédente, parmi les joueurs encore là
    const ranking = (this.prevRanking || []).filter((id) => this.byId(id));
    this.roles = {};
    if (ranking.length >= 3) {
      const rn = roleNames(ranking.length);
      ranking.forEach((id, i) => (this.roles[id] = rn[i]));
    }

    if (ranking.length >= 3) {
      const n = ranking.length;
      const pres = ranking[0], tdc = ranking[n - 1];
      this.forceGive(tdc, pres, 2);
      this.pending[pres] = { to: tdc, n: 2 };
      if (n >= 4) {
        const vp = ranking[1], vtdc = ranking[n - 2];
        this.forceGive(vtdc, vp, 1);
        this.pending[vp] = { to: vtdc, n: 1 };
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
    ids = [...new Set(ids || [])];
    if (ids.length !== pend.n) throw new GameError(`Choisis exactement ${pend.n} carte${pend.n > 1 ? 's' : ''}`);
    const cards = ids.map((id) => p.hand.find((c) => c.id === id));
    if (cards.some((c) => !c)) throw new GameError('Carte introuvable');
    if (cards.some((c) => c.r === JOKER)) throw new GameError('Les jokers ne se donnent pas');
    const to = this.byId(pend.to);
    p.hand = p.hand.filter((c) => !cards.includes(c));
    to.hand.push(...cards);
    sortHand(to.hand);
    this.received[to.id] = cards.map((c) => c.id);
    delete this.pending[p.id];
    this.addLog(`${p.name} donne ${pend.n} carte${pend.n > 1 ? 's' : ''} à ${to.name}`);
    if (!Object.keys(this.pending).length) {
      this.addLog(`${this.name(this.starter)} (lépreux) commence`);
      this.beginPlay();
    }
  }

  beginPlay() {
    this.phase = 'playing';
    this.turn = this.starter;
  }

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
    return a.rank === b.rank && a.rank < TWO ? a.rank : null;
  }

  checkPlay(p, ids, cut = false) {
    if (this.phase !== 'playing') throw new GameError('Pas de manche en cours');
    if (!cut && this.turn !== p.id) throw new GameError("Ce n'est pas ton tour");
    if (cut && !p.hand.length) throw new GameError("Tu n'as plus de cartes");
    ids = [...new Set(ids || [])];
    const cards = ids.map((id) => p.hand.find((c) => c.id === id));
    if (cards.some((c) => !c)) throw new GameError('Carte introuvable');
    const n = cards.length;
    if (n < 1 || n > 3) throw new GameError('Pose 1, 2 ou 3 cartes');
    const nat = cards.filter((c) => c.r !== JOKER);
    if (nat.some((c) => c.r !== nat[0].r)) throw new GameError('Les cartes doivent avoir la même valeur (jokers à part)');
    const rank = nat.length ? nat[0].r : JOKER;
    const top = this.top();
    let closing = false;
    if (top) {
      const streak = this.streak();
      closing = rank === top.rank && rank < TWO && n >= top.n && streak + n >= 4;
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
        if (rank < top.rank) throw new GameError(`Il faut ${NAMES[top.rank]} ou plus fort`);
      }
    }
    if (cut) throw new GameError('Rien à couper');
    return { cards, n, rank, closing };
  }

  play(p, ids, outOfTurn = false) {
    const { cards, n, rank } = this.checkPlay(p, ids, outOfTurn);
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
    const carre = rank < TWO && streak >= 4;
    const cut = rank >= TWO || carre;
    let what = `${COMBO[n - 1]} ${NAMES[rank]}`;
    if (rank === JOKER) what = n === 1 ? 'un Joker' : `${n} Jokers`;
    let msg = `${p.name} ${outOfTurn ? 'coupe avec' : 'pose'} ${what}`;
    if (carre) msg += ' — carré fermé !';
    else if (!cut && top && top.rank === rank) msg += ` — ${NAMES[rank]} ou ta gueule !`;
    this.addLog(msg);

    let kingDone = false;
    if (!p.hand.length && this.doomed.includes(p.id)) {
      this.addLog(`${p.name} n'a plus de cartes mais reste lépreux`);
    } else if (!p.hand.length) {
      const isBad = cards.some((c) => c.r >= TWO);
      if (isBad) {
        this.bad.push(p.id);
        this.addLog(`${p.name} finit sur ${rank === JOKER ? 'un joker' : 'un 2'} : direction lépreux !`);
      } else {
        this.finished.push(p.id);
        kingDone = this.finished.length === 1;
        this.addLog(`${p.name} n'a plus de cartes (${this.finished.length}${this.finished.length === 1 ? 'er' : 'e'})`);
      }
    }
    if (this.checkGameOver()) return;
    if (cut) this.endTrick(p.id, carre ? 'carre' : rank === JOKER ? 'joker' : 'two');
    else {
      this.advance(p.id);
      // Le Roi vient de poser sa dernière carte : le suivant doit passer (et relance)
      if (kingDone && this.trick.plays.length) {
        this.trick.trap = { king: p.id, target: this.turn };
        this.addLog(`${p.name} pose sa dernière carte : ${this.name(this.turn)} doit passer pour relancer`);
      }
    }
  }

  pass(p) {
    if (this.phase !== 'playing') throw new GameError('Pas de manche en cours');
    if (this.turn !== p.id) throw new GameError("Ce n'est pas ton tour");
    if (!this.trick.plays.length) throw new GameError('Tu commences le pli, tu dois jouer');
    if (this.trick.trap && this.trick.trap.target === p.id) {
      const king = this.trick.trap.king;
      this.addLog(`${p.name} passe et relance un nouveau pli`);
      return this.endTrick(king, 'roi', p.id);
    }
    const forced = this.forcedRank();
    this.trick.passed.add(p.id);
    if (forced === null) this.trick.out.add(p.id);
    else this.trick.forcedOff = true; // "X ou ta gueule" ne bloque que ce joueur
    this.addLog(`${p.name} passe${forced !== null ? ' (pourra revenir, le suivant joue normalement)' : ''}`);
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

  // Fait jouer un joueur absent (bouton de l'hôte)
  autoAct(by, targetId) {
    if (!by.host) throw new GameError("Seul l'hôte peut faire ça");
    const t = this.byId(targetId);
    if (!t) throw new GameError('Joueur introuvable');
    if (this.phase === 'exchange' && this.pending[t.id]) {
      const low = t.hand.filter((c) => c.r !== JOKER).slice(0, this.pending[t.id].n);
      return this.giveBack(t, low.map((c) => c.id));
    }
    if (this.phase !== 'playing' || this.turn !== t.id) throw new GameError("Ce n'est pas à ce joueur");
    if (!this.trick.plays.length) {
      const c = t.hand.find((x) => x.r !== JOKER && x.r !== TWO) || t.hand[0];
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
      me: me ? { id: me.id, host: me.host, hand: me.hand, received: this.received[me.id] || [] } : null,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        host: p.host,
        count: p.hand.length,
        connected: p.connected > 0,
        role: this.roles[p.id] || null,
        out: this.trick.out.has(p.id),
        passed: this.trick.passed.has(p.id),
        place: this.finished.includes(p.id) ? this.finished.indexOf(p.id) + 1 : null,
        bad: this.bad.includes(p.id),
        doomed: this.doomed.includes(p.id),
        tally: this.tally[p.id],
      })),
      turn: this.turn,
      trick: {
        plays: this.trick.plays.slice(-6).map((x) => ({ name: x.name, pid: x.pid, cards: x.cards, rank: x.rank, n: x.n })),
        forced,
        forcedName: forced !== null ? NAMES[forced] : null,
        streak: this.streak(),
        need: top ? top.n : 0,
        lastPid: top ? top.pid : null,
        trapFor: this.trick.trap ? this.trick.trap.target : null,
      },
      lastTrick: this.lastTrick ? { winner: this.lastTrick.winner, reason: this.lastTrick.reason, plays: this.lastTrick.plays.slice(-5).map((x) => ({ name: x.name, cards: x.cards, rank: x.rank, n: x.n })) } : null,
      pending: Object.entries(this.pending).map(([id, v]) => ({ id, name: this.name(id), to: v.to, toName: this.name(v.to), n: v.n })),
      results: this.results,
      log: this.log.slice(-40),
    };
  }
}

module.exports = { Game, GameError, makeDeck, LABELS, NAMES, JOKER, TWO, rid };
