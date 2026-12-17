// Generatore di livelli: compone un sentiero a pezzi (camminate, ponti girevoli,
// ascensori, muri che si abbassano, salti di prospettiva), poi lo fa verificare.
// Un livello è accettato solo se: si risolve, ogni meccanismo serve, nessuna
// piastrella è coperta, le manovelle non stanno sopra il sentiero e sta nello schermo.
import {
  buildWorld, solve, settledPos, key3, computeGraph, hiddenTiles, allStates, projectUnit, component, plateBarrier,
} from './world.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRS = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const perps = (d) => [[d[2], 0, d[0]], [-d[2], 0, -d[0]]];
const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

class Builder {
  constructor(R) {
    this.R = R;
    this.blocks = [];   // statici calpestabili
    this.pillars = [];
    this.mechs = [];
    this.used = new Set();
    this.p = [0, 0, 0];
    this.d = DIRS[Math.floor(R() * 4)];
    this.claim([0, 0, 0]);
    this.blocks.push([0, 0, 0]);
    this.shifted = false; // il prossimo blocco arriva da un salto di prospettiva
  }
  pick(arr) { return arr[Math.floor(this.R() * arr.length)]; }
  // tra più direzioni preferisce quella che riporta il sentiero verso il centro dello schermo
  steer(options) {
    if (this.R() < 0.3) return this.pick(options);
    const sx = (d) => Math.abs(this.p[0] + d[0] - this.p[2] - d[2]);
    return options.slice().sort((a, b) => sx(a) - sx(b))[0];
  }
  int(a, b) { return a + Math.floor(this.R() * (b - a + 1)); }
  free(p) { return !this.used.has(key3(p)); }
  claim(p) { this.used.add(key3(p)); }
  // spazio libero anche attorno, per evitare collegamenti visivi non voluti
  clear(list) { return list.every((p) => this.free(p)); }

  walk(n, turn = true) {
    if (turn && this.R() < 0.5) this.d = this.steer(perps(this.d));
    const cells = [];
    for (let i = 1; i <= n; i++) cells.push(add(this.p, this.d, i));
    if (!this.clear(cells)) return false;
    cells.forEach((c, i) => {
      this.claim(c);
      this.blocks.push(c);
      if (this.R() < 0.35 && !(i === 0 && this.shifted)) this.pillar(c, this.int(1, 3));
    });
    this.p = cells[cells.length - 1];
    this.shifted = false;
    return true;
  }

  pillar(top, len) {
    const list = [];
    for (let i = 1; i <= len; i++) list.push([top[0], top[1] - i, top[2]]);
    if (!this.clear(list)) return;
    list.forEach((c) => this.claim(c));
    this.pillars.push([top[0], top[1], top[2], len]);
  }

  // salto di prospettiva: il sentiero prosegue k passi più vicino alla telecamera
  shift() {
    // solo verso la telecamera: all'indietro il blocco saltato coprirebbe quello precedente
    if (this.d[0] < 0 || this.d[2] < 0) return false;
    const k = this.int(1, 3);
    this.p = add(this.p, [1, 1, 1], k);
    this.shifted = true;
    return true;
  }

  // scala: sale se il sentiero va verso il fondo, scende se viene verso la telecamera,
  // così la rampa non nasconde mai il viandante
  stairs() {
    const d = this.d, k = this.int(1, 3);
    const away = d[0] < 0 || d[2] < 0;
    const r = away ? d : [-d[0], 0, -d[2]];
    const name = (r[0] ? (r[0] > 0 ? '+x' : '-x') : (r[2] > 0 ? '+z' : '-z'));
    const steps = [];
    for (let i = 0; i < k; i++) steps.push(away ? add(this.p, [d[0], 1, d[2]], i + 1) : add(add(this.p, d, i + 1), [0, -1, 0], i));
    const last = steps[k - 1];
    const landing = away ? add(last, d) : add(add(last, d), [0, -1, 0]);
    const above = steps.map((c) => add(c, [0, 1, 0]));
    if (!this.clear([...steps, ...above, landing, add(landing, [0, 1, 0])])) return false;
    [...steps, ...above, landing].forEach((c) => this.claim(c));
    steps.forEach((c) => this.blocks.push([...c, { stair: name }]));
    this.blocks.push(landing);
    if (this.R() < 0.5) this.pillar(landing, this.int(1, 3));
    this.p = landing;
    this.shifted = false;
    return true;
  }

