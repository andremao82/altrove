import { buildWorld, resetWorld, computeGraph, findPath, canCarry, depthOf } from './world.js?v=4';
import { Renderer } from './render.js?v=4';
import { unlock, sfx, toggleMute, isMuted } from './audio.js?v=4';

const STEP_TIME = 0.3;   // secondi per piastrella
const MECH_TIME = 0.6;   // secondi per un quarto di giro

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const renderer = new Renderer(canvas);

let levels = [];
let current = -1;
let world = null;
let graph = null;
let player = null;
let marker = null;
let won = false;
let wonAt = 0;
let time = 0;

const progress = {
  get unlocked() { return Math.max(1, parseInt(localStorage.getItem('altrove.unlocked') || '1', 10)); },
  set unlocked(v) { localStorage.setItem('altrove.unlocked', String(v)); },
};

// ---------------------------------------------------------------------------
// Livelli

async function loadLevels() {
  const [hand, gen] = await Promise.all(['levels/levels.json', 'levels/generated.json'].map((f) =>
    fetch(f, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { levels: [] })).catch(() => ({ levels: [] }))));
  levels = [...hand.levels, ...gen.levels];
}

function startLevel(i) {
  current = i;
  world = buildWorld(levels[i]);
  resetWorld(world);
  graph = computeGraph(world);
  player = { block: world.startBlock, path: [], next: -1, t: 0, dir: 1, pendingMech: -1 };
  won = false;
  marker = null;
  renderer.fit(world);
  document.body.classList.toggle('dark', !!renderer.pal.dark);
  $('level-num').textContent = `${toRoman(i + 1)}`;
  $('level-name').textContent = levels[i].name;
  $('level-hint').textContent = levels[i].hint || '';
  const title = $('level-title');
  title.classList.remove('show');
  void title.offsetWidth;
  title.classList.add('show');
  showScreen('play');
}

function toRoman(n) {
  const r = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, l] of r) while (n >= v) { s += l; n -= v; }
  return s;
}

// ---------------------------------------------------------------------------
// Aggiornamento

function anyMechMoving() { return world.mechs.some((m) => m.anim); }

function update(dt) {
  if (!world) return;
  for (const m of world.mechs) {
    if (!m.anim) continue;
    m.anim.t += dt / MECH_TIME;
    if (m.anim.t >= 1) {
      m.state = ((m.anim.to % m.n) + m.n) % m.n;
      m.anim = null;
      graph = computeGraph(world);
    }
  }
  if (player.next >= 0) {
    player.t += dt / STEP_TIME;
    if (player.t >= 1) {
      player.block = player.next;
      player.next = -1;
      player.t = 0;
      sfx.step();
      if (player.block === world.goalBlock) return win();
      // pulsante a pressione: si ferma lì e il meccanismo collegato si muove
      if (world.plates.has(player.block)) {
        player.path = [];
        player.pendingMech = -1;
        press(world.plates.get(player.block));
        return;
      }
      advance();
      // arrivato sulla leva: la aziona
      if (player.next < 0 && player.pendingMech >= 0) {
        const mi = player.pendingMech;
        player.pendingMech = -1;
        if (player.block === world.mechs[mi].leverBlock) activate(mi);
      }
    }
  }
}

function advance() {
  if (!player.path.length) return;
  const n = player.path.shift();
  // il percorso può essere cambiato: controlla che il passo sia ancora valido
  if (!(graph.neighbors.get(player.block) || []).includes(n)) { player.path = []; return; }
  player.next = n;
  player.t = 0;
  const a = renderer.project(renderer.topCentre(world, player.block));
  const b = renderer.project(renderer.topCentre(world, n));
  if (Math.abs(b[0] - a[0]) > 1) player.dir = b[0] > a[0] ? 1 : -1;
}

function win() {
  won = true;
  wonAt = time;
  sfx.win();
  if (current + 2 > progress.unlocked) progress.unlocked = Math.min(levels.length, current + 2);
  setTimeout(() => {
    $('done-name').textContent = levels[current].name;
    $('btn-next').style.display = current + 1 < levels.length ? '' : 'none';
    $('done-last').style.display = current + 1 < levels.length ? 'none' : '';
    showScreen('done');
  }, 1400);
}

