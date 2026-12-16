// Verifica che ogni livello sia risolvibile e segnala difetti.
// Uso: node tools/check-levels.mjs        (tutti i livelli)
//      node tools/check-levels.mjs -q     (solo problemi e riepilogo)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildWorld, solve, settledPos, key3, computeGraph, hiddenTiles, allStates } from '../src/world.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quiet = process.argv.includes('-q');
const load = (f) => (existsSync(join(root, f)) ? JSON.parse(readFileSync(join(root, f), 'utf8')).levels : []);
const levels = [...load('levels/levels.json'), ...load('levels/generated.json')];

let failed = 0, warned = 0;
levels.forEach((def, i) => {
  const label = `${String(i + 1).padStart(3, '0')} ${def.name}`;
  try {
    const world = buildWorld(def);
    const start = world.mechs.map((m) => m.initial);
    const g0 = computeGraph(world, start);
    if (!g0.neighbors.has(world.startBlock)) throw new Error('la partenza non è calpestabile');
    const r = solve(world);
    if (r.steps < 0) throw new Error(r.truncated ? 'ricerca troppo lunga' : 'impossibile da risolvere');
    if (world.mechs.length && r.steps === 0) throw new Error('si risolve senza azionare nessun meccanismo');

    const warns = [];
    const combos = allStates(world);
    const overlaps = new Set();
    const hidden = new Set();
    for (const st of combos) {
      const seen = new Map();
      world.blocks.forEach((b, bi) => {
        const k = key3(settledPos(world, b, st));
        if (seen.has(k) && (world.blocks[seen.get(k)].mech >= 0 || b.mech >= 0)) overlaps.add(k);
        seen.set(k, bi);
      });
      for (const h of hiddenTiles(world, st)) hidden.add(key3(settledPos(world, world.blocks[h], st)));
    }
    if (overlaps.size) warns.push(`blocchi sovrapposti in ${[...overlaps].slice(0, 3).join(' ')}`);
    if (hidden.size) warns.push(`piastrelle coperte in ${[...hidden].slice(0, 3).join(' ')}`);
    world.mechs.forEach((_, mi) => {
      if (solve(world, 200000, mi).steps >= 0) warns.push(`il meccanismo ${mi} non serve`);
    });
    if (warns.length) warned++;
    if (!quiet || warns.length) {
      console.log(`✓ ${label}: ${r.steps} azionamenti${warns.length ? '  ⚠ ' + warns.join('; ') : ''}`);
    }
  } catch (e) {
    failed++;
    console.log(`✗ ${label}: ${e.message}`);
  }
});
console.log(`\n${levels.length} livelli: ${levels.length - failed} risolvibili, ${failed} con errori, ${warned} con avvisi`);
process.exit(failed ? 1 : 0);