  // ponte girevole: il blocco mancante arriva ruotando un braccio attorno a un perno a lato.
  // Verso il fondo il braccio può essere una scala che sale di un piano.
  bridge() {
    const climb = (this.d[0] < 0 || this.d[2] < 0) && this.R() < 0.4;
    const q1 = add(this.p, this.d);
    if (climb) q1[1] += 1;
    const s = this.pick(perps(this.d));
    const pivot = add(q1, s, 2);
    const arm = [add(q1, s), q1];
    const sweep = [];
    for (const off of [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]]) sweep.push(add(pivot, off), add(pivot, off, 2));
    const next = add(q1, this.d);
    const extra = climb ? [add(this.p, [0, 1, 0])] : [];
    if (!this.clear([pivot, ...sweep, next, ...extra])) return false;
    [pivot, ...sweep, ...extra].forEach((c) => this.claim(c));
    const name = this.d[0] ? '-x' : '-z';
    this.mechs.push({
      kind: 'bridge', before: this.blocks.length,
      type: 'rotate', axis: 'y', pivot, state: this.int(1, 3),
      blocks: [[...pivot, { walk: false }], arm[0], climb ? [...arm[1], { stair: name }] : arm[1]],
      handle: [pivot[0] + 0.5, pivot[1] + 1, pivot[2] + 0.5],
    });
    this.pillar(pivot, this.int(2, 3));
    this.p = q1;
    this.shifted = false;
    return this.walk(this.int(1, 2), false);
  }

  // ascensore: sale (o scende) di h e si scende dal lato opposto alla telecamera
  lift() {
    const up = this.R() < 0.7 || this.p[1] < -2;
    const h = this.int(2, 3) * (up ? 1 : -1);
    const L = add(this.p, this.d);
    const column = [];
    for (let i = 0; i !== h + Math.sign(h); i += Math.sign(h)) column.push([L[0], L[1] + i, L[2]]);
    const options = DIRS.filter((d2) => !eq(d2, add([0, 0, 0], this.d, -1)) && (d2[0] < 0 || d2[2] < 0 || this.R() < 0.25));
    if (!options.length) return false;
    const d2 = this.steer(options);
    const top = [L[0], L[1] + h, L[2]];
    const landing = add(top, d2);
    if (!this.clear([...column, landing])) return false;
    column.forEach((c) => this.claim(c));
    this.mechs.push({
      // a volte l'ascensore è dall'altra parte e va prima richiamato
      type: 'slide', offsets: [[0, 0, 0], [0, h, 0]], state: this.R() < 0.4 ? 1 : 0,
      blocks: [L],
      handle: [L[0] + 0.5, Math.min(L[1], top[1]) - 0.6, L[2] + 1.25],
    });
    this.claim(landing);
    this.blocks.push(landing);
    this.pillar(landing, this.int(1, 3));
    this.p = landing;
    this.d = d2;
    this.shifted = false;
    return true;
  }

  // piattaforma girevole: si sale dal braccio, ci si fa ruotare e si scende da un altro lato
  turntable() {
    const d = this.d;
    const q1 = add(this.p, d), P = add(this.p, d, 2);
    const e = this.steer([d, ...perps(d)]);
    const E = add(P, e, 2);
    const ring = DIRS.map((o) => add(P, o));
    if (!this.clear([P, ...ring, E, add(E, e)])) return false;
    [P, ...ring, E].forEach((c) => this.claim(c));
    this.mechs.push({
      type: 'rotate', axis: 'y', pivot: P, state: this.int(1, 3),
      blocks: [P, q1],
      handle: [P[0] + 0.5, P[1] - 0.5, P[2] + 1.03],
    });
    this.pillar(P, this.int(2, 3));
    this.blocks.push(E);
    this.p = E;
    this.d = e;
    this.shifted = false;
    return true;
  }

  // ponti e muri diventano leve: si azionano stando su una piastrella fissa raggiungibile
  // prima del meccanismo (anche molto indietro, o in una nicchia a lato).
  // Ascensori e piattaforme girevoli restano manovelle libere perché devono trasportare il viandante.
  levers(backBias, plateChance) {
    const goal = this.p;
    const taken = (c) => eq(c, goal) || eq(c, [0, 0, 0]) || c[3] || this.mechs.some((o) => (o.lever && eq(o.lever, c)) || (o.plate && eq(o.plate, c)));
    for (const m of this.mechs) {
      if (m.kind !== 'bridge' && m.kind !== 'wall') continue;
      const region = this.blocks.slice(0, m.before).filter((c) => !c[3]);
      if (!region.length) return false;
      // pulsante a pressione: in una nicchia o proprio sul sentiero, dove passarci lo aziona
      const plate = this.R() < plateChance;
      // più backBias è alto, più la leva tende a stare lontano, verso l'inizio
      const pickBack = () => region[Math.floor(Math.pow(this.R(), 1 + backBias * 2) * region.length)];
      let lever = null;
      if (this.R() < 0.5) {
        for (let t = 0; t < 8 && !lever; t++) {
          const c = pickBack();
          const sd = this.pick(DIRS);
          const a = add(c, sd);
          if (!eq(c, [0, 0, 0]) && this.clear([a, add(a, sd), [a[0], a[1] + 1, a[2]], [a[0], a[1] - 1, a[2]]])) {
            this.claim(a);
            this.blocks.push(a);
            lever = a;
          }
        }
      }
      for (let t = 0; t < 8 && !lever; t++) {
        const c = pickBack();
        if (!taken(c)) lever = c;
      }
      if (!lever) return false;
      if (plate) m.plate = lever.slice(0, 3); else m.lever = lever.slice(0, 3);
      delete m.handle;
    }
    return true;
  }

  // muro che si abbassa verso il viandante e fa da ponte su due blocchi mancanti
  wall() {
    const d = this.d;
    const q1 = add(this.p, d), q2 = add(this.p, d, 2), P = add(this.p, d, 3);
    const w1 = add(P, [0, 1, 0]), w2 = add(P, [0, 2, 0]);
    let axis, dir;
    if (d[0] === 1) { axis = 'z'; dir = 1; } else if (d[0] === -1) { axis = 'z'; dir = -1; }
    else if (d[2] === 1) { axis = 'x'; dir = -1; } else { axis = 'x'; dir = 1; }
    const diag = [add(add(P, [0, 1, 0]), d, -1), add(add(P, [0, 2, 0]), d, -1), add(add(P, [0, 1, 0]), d, -2)];
    if (!this.clear([q1, q2, P, w1, w2, ...diag, add(P, d)])) return false;
    [q1, q2, P, w1, w2, ...diag].forEach((c) => this.claim(c));
    this.mechs.push({
      kind: 'wall', before: this.blocks.length,
      type: 'rotate', axis, dir, pivot: P, states: 2, pingpong: true,
      blocks: [P, w1, w2],
      handle: [P[0] + 0.5, P[1] - 0.5, P[2] + 1.03],
    });
    this.pillar(P, this.int(2, 3));
    this.p = P;
    this.shifted = false;
    return this.walk(this.int(1, 2), false);
  }
}

