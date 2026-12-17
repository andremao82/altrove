// Logica pura del mondo di Altrove: nessun accesso al DOM, usata sia dal gioco
// sia dal risolutore in tools/check-levels.mjs.
//
// Coordinate: ogni blocco è un cubo unitario con angolo minimo in (x, y, z), y verso l'alto.
// La telecamera è ortografica e guarda lungo (-1,-1,-1): due punti che differiscono per
// un multiplo di (1,1,1) cadono nello stesso punto dello schermo. Su questo si basa
// l'illusione: due blocchi sono "vicini" se lo sono sullo schermo, non nello spazio.

export const key3 = (p) => p[0] + ',' + p[1] + ',' + p[2];

// Cella dello schermo di un blocco: togliendo la componente (1,1,1) resta la posizione visiva.
export const cellOf = (p) => [p[0] - p[1], p[2] - p[1]];
export const depthOf = (p) => p[0] + p[1] + p[2];

export function rotatePoint(p, c, axis, ang) {
  const s = Math.sin(ang), co = Math.cos(ang);
  const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
  let r;
  if (axis === 'y') r = [x * co + z * s, y, -x * s + z * co];
  else if (axis === 'x') r = [x, y * co - z * s, y * s + z * co];
  else r = [x * co - y * s, x * s + y * co, z];
  return [r[0] + c[0], r[1] + c[1], r[2] + c[2]];
}

export function rotateVec(v, axis, ang) {
  return rotatePoint(v, [0, 0, 0], axis, ang);
}

// scale: direzione in cui salgono (la parte alta è verso quel lato)
export const STAIR_DIRS = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// ---------------------------------------------------------------------------
// Costruzione del mondo da una definizione di livello (JSON)

function expandSpec(spec, out, extra) {
  const opt = (o) => Object.assign({}, extra, o || {});
  for (const b of spec.blocks || []) out.push({ p: b.slice(0, 3), ...opt(b[3]) });
  for (const b of spec.boxes || []) {
    const [x1, y1, z1, x2, y2, z2, o] = b;
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
        for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) out.push({ p: [x, y, z], ...opt(o) });
  }
  // pilastro: [x, y, z, lunghezza] -> blocchi decorativi sotto (x, y, z)
  for (const b of spec.pillars || []) {
    const [x, y, z, len, o] = b;
    for (let i = 1; i <= len; i++) out.push({ p: [x, y - i, z], walk: false, tone: 'pillar', ...opt(o) });
  }
}

export function buildWorld(def) {
  const blocks = [];
  const pushAll = (list, mech, bias) => {
    for (const b of list) {
      blocks.push({
        base: b.p,
        walk: b.walk !== false,
        bias: (b.bias || 0) + (bias || 0),
        tone: b.tone || (mech >= 0 ? 'mech' : 'stone'),
        stair: b.stair ? STAIR_DIRS[b.stair] : null,
        mech,
      });
    }
  };
  const statics = [];
  expandSpec(def, statics, {});
  pushAll(statics, -1, 0);

  const mechs = (def.mechs || []).map((m, mi) => {
    const list = [];
    expandSpec(m, list, {});
    pushAll(list, mi, m.bias);
    const n = m.type === 'slide' ? m.offsets.length : (m.states || 4);
    return {
      type: m.type,
      axis: m.axis || 'y',
      pivot: m.pivot ? [m.pivot[0] + 0.5, m.pivot[1] + 0.5, m.pivot[2] + 0.5] : null,
      offsets: m.offsets || null,
      n,
      dir: m.dir || 1,
      // pingpong: dall'ultimo stato torna indietro invece di completare il giro
      pingpong: !!m.pingpong,
      initial: m.state || 0,
      state: m.state || 0,
      handle: m.lever ? [m.lever[0] + 0.5, m.lever[1] + 1, m.lever[2] + 0.5] : m.plate ? null : (m.handle || null),
      // leva: il meccanismo si aziona solo stando su questa piastrella
      lever: m.lever || null,
      leverBlock: -1,
      // pulsante a pressione: il meccanismo avanza ogni volta che il viandante ci sale sopra
      plate: m.plate || null,
      plateBlock: -1,
      anim: null, // { from, to, t }
    };
  });

  const world = { def, blocks, mechs, start: def.start, goal: def.goal };
  world.goalBlock = findBlockAt(world, def.goal);
  world.startBlock = findBlockAt(world, def.start);
  if (world.goalBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco alla meta ${def.goal}`);
  if (world.startBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco alla partenza ${def.start}`);
  for (const m of world.mechs) {
    if (!m.lever) continue;
    m.leverBlock = world.blocks.findIndex((b) => b.mech < 0 && key3(b.base) === key3(m.lever));
    if (m.leverBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco fisso per la leva ${m.lever}`);
  }
  world.plates = new Map();
  world.mechs.forEach((m, mi) => {
    if (!m.plate) return;
    m.plateBlock = world.blocks.findIndex((b) => b.mech < 0 && !b.stair && key3(b.base) === key3(m.plate));
    if (m.plateBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco fisso per il pulsante ${m.plate}`);
    world.plates.set(m.plateBlock, mi);
  });
  return world;
}

