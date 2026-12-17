// Genera i livelli automatici in levels/generated.json, a difficoltà crescente.
// Uso: node tools/generate-levels.mjs [quanti]   (default 88)
// Ogni livello è deterministico: rilanciando si ottengono gli stessi livelli.
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { cpus } from 'node:os';
import { generateLevel, levelName, rng } from '../src/generator.js';

const self = fileURLToPath(import.meta.url);

if (!isMainThread) {
  parentPort.on('message', (n) => parentPort.postMessage({ n, level: generateLevel(n) }));
} else {
  const root = join(dirname(self), '..');
  const count = parseInt(process.argv[2] || '88', 10);
  const handmade = JSON.parse(readFileSync(join(root, 'levels/levels.json'), 'utf8')).levels;
  const results = new Array(count);
  const t0 = Date.now();
  let nextN = 0, done = 0;

  await new Promise((resolve) => {
    const nWorkers = Math.min(cpus().length, count);
    for (let w = 0; w < nWorkers; w++) {
      const worker = new Worker(self);
      const feed = () => {
        if (nextN >= count) { worker.terminate(); return; }
        worker.postMessage(nextN++);
      };
      worker.on('message', ({ n, level }) => {
        results[n] = level;
        done++;
        const g = level?.generated;
        console.log(`${String(handmade.length + n + 1).padStart(3)}  ${g ? `difficoltà ${String(g.score).padStart(2)} (obiettivo ${g.target})  meccanismi ${level.mechs.length}  azionamenti ${g.steps}` : 'NESSUN LIVELLO VALIDO'}`);
        if (done === count) resolve();
        feed();
      });
      feed();
    }
  });

  // nomi assegnati alla fine, in ordine, così sono unici e stabili
  const used = new Set(handmade.map((l) => l.name));
  const R = rng(20261216);
  let plateHint = false;
  const levels = results.filter(Boolean).map((lv, i) => {
    let hint;
    if (i === 0) hint = 'Le leve si azionano stando sulla loro piastrella';
    else if (!plateHint && lv.mechs.some((m) => m.plate)) { plateHint = true; hint = 'Ogni volta che sali sul pulsante, qualcosa si muove'; }
    return { name: levelName(R, used), ...(hint ? { hint } : {}), ...lv };
  });
  writeFileSync(join(root, 'levels/generated.json'), JSON.stringify({ levels }) + '\n');
  console.log(`\n${levels.length}/${count} livelli scritti in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