const NOUNS = ['Torre', 'Scala', 'Soglia', 'Ponte', 'Chiostro', 'Loggia', 'Arco', 'Cortile', 'Belvedere', 'Giardino',
  'Sentiero', 'Varco', 'Terrazza', 'Rampa', 'Colonnato', 'Portico', 'Bastione', 'Cupola', 'Pozzo', 'Balcone',
  'Faro', 'Labirinto', 'Osservatorio', 'Approdo', 'Campanile'];
const COMPS = ['del vento', "d'ambra", 'delle nuvole', 'del silenzio', 'della sera', 'di sale', 'delle lanterne',
  'del mattino', 'di vetro', 'dei ricordi', "dell'eco", 'di cenere', 'della luna', 'del sogno', 'delle stelle',
  'di rame', "dell'alba", 'della nebbia', 'del tramonto', 'di carta', 'delle maree', 'di ardesia', 'del ritorno'];
export const PALETTE_ORDER = ['alba', 'salvia', 'corallo', 'menta', 'vespro', 'ardesia'];

// Parametri per il livello n (0 = primo generato). target è il punteggio di difficoltà cercato.
export function difficulty(n) {
  const mechs = Math.min(5, 2 + Math.floor(n / 18));
  const kinds = n < 5 ? ['bridge', 'lift', 'turntable'] : ['bridge', 'lift', 'wall', 'turntable', 'turntable'];
  const shiftChance = Math.min(0.6, 0.15 + n * 0.008);
  const target = 2.5 + n * 0.14;
  const backBias = Math.min(1, n / 60);
  const plateChance = n < 2 ? 0 : Math.min(0.5, 0.25 + n * 0.004);
  const stairChance = 0.35;
  return { mechs, kinds, shiftChance, target, levers: true, backBias, plateChance, stairChance };
}