export function resetWorld(world) {
  for (const m of world.mechs) { m.state = m.initial; m.anim = null; }
}

function findBlockAt(world, p) {
  const k = key3(p);
  return world.blocks.findIndex((b) => key3(settledPos(world, b)) === k);
}

// ---------------------------------------------------------------------------
// Trasformazioni dei meccanismi

// Angolo (o fase) continuo di un meccanismo, contando l'animazione in corso.
export function mechPhase(m) {
  if (!m.anim) return m.state;
  return m.anim.from + (m.anim.to - m.anim.from) * ease(Math.min(1, m.anim.t));
}

export function transformPoint(m, p, phase) {
  if (m.type === 'rotate') return rotatePoint(p, m.pivot, m.axis, phase * m.dir * Math.PI / 2);
  // slide: fase tra due indici di offsets
  const i = Math.floor(phase), f = phase - i;
  const a = m.offsets[((i % m.n) + m.n) % m.n], b = m.offsets[(((i + 1) % m.n) + m.n) % m.n];
  return [p[0] + a[0] + (b[0] - a[0]) * f, p[1] + a[1] + (b[1] - a[1]) * f, p[2] + a[2] + (b[2] - a[2]) * f];
}

export function transformVec(m, v, phase) {
  if (m.type === 'rotate') return rotateVec(v, m.axis, phase * m.dir * Math.PI / 2);
  return v;
}

// Posizione intera di un blocco a meccanismi fermi, con gli stati dati (o quelli correnti).
export function settledPos(world, b, states) {
  if (b.mech < 0) return b.base;
  const m = world.mechs[b.mech];
  const s = states ? states[b.mech] : m.state;
  const c = transformPoint(m, [b.base[0] + 0.5, b.base[1] + 0.5, b.base[2] + 0.5], s);
  return [Math.round(c[0] - 0.5), Math.round(c[1] - 0.5), Math.round(c[2] - 0.5)];
}

// Un meccanismo può muoversi col viandante sopra solo se lo tiene in piedi.
export function canCarry(m) {
  return m.type === 'slide' || m.axis === 'y';
}

// ---------------------------------------------------------------------------
// Grafo dei percorsi: nodi = facce superiori visibili e libere; archi = vicinanza sullo schermo.

// Direzione di salita di una scala a meccanismi fermi (null se non è una scala o è inclinata).
function stairDir(world, b, states) {
  if (!b.stair) return null;
  if (b.mech < 0) return b.stair;
  const m = world.mechs[b.mech];
  const v = transformVec(m, b.stair, states ? states[b.mech] : m.state).map((x) => Math.round(x) || 0);
  return v[1] ? 'tilted' : v;
}

