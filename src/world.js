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
      handle: m.handle || null,
      anim: null, // { from, to, t }
    };
  });

  const world = { def, blocks, mechs, start: def.start, goal: def.goal };
  world.goalBlock = findBlockAt(world, def.goal);
  world.startBlock = findBlockAt(world, def.start);
  if (world.goalBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco alla meta ${def.goal}`);
  if (world.startBlock < 0) throw new Error(`Livello "${def.name}": nessun blocco alla partenza ${def.start}`);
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

export function computeGraph(world, states) {
  const pos = world.blocks.map((b) => settledPos(world, b, states));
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
    if (b.walk && !occ.has(key3([p[0], p[1] + 1, p[2]]))) nodeAtCell.set(k, f.i);
  }
  const neighbors = new Map();
  for (const [k, i] of nodeAtCell) {
    const c = front.get(k).c;
    const list = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = nodeAtCell.get((c[0] + dx) + ',' + (c[1] + dz));
      if (j !== undefined) list.push(j);
    }
    neighbors.set(i, list);
  }
  return { pos, neighbors };
}

export function findPath(graph, from, to) {
  if (from === to) return [from];
  if (!graph.neighbors.has(from) || !graph.neighbors.has(to)) return null;
  const prev = new Map([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of graph.neighbors.get(cur)) {
      if (prev.has(n)) continue;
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

function component(graph, from) {
  const seen = new Set([from]);
  const queue = [from];
  if (!graph.neighbors.has(from)) return seen;
  while (queue.length) {
    const cur = queue.shift();
    for (const n of graph.neighbors.get(cur)) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Risolutore: ricerca in ampiezza su (stati dei meccanismi, zona raggiungibile).
// Restituisce il numero minimo di azionamenti, o -1 se il livello è impossibile.

export function solve(world, maxStates = 200000) {
  const start = world.mechs.map((m) => m.initial);
  const startKey = (s, comp) => s.join(',') + '|' + Math.min(...comp);
  const graph0 = computeGraph(world, start);
  const comp0 = component(graph0, world.startBlock);
  const seen = new Set([startKey(start, comp0)]);
  let frontier = [{ states: start, comp: comp0, moves: [] }];
  let explored = 0;
  while (frontier.length) {
    const next = [];
    for (const node of frontier) {
      if (node.comp.has(world.goalBlock)) return { steps: node.moves.length, moves: node.moves };
      if (++explored > maxStates) return { steps: -1, moves: [], truncated: true };
      // il viandante può stare su qualsiasi blocco della sua zona
      for (let mi = 0; mi < world.mechs.length; mi++) {
        const m = world.mechs[mi];
        const ns = node.states.slice();
        ns[mi] = (ns[mi] + 1) % m.n;
        const g = computeGraph(world, ns);
        // il viandante aziona il meccanismo stando su un blocco qualsiasi della zona,
        // purché il meccanismo non lo ribalti; dove si trova cambia la zona che ottiene dopo
        const done = new Set();
        for (const bi of node.comp) {
          if (world.blocks[bi].mech === mi && !canCarry(m)) continue;
          if (done.has(bi)) continue;
          const comp = component(g, bi);
          for (const x of comp) done.add(x);
          const k = startKey(ns, comp);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push({ states: ns, comp, moves: node.moves.concat(mi) });
        }
      }
    }
    frontier = next;
  }
  return { steps: -1, moves: [] };
}
