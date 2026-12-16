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
- `palette`: `alba`, `salvia`, `corallo`, `ardesia`, `menta`, `vespro`

Opzione dei blocchi: `walk: false` (non calpestabile), `bias` (corregge l'ordine di disegno).
Le coordinate dei blocchi di un meccanismo si scrivono per lo stato 0.

Poi verifica:

```bash
node tools/check-levels.mjs
```

Dopo ogni modifica pubblicata, cambia `VERSION` in `sw.js` per aggiornare la copia offline.