export function computeGraph(world, states) {
  const pos = world.blocks.map((b) => settledPos(world, b, states));
  const sdir = world.blocks.map((b) => stairDir(world, b, states));
  const occ = new Set(pos.map(key3));
  // per ogni cella dello schermo resta il blocco più vicino alla telecamera
  const front = new Map();
  pos.forEach((p, i) => {
    const c = cellOf(p);
    const k = c[0] + ',' + c[1];
    const d = depthOf(p) + world.blocks[i].bias;
    const cur = front.get(k);
    if (!cur || d > cur.d) front.set(k, { i, d, c });
  });
  const nodeAtCell = new Map();
  for (const [k, f] of front) {
    const b = world.blocks[f.i];
    const p = pos[f.i];
    if (sdir[f.i] === 'tilted') continue;
    if (b.walk && !occ.has(key3([p[0], p[1] + 1, p[2]]))) nodeAtCell.set(k, f.i);
  }
  const neighbors = new Map();
  for (const i of nodeAtCell.values()) neighbors.set(i, []);
  const link = (a, b) => {
    if (!neighbors.get(a).includes(b)) neighbors.get(a).push(b);
    if (!neighbors.get(b).includes(a)) neighbors.get(b).push(a);
  };
  const at = (x, z) => nodeAtCell.get(x + ',' + z);
  for (const [k, i] of nodeAtCell) {
    const c = front.get(k).c;
    const r = sdir[i];
    if (!r) {
      // piastrelle piane: vicine sullo schermo = collegate
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = at(c[0] + dx, c[1] + dz);
        if (j !== undefined && !sdir[j]) link(i, j);
      }
      continue;
    }
    // scala: si collega solo in cima e in fondo, lungo la sua direzione.
    // In cima: una piastrella piana nella cella successiva o un'altra scala uguale una cella più su.
    const same = (j) => j !== undefined && sdir[j] && sdir[j] !== 'tilted' && sdir[j][0] === r[0] && sdir[j][2] === r[2];
    const hi = at(c[0] + r[0], c[1] + r[2]);
    if (hi !== undefined && !sdir[hi]) link(i, hi);
    const hs = at(c[0] + r[0] - 1, c[1] + r[2] - 1);
    if (same(hs)) link(i, hs);
    // in fondo: una piastrella piana un gradino più in basso
    const lo = at(c[0] + 1 - r[0], c[1] + 1 - r[2]);
    if (lo !== undefined && !sdir[lo]) link(i, lo);
  }
  return { pos, neighbors };
}

// Percorso più breve; i nodi in avoid si attraversano solo se sono la destinazione.
export function findPath(graph, from, to, avoid) {
  if (from === to) return [from];
  if (!graph.neighbors.has(from) || !graph.neighbors.has(to)) return null;
  const prev = new Map([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of graph.neighbors.get(cur)) {
      if (prev.has(n)) continue;
      if (avoid && avoid.has(n) && n !== to) continue;
      prev.set(n, cur);
      if (n === to) {
        const path = [to];
        let c = cur;
        while (c !== -1) { path.unshift(c); c = prev.get(c); }
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}

// Zona raggiungibile camminando; i nodi in barrier (i pulsanti) non si attraversano
// liberamente perché salirci aziona qualcosa.
export function component(graph, from, barrier) {
  const seen = new Set([from]);
  const queue = [from];
  if (!graph.neighbors.has(from)) return seen;
  while (queue.length) {
    const cur = queue.shift();
    for (const n of graph.neighbors.get(cur)) {
      if (seen.has(n) || (barrier && barrier.has(n))) continue;
      seen.add(n); queue.push(n);
    }
  }
  return seen;
}

// Piastrelle dei pulsanti attivi (escluso il meccanismo bloccato nelle prove).
export function plateBarrier(world, frozen = -1) {
  const set = new Set();
  world.mechs.forEach((m, mi) => { if (m.plateBlock >= 0 && mi !== frozen) set.add(m.plateBlock); });
  return set;
}

// ---------------------------------------------------------------------------
// Risolutore: ricerca in ampiezza su (stati dei meccanismi, zona raggiungibile).
// Restituisce il numero minimo di azionamenti, o -1 se il livello è impossibile.

export function solve(world, maxStates = 200000, frozen = -1) {
  const start = world.mechs.map((m) => m.initial);
  const startKey = (s, comp) => s.join(',') + '|' + Math.min(...comp);
  const barrier = plateBarrier(world, frozen);
  const zone = (g, from) => component(g, from, barrier);
  const cache = new Map();
  const graphOf = (s) => {
    const k = s.join(',');
    let g = cache.get(k);
    if (!g) { g = computeGraph(world, s); cache.set(k, g); }
    return g;
  };
  const comp0 = zone(graphOf(start), world.startBlock);
  const seen = new Set([startKey(start, comp0)]);
  let frontier = [{ states: start, comp: comp0, moves: [], stands: [] }];
  let explored = 0;
  while (frontier.length) {
    const next = [];
    const push = (node, mi, ns, comp, stand) => {
      const k = startKey(ns, comp);
      if (seen.has(k)) return;
      seen.add(k);
      next.push({ states: ns, comp, moves: node.moves.concat(mi), stands: node.stands.concat(stand) });
    };
    for (const node of frontier) {
      if (node.comp.has(world.goalBlock)) return { steps: node.moves.length, moves: node.moves, stands: node.stands };
      if (++explored > maxStates) return { steps: -1, moves: [], truncated: true };
      for (let mi = 0; mi < world.mechs.length; mi++) {
        if (mi === frozen) continue;
        const m = world.mechs[mi];
        const ns = node.states.slice();
        ns[mi] = (ns[mi] + 1) % m.n;
        if (m.plateBlock >= 0) {
          // pulsante: ci si sale da una piastrella vicina della zona, e lì si resta
          const nb = graphOf(node.states).neighbors.get(m.plateBlock);
          if (!nb || !nb.some((x) => x !== m.plateBlock && node.comp.has(x))) continue;
          push(node, mi, ns, zone(graphOf(ns), m.plateBlock), m.plateBlock);
          continue;
        }
        const g = graphOf(ns);
        if (m.leverBlock >= 0) {
          // con la leva il viandante deve raggiungerla e restarci sopra
          if (!node.comp.has(m.leverBlock)) continue;
          push(node, mi, ns, zone(g, m.leverBlock), m.leverBlock);
          continue;
        }
        // manovella libera: il viandante può stare su un blocco qualsiasi della zona,
        // purché il meccanismo non lo ribalti; dove si trova cambia la zona che ottiene dopo
        const done = new Set();
        for (const bi of node.comp) {
          if (world.blocks[bi].mech === mi && !canCarry(m)) continue;
          if (done.has(bi)) continue;
          const comp = zone(g, bi);
          for (const x of comp) done.add(x);
          push(node, mi, ns, comp, bi);
        }
      }
    }
    frontier = next;
  }
  return { steps: -1, moves: [] };
}

// ---------------------------------------------------------------------------
// Controlli di qualità usati dal generatore e da check-levels

const C30 = Math.cos(Math.PI / 6);
export const projectUnit = (p) => [(p[0] - p[2]) * C30, (p[0] + p[2]) * 0.5 - p[1]];

// sagoma esagonale di un cubo visto lungo (1,1,1)
const HEX = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]];

function inConvex(pt, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const cr = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]);
    if (Math.abs(cr) < 1e-9) return false; // sul bordo: non coperto
    const s = cr > 0 ? 1 : -1;
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

