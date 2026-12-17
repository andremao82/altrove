# Altrove

Puzzle isometrico con geometrie impossibili, come gioco web installabile (PWA) per iPhone.
Non usa librerie esterne: è HTML, CSS e JavaScript con Canvas 2D.

## Struttura

| File | Cosa contiene |
|---|---|
| `src/world.js` | Logica pura: blocchi, meccanismi, grafo dei percorsi basato sullo schermo, risolutore |
| `src/render.js` | Disegno isometrico, palette, viandante, meta, manovelle |
| `src/game.js` | Ciclo di gioco, tocchi, schermate, salvataggio dei progressi |
| `src/audio.js` | Suoni sintetizzati con WebAudio |
| `levels/levels.json` | Tutti i livelli |
| `tools/check-levels.mjs` | Controlla che ogni livello sia risolvibile |
| `tools/make-icons.py` | Rigenera le icone |

## L'idea alla base

La telecamera è ortografica e guarda lungo (1,1,1). Due blocchi sono collegati se le loro
celle **sullo schermo** sono vicine (cella = `(x − y, z − y)`), anche se nello spazio sono lontani.
Ruotando o spostando un meccanismo cambiano le celle, e con loro i percorsi.

## Provarlo

```bash
python3 -m http.server 8000 --bind 0.0.0.0
```

Poi apri `http://localhost:8000` sul Mac. `?livello=N` apre direttamente un livello.

## Aggiungere un livello

Aggiungi un oggetto a `levels/levels.json`:

- `start`, `goal`: blocchi di partenza e arrivo `[x, y, z]`
- `blocks`: blocchi singoli `[x, y, z, {opzioni}]`; `boxes`: riempimenti `[x1,y1,z1,x2,y2,z2]`
- `pillars`: colonne decorative `[x, y, z, lunghezza]` sotto un blocco
- `mechs`: meccanismi
  - `rotate`: `axis` (`x`, `y`, `z`), `pivot`, `state` iniziale, `states` (default 4), `pingpong`
  - `slide`: `offsets`, elenco di spostamenti tra cui alternare
  - `handle`: punto `[x, y, z]` dove disegnare la manovella
  - `lever`: `[x, y, z]` di una piastrella fissa; il meccanismo si aziona solo stando lì
  - `plate`: `[x, y, z]` di una piastrella fissa con un **pulsante a pressione**: ogni volta che
    il viandante ci sale, il meccanismo avanza di uno stato (il viandante si ferma sul pulsante, e
    quando cammina altrove lo evita se può)
- `palette`: `alba`, `salvia`, `corallo`, `ardesia`, `menta`, `vespro`

Opzioni dei blocchi: `walk: false` (non calpestabile), `bias` (corregge l'ordine di disegno),
`stair: "-x"` (una **scala** che sale verso quel lato: `+x`, `-x`, `+z`, `-z`). Una scala collega
solo la piastrella un piano più in basso dal lato opposto e quella alla stessa altezza in cima,
oppure altre scale nella stessa direzione. Le scale che salgono verso `-x` o `-z` non coprono mai il
viandante. Una scala può far parte di un meccanismo e gira con lui.
Le coordinate dei blocchi di un meccanismo si scrivono per lo stato 0.

Poi verifica:

```bash
node tools/check-levels.mjs
```

## Livelli generati automaticamente

```bash
node tools/generate-levels.mjs 88
```

[src/generator.js](src/generator.js) compone ogni livello a pezzi: camminate, ponti girevoli,
ascensori, piattaforme girevoli su cui farsi trasportare, muri che si abbassano, scale, ponti il
cui braccio è una scala che sale di un piano e salti di prospettiva (il sentiero continua più
vicino alla telecamera, ma sullo schermo sembra attaccato).

Ponti e muri diventano **leve**: si azionano solo stando sulla loro piastrella, che il generatore
mette in una zona già attraversata, a volte molto indietro o in una nicchia. Nei livelli a mano le
leve si scrivono con `"lever": [x, y, z]` al posto di `"handle"`. Dal terzo livello generato
alcune diventano **pulsanti a pressione**, a volte proprio sul sentiero: passarci sopra muove il
meccanismo, quindi conta quante volte ci si sale.

Per ogni livello il generatore prova molti candidati validi e tiene quello il cui punteggio di
difficoltà (azionamenti minimi + cambi di meccanismo nella soluzione) è più vicino all'obiettivo,
che cresce da 2,5 a circa 15. Ogni candidato viene scartato se:

- non si risolve, o si risolve con troppe poche mosse;
- c'è un meccanismo che non serve;
- una piastrella della zona in cui si muove il viandante è coperta da un altro blocco, lungo la soluzione;
- una manovella sta sopra il sentiero o troppo vicina a un'altra;
- è troppo grande per lo schermo di un iPhone.

La difficoltà cresce col numero del livello (più meccanismi, più salti di prospettiva).
Il risultato è deterministico: rilanciando si ottengono gli stessi livelli, salvati in
`levels/generated.json` e caricati dopo quelli fatti a mano.

Dopo ogni modifica pubblicata, cambia `VERSION` in `sw.js` e il suffisso `?v=` dei file in
`index.html`, `src/game.js`, `src/render.js` e `sw.js`, così iPhone e browser non usano copie vecchie.
