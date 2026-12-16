// Verifica che ogni livello sia risolvibile e segnala blocchi sovrapposti.
// Uso: node tools/check-levels.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildWorld, solve, settledPos, key3, computeGraph } from '../src/world.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const levels = JSON.parse(readFileSync(join(root, 'levels/levels.json'), 'utf8')).levels;

let failed = 0;
levels.forEach((def, i) => {
  const label = `${String(i + 1).padStart(2, '0')} ${def.name}`;
  try {
    const world = buildWorld(def);
    const start = world.mechs.map((m) => m.initial);
    const g0 = computeGraph(world, start);
    if (!g0.neighbors.has(world.startBlock)) throw new Error('la partenza non è calpestabile');
    if (g0.neighbors.has(world.goalBlock) && [...g0.neighbors.keys()].length && solve(world).steps === 0) {
      // risolvibile senza toccare nulla: va bene solo se il livello non ha meccanismi
      if (world.mechs.length) throw new Error('si risolve senza azionare nessun meccanismo');
    }
    // sovrapposizioni in ogni combinazione di stati (fino a 4 meccanismi)
    const combos = [[]];
    for (const m of world.mechs) {
      const next = [];
      for (const c of combos) for (let s = 0; s < m.n; s++) next.push(c.concat(s));
      combos.splice(0, combos.length, ...next);
    }
    const overlaps = new Set();
    for (const st of combos) {
      const seen = new Map();
      world.blocks.forEach((b, bi) => {
        const k = key3(settledPos(world, b, st));
        if (seen.has(k) && (world.blocks[seen.get(k)].mech >= 0 || b.mech >= 0)) overlaps.add(`stati [${st}] in ${k}`);
        seen.set(k, bi);
      });
    }
    const r = solve(world);
    if (r.steps < 0) throw new Error(r.truncated ? 'ricerca troppo lunga' : 'impossibile da risolvere');
    const warn = overlaps.size ? `  ⚠ blocchi sovrapposti: ${[...overlaps].slice(0, 3).join('; ')}${overlaps.size > 3 ? ' …' : ''}` : '';
    console.log(`✓ ${label}: ${r.steps} azionamenti (${r.moves.map((m) => 'M' + m).join(' ') || '-'})${warn}`);
  } catch (e) {
    failed++;
    console.log(`✗ ${label}: ${e.message}`);
  }
});
console.log(failed ? `\n${failed} livelli con problemi` : `\nTutti i ${levels.length} livelli sono risolvibili`);
process.exit(failed ? 1 : 0);