// Difficoltà: azionamenti minimi + cambi di meccanismo nella soluzione migliore
// (più si deve alternare e tornare indietro, più il livello è impegnativo).
export function score(moves) {
  let switches = 0;
  for (let i = 1; i < moves.length; i++) if (moves[i] !== moves[i - 1]) switches++;
  return moves.length + switches;
}

export function compose(R, diff) {
  const b = new Builder(R);
  if (!b.walk(b.int(1, 2))) return null;
  for (let m = 0; m < diff.mechs; m++) {
    if (R() < diff.shiftChance) b.shift();
    let ok = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt++) {
      const kind = b.pick(diff.kinds);
      ok = b[kind]();
      if (!ok && attempt === 1) b.d = b.pick(perps(b.d));
    }
    if (!ok) return null;
    if (R() < diff.stairChance) { if (!b.stairs() && !b.walk(b.int(1, 2))) return null; }
    else if (R() < 0.6 && !b.walk(b.int(1, 2))) return null;
  }
  if (R() < diff.shiftChance) b.shift();
  if (!b.walk(b.int(1, 2))) return null;
  const goal = b.p;
  if (diff.levers && !b.levers(diff.backBias, diff.plateChance || 0)) return null;
  return {
    start: [0, 0, 0],
    goal,
    blocks: b.blocks.map((p) => p.slice()),
    pillars: b.pillars,
    mechs: b.mechs.map(({ kind, before, ...m }) => m),
  };
}