// Inviluppo convesso (ordinato) di punti 2D.
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Altezza (0..1) della rampa di una scala nel punto (a, b) della sua base.
export function rampHeight(r, a, b) {
  return r[0] > 0 ? a : r[0] < 0 ? 1 - a : r[2] > 0 ? b : 1 - b;
}

// Piastrelle calpestabili coperte (anche in parte) da blocchi disegnati dopo,
// con l'ordine del renderer: profondità + bias, a parità l'altezza.
export function hiddenTiles(world, states) {
  const g = computeGraph(world, states);
  const pos = g.pos;
  const sdir = world.blocks.map((b) => stairDir(world, b, states));
  const depth = pos.map((p, i) => depthOf(p) + world.blocks[i].bias);
  const shape = pos.map((p, i) => {
    const r = sdir[i];
    if (!r || r === 'tilted') return HEX.map((c) => projectUnit([p[0] + c[0], p[1] + c[1], p[2] + c[2]]));
    // scala: base più il bordo alto della rampa
    const v = [];
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      v.push(projectUnit([p[0] + a, p[1], p[2] + b]));
      if (rampHeight(r, a, b) > 0) v.push(projectUnit([p[0] + a, p[1] + 1, p[2] + b]));
    }
    return hull(v);
  });
  const hidden = [];
  for (const i of g.neighbors.keys()) {
    const p = pos[i];
    const r = sdir[i];
    const h = (a, b) => (r ? rampHeight(r, a, b) : 1);
    const top = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => projectUnit([p[0] + a, p[1] + h(a, b), p[2] + b]));
    const c = projectUnit([p[0] + 0.5, p[1] + h(0.5, 0.5), p[2] + 0.5]);
    const samples = [c, ...top.map((v) => [c[0] + (v[0] - c[0]) * 0.6, c[1] + (v[1] - c[1]) * 0.6])];
    for (let j = 0; j < pos.length; j++) {
      if (j === i) continue;
      const later = depth[j] > depth[i] || (depth[j] === depth[i] && pos[j][1] > p[1]);
      if (!later) continue;
      if (samples.some((s) => inConvex(s, shape[j]))) { hidden.push(i); break; }
    }
  }
  return hidden;
}

// Tutte le combinazioni di stati dei meccanismi (per livelli piccoli).
export function allStates(world, limit = 512) {
  let combos = [[]];
  for (const m of world.mechs) {
    const next = [];
    for (const c of combos) for (let s = 0; s < m.n; s++) next.push(c.concat(s));
    combos = next;
    if (combos.length > limit) return combos.slice(0, limit);
  }
  return combos;
}