// ---------------------------------------------------------------------------
// Disegno

function playerScene() {
  const a = renderer.topCentre(world, player.block);
  const da = renderer.blockDepth(world, player.block);
  let p = a, depth = da;
  if (player.next >= 0) {
    const b = renderer.topCentre(world, player.next);
    const t = player.t;
    const pa = renderer.project(a), pb = renderer.project(b);
    const db = renderer.blockDepth(world, player.next);
    return { x: pa[0] + (pb[0] - pa[0]) * t, y: pa[1] + (pb[1] - pa[1]) * t, depth: Math.max(da, db) + 0.99, dir: player.dir, walking: true };
  }
  const sp = renderer.project(p);
  return { x: sp[0], y: sp[1], depth: depth + 0.99, dir: player.dir, walking: false };
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  update(dt);
  if (world) {
    const pressed = player.next >= 0 && player.t > 0.5 ? player.next : player.block;
    renderer.draw(world, { graph, player: playerScene(), time, goalReached: won, marker, pressed });
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Input

function onTap(x, y) {
  if (!world || won || screen !== 'play') return;
  const hit = renderer.hitTest(x, y);
  if (!hit) return;
  if (hit.handle !== undefined) return requestActivate(hit.handle);
  if (anyMechMoving()) return;
  player.pendingMech = -1;
  const target = hit.block;
  const from = player.next >= 0 ? player.next : player.block;
  const path = graph.neighbors.has(target) ? route(from, target) : null;
  // un blocco di un meccanismo che non si può raggiungere fa da manovella
  const mech = world.blocks[target].mech;
  if (!path && mech >= 0 && world.mechs[mech].handle && player.next < 0) return requestActivate(mech);
  if (!graph.neighbors.has(target)) { marker = { x, y, t0: time, ok: false }; sfx.blocked(); return; }
  const tc = renderer.project(renderer.topCentre(world, target));
  if (!path) { marker = { x: tc[0], y: tc[1], t0: time, ok: false }; sfx.blocked(); return; }
  marker = { x: tc[0], y: tc[1], t0: time, ok: true };
  player.path = path.slice(1);
  if (player.next < 0) advance();
}

// Con una leva il viandante prima ci cammina sopra, poi la aziona.
function requestActivate(mi) {
  const m = world.mechs[mi];
  if (m.plateBlock >= 0) return;
  if (m.leverBlock < 0) return activate(mi);
  if (m.anim || anyMechMoving()) return;
  if (player.block === m.leverBlock && player.next < 0) return activate(mi);
  const from = player.next >= 0 ? player.next : player.block;
  const path = route(from, m.leverBlock);
  const tc = renderer.project(renderer.topCentre(world, m.leverBlock));
  if (!path) { marker = { x: tc[0], y: tc[1], t0: time, ok: false }; sfx.blocked(); return; }
  marker = { x: tc[0], y: tc[1], t0: time, ok: true };
  player.path = path.slice(1);
  player.pendingMech = mi;
  if (player.next < 0) advance();
}

function press(mi) {
  const m = world.mechs[mi];
  if (m.anim) { m.state = ((m.anim.to % m.n) + m.n) % m.n; m.anim = null; }
  const to = m.pingpong && m.state + 1 >= m.n ? 0 : m.state + 1;
  m.anim = { from: m.state, to, t: 0 };
  sfx.press();
}

// Percorso che evita i pulsanti, se possibile: salirci li aziona.
function route(from, to) {
  const avoid = new Set(world.plates.keys());
  return findPath(graph, from, to, avoid) || findPath(graph, from, to);
}

function activate(mi) {
  const m = world.mechs[mi];
  if (m.anim || player.next >= 0) return;
  const onIt = world.blocks[player.block].mech === mi;
  if (onIt && !canCarry(m)) { sfx.blocked(); return; }
  // lo stato torna nell'intervallo 0..n-1 alla fine dell'animazione
  const to = m.pingpong && m.state + 1 >= m.n ? 0 : m.state + 1;
  m.anim = { from: m.state, to, t: 0 };
  sfx.rotate();
}

let down = null;
canvas.addEventListener('pointerdown', (e) => { unlock(); down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14) onTap(e.clientX, e.clientY);
  down = null;
});

// ---------------------------------------------------------------------------
// Schermate

let screen = 'title';
function showScreen(name) {
  screen = name;
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('active', el.dataset.screen === name);
  document.body.dataset.screen = name;
}

function buildSelect() {
  const grid = $('level-grid');
  grid.innerHTML = '';
  const unlocked = progress.unlocked;
  levels.forEach((lv, i) => {
    if (i % 10 === 0) {
      const h = document.createElement('div');
      h.className = 'chapter';
      h.textContent = `Capitolo ${toRoman(i / 10 + 1)}`;
      grid.appendChild(h);
    }
    const b = document.createElement('button');
    const locked = i >= unlocked;
    b.className = 'level-btn' + (locked ? ' locked' : '');
    b.innerHTML = `<span class="n">${toRoman(i + 1)}</span><span class="t">${!locked ? lv.name : '· · ·'}</span>`;
    b.onclick = () => { if (locked) return; unlock(); sfx.tap(); startLevel(i); };
    // tenendo premuto un livello bloccato si recuperano i progressi fino a lì
    if (locked) {
      let timer = null;
      const cancel = () => { clearTimeout(timer); timer = null; };
      b.addEventListener('pointerdown', () => {
        timer = setTimeout(() => {
          timer = null;
          if (confirm(`Sbloccare tutti i livelli fino al ${toRoman(i + 1)}?`)) { progress.unlocked = i + 1; buildSelect(); }
        }, 900);
      });
      b.addEventListener('pointerup', cancel);
      b.addEventListener('pointerleave', cancel);
      b.addEventListener('pointercancel', cancel);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    grid.appendChild(b);
  });
}

function refreshMute() { $('btn-sound').classList.toggle('off', isMuted()); }

$('btn-play').onclick = () => { unlock(); sfx.tap(); startLevel(Math.min(progress.unlocked, levels.length) - 1); };
$('btn-levels').onclick = () => { unlock(); sfx.tap(); buildSelect(); showScreen('select'); };
$('btn-back').onclick = () => { showScreen('title'); };
$('btn-menu').onclick = () => { buildSelect(); showScreen('select'); };
$('btn-restart').onclick = () => { if (current >= 0) startLevel(current); };
$('btn-sound').onclick = () => { unlock(); toggleMute(); refreshMute(); };
$('btn-next').onclick = () => { sfx.tap(); startLevel(current + 1); };
$('btn-done-menu').onclick = () => { buildSelect(); showScreen('select'); };
refreshMute();

window.addEventListener('resize', () => renderer.resize());

// ---------------------------------------------------------------------------
// Avvio: nel titolo si vede il primo livello come sfondo

(async function main() {
  renderer.resize();
  await loadLevels();
  world = buildWorld(levels[0]);
  graph = computeGraph(world);
  player = { block: world.startBlock, path: [], next: -1, t: 0, dir: 1, pendingMech: -1 };
  renderer.fit(world);
  showScreen('title');
  requestAnimationFrame(frame);
  // chiede a iOS di non cancellare i progressi salvati
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // per le prove: ?livello=3 apre direttamente quel livello
  const q = new URLSearchParams(location.search).get('livello');
  if (q) startLevel(Math.max(0, Math.min(levels.length - 1, parseInt(q, 10) - 1)));
})();

// usato dai test nel browser
window.__altrove = { get world() { return world; }, get graph() { return graph; }, get player() { return player; }, onTap, activate, requestActivate,
  walkTo(bi) { const p = route(player.block, bi); if (p && p.length > 1) { player.path = p.slice(1); if (player.next < 0) advance(); } return !!p; }, startLevel, renderer,
  // avanza la simulazione senza aspettare i fotogrammi
  tick(seconds) { for (let t = 0; t < seconds; t += 0.02) { time += 0.02; update(0.02); } } };