// Controlli di qualità; restituisce il motivo dello scarto o null se va bene.
export function reject(def, minSteps) {
  let world;
  try { world = buildWorld(def); } catch (e) { return 'costruzione'; }
  const r = solve(world, 20000);
  if (r.steps < 0) return 'irrisolvibile';
  if (r.steps < minSteps) return 'troppo facile';
  for (let mi = 0; mi < world.mechs.length; mi++) if (solve(world, 20000, mi).steps >= 0) return 'meccanismo inutile';
  // dimensioni sullo schermo: il livello deve stare in un iPhone in verticale
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const combos = allStates(world, 256);
  for (const st of combos) {
    const seen = new Set();
    for (const b of world.blocks) {
      const p = settledPos(world, b, st);
      const k = key3(p);
      if (seen.has(k)) return 'sovrapposizione';
      seen.add(k);
      for (const c of [[0, 1, 0], [1, 1, 1], [1, 0, 1], [0, 0, 1], [1, 0, 0], [1, 1, 0], [0, 1, 1]]) {
        const s = projectUnit([p[0] + c[0], p[1] + c[1], p[2] + c[2]]);
        minX = Math.min(minX, s[0]); maxX = Math.max(maxX, s[0]);
        minY = Math.min(minY, s[1]); maxY = Math.max(maxY, s[1]);
      }
    }
  }
  // lungo la soluzione, le piastrelle della zona in cui si muove il viandante devono essere visibili
  {
    const st = world.mechs.map((m) => m.initial);
    let g = computeGraph(world, st);
    let zone = component(g, world.startBlock);
    const barrier = plateBarrier(world);
    zone = component(g, world.startBlock, barrier);
    const covered = (z) => hiddenTiles(world, st).some((h) => z.has(h));
    if (covered(zone)) return 'piastrella coperta';
    for (let k = 0; k < r.moves.length; k++) {
      const mi = r.moves[k];
      st[mi] = (st[mi] + 1) % world.mechs[mi].n;
      g = computeGraph(world, st);
      const m = world.mechs[mi];
      const next = new Set();
      const from = m.leverBlock >= 0 || m.plateBlock >= 0 ? [r.stands[k]] : [...zone];
      for (const b of from) for (const x of component(g, b, barrier)) next.add(x);
      if (covered(new Set([...zone, ...next]))) return 'piastrella coperta';
      zone = next;
    }
  }
  if (maxX - minX > 11 || maxY - minY > 19) return 'troppo grande';
  // manovelle: lontane dal sentiero e tra loro
  const g = computeGraph(world, world.mechs.map((m) => m.initial));
  const tops = [...g.neighbors.keys()].map((i) => {
    const p = g.pos[i];
    return projectUnit([p[0] + 0.5, p[1] + 1, p[2] + 0.5]);
  });
  const handles = world.mechs.map((m) => (m.handle ? projectUnit(m.handle) : [1e9, 1e9]));
  for (let i = 0; i < handles.length; i++) {
    if (world.mechs[i].plateBlock >= 0) {
      const pb = world.mechs[i].plateBlock;
      if (!g.neighbors.has(pb)) return 'pulsante non calpestabile';
      if (pb === world.goalBlock || pb === world.startBlock) return 'pulsante sulla meta';
      if (world.mechs.some((o, j) => j !== i && (o.leverBlock === pb || o.plateBlock === pb))) return 'pulsanti sovrapposti';
      continue;
    }
    if (world.mechs[i].leverBlock >= 0) {
      if (!g.neighbors.has(world.mechs[i].leverBlock)) return 'leva non calpestabile';
      if (world.mechs.some((o, j) => j !== i && o.leverBlock === world.mechs[i].leverBlock)) return 'leve sovrapposte';
      if (world.mechs[i].leverBlock === world.goalBlock) return 'leva sulla meta';
      continue;
    }
    if (tops.some((t) => Math.hypot(t[0] - handles[i][0], t[1] - handles[i][1]) < 0.75)) return 'manovella sul sentiero';
    for (let j = 0; j < i; j++) if (Math.hypot(handles[i][0] - handles[j][0], handles[i][1] - handles[j][1]) < 1) return 'manovelle vicine';
  }
  return null;
}

// Genera il livello numero n (deterministico): prova molti candidati validi e tiene
// quello col punteggio più vicino all'obiettivo di difficoltà.
export function generateLevel(n, maxTries = 2500) {
  const diff = difficulty(n);
  let best = null, valid = 0;
  for (let t = 0; t < maxTries; t++) {
    const R = rng(n * 100003 + t * 7919 + 17);
    const def = compose(R, diff);
    if (!def) continue;
    if (reject(def, diff.mechs)) continue;
    valid++;
    const r = solve(buildWorld(def));
    const sc = score(r.moves);
    const gap = Math.abs(sc - diff.target);
    if (!best || gap < best.gap || (gap === best.gap && sc > best.score)) best = { def, score: sc, steps: r.steps, t, gap };
    if (valid >= 40 || (best.gap <= 0.5 && valid >= 10)) break;
  }
  if (!best) return null;
  return {
    palette: PALETTE_ORDER[Math.floor(n / 10) % PALETTE_ORDER.length],
    generated: { seed: best.t, steps: best.steps, score: best.score, target: Math.round(diff.target * 10) / 10 },
    ...best.def,
  };
}

export function levelName(R, usedNames) {
  let name;
  for (let k = 0; k < 200; k++) {
    name = NOUNS[Math.floor(R() * NOUNS.length)] + ' ' + COMPS[Math.floor(R() * COMPS.length)];
    if (!usedNames.has(name)) break;
  }
  usedNames.add(name);
  return name;
}
