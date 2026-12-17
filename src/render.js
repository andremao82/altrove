// Disegno isometrico su Canvas 2D: cubi a facce piatte, nebbia verso il basso,
// viandante con lanterna, meta luminosa e manovelle.
import { mechPhase, transformPoint, transformVec, settledPos, depthOf } from './world.js?v=4';

const C30 = Math.cos(Math.PI / 6);

export const PALETTES = {
  alba:    { bg: ['#f8e1d4', '#d6aecb'], sun: 'rgba(255,246,230,0.55)', stone: ['#fbf3ea', '#ebc2ad', '#c9968f'], mech: ['#f7e3b3', '#e4b56c', '#c18a4f'], char: '#3d3352', hat: '#d9644e', glow: '#fff1b8' },
  salvia:  { bg: ['#e3efd9', '#93b8ab'], sun: 'rgba(255,255,240,0.5)', stone: ['#f3f5ea', '#bdd3b6', '#8cab9d'], mech: ['#f5dca9', '#dca85f', '#b8833e'], char: '#2f3b45', hat: '#c4583f', glow: '#fff6c8' },
  corallo: { bg: ['#ffdcbf', '#e0827a'], sun: 'rgba(255,240,210,0.6)', stone: ['#fff2e4', '#f3b89b', '#d6857b'], mech: ['#fbe7a3', '#e8b94b', '#c48d2b'], char: '#3a2a3f', hat: '#2f6f73', glow: '#fffbd0' },
  ardesia: { bg: ['#34405f', '#121829'], sun: 'rgba(235,240,255,0.18)', stone: ['#cfd7ea', '#8290b4', '#56638a'], mech: ['#f2cd8c', '#d29c52', '#9f7238'], char: '#f0e6d6', hat: '#e07a5f', glow: '#ffe7a6', stars: true, dark: true },
  menta:   { bg: ['#dff5ee', '#7fbcb4'], sun: 'rgba(255,255,255,0.5)', stone: ['#f4fbf7', '#b3dbcf', '#7fb0a6'], mech: ['#ffd9c2', '#f0a07f', '#cf7558'], char: '#29404a', hat: '#e2a33b', glow: '#fff8d6' },
  vespro:  { bg: ['#5b4a7a', '#e59b7b'], sun: 'rgba(255,214,170,0.45)', stone: ['#f6e7df', '#c9a3b4', '#8f6f93'], mech: ['#ffe2a0', '#eeb553', '#c98a32'], char: '#2b2340', hat: '#f2d16b', glow: '#fff0c0', stars: true, dark: true },
};

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, k = 1) => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;

// facce del cubo: indici degli angoli (bit 0 = x, bit 1 = y, bit 2 = z) e normale locale
const FACES = [
  { idx: [1, 3, 7, 5], n: [1, 0, 0] },
  { idx: [0, 4, 6, 2], n: [-1, 0, 0] },
  { idx: [2, 3, 7, 6], n: [0, 1, 0], top: true },
  { idx: [0, 1, 5, 4], n: [0, -1, 0] },
  { idx: [4, 5, 7, 6], n: [0, 0, 1] },
  { idx: [0, 2, 3, 1], n: [0, 0, -1] },
];
const CORNERS = [...Array(8)].map((_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1]);
const CUBE = [[[0, 0, 0], [1, 1, 1]]];

// Una scala è fatta di 4 gradini che salgono verso la direzione r.
const STEPS = 4;
const stairCache = new Map();
function stairBoxes(r) {
  const k = r.join(',');
  if (stairCache.has(k)) return stairCache.get(k);
  const ax = r[0] ? 0 : 2, up = r[0] + r[2] > 0;
  const list = [];
  for (let i = 0; i < STEPS; i++) {
    const lo = [0, 0, 0], hi = [1, (i + 1) / STEPS, 1];
    lo[ax] = up ? i / STEPS : 1 - (i + 1) / STEPS;
    hi[ax] = up ? (i + 1) / STEPS : 1 - i / STEPS;
    list.push([lo, hi]);
  }
  stairCache.set(k, list);
  return list;
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = { s: 40, ox: 0, oy: 0 };
    this.hits = [];
    this.handleHits = [];
    this.stars = [...Array(70)].map(() => [Math.random(), Math.random() * 0.7, Math.random() * 1.2 + 0.3, Math.random() * 6]);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.world) this.fit(this.world);
  }

  project(p) {
    const v = this.view;
    return [v.ox + (p[0] - p[2]) * v.s * C30, v.oy + ((p[0] + p[2]) * 0.5 - p[1]) * v.s];
  }

  // Inquadra il livello considerando tutte le posizioni possibili dei meccanismi.
  fit(world) {
    this.world = world;
    this.pal = PALETTES[world.def.palette] || PALETTES.alba;
    this.palRGB = {
      bg: this.pal.bg.map(hex), stone: this.pal.stone.map(hex), mech: this.pal.mech.map(hex),
    };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let yLo = Infinity, yHi = -Infinity;
    const statesList = [world.mechs.map((m) => m.state)];
    world.mechs.forEach((m, mi) => {
      for (let s = 0; s < m.n; s++) { const st = statesList[0].slice(); st[mi] = s; statesList.push(st); }
    });
    for (const st of statesList) {
      for (const b of world.blocks) {
        const p = settledPos(world, b, st);
        yLo = Math.min(yLo, p[1]);
        if (b.walk) yHi = Math.max(yHi, p[1]);
        for (const c of [[0, 1, 0], [1, 1, 1], [1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 1, 1], [1, 1, 0]]) {
          const q = [p[0] + c[0], p[1] + c[1], p[2] + c[2]];
          const sx = (q[0] - q[2]) * C30, sy = (q[0] + q[2]) * 0.5 - q[1];
          minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
          minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
      }
    }
    this.fog = { lo: yLo - 0.5, hi: Math.max(yLo + 1, yHi) };
    const top = 130, bottom = 56, side = 24;
    const s = Math.min((this.w - side * 2) / (maxX - minX), (this.h - top - bottom) / (maxY - minY - 1.2), 78);
    this.view.s = s;
    // i pilastri sfumano nel fondo: si può lasciarli uscire un poco dal basso
    this.view.ox = this.w / 2 - ((minX + maxX) / 2) * s;
    this.view.oy = top + (this.h - top - bottom) / 2 - ((minY + maxY - 1.2) / 2) * s;
  }

  // Centro della faccia superiore di un blocco, tenendo conto dei meccanismi in movimento.
  topCentre(world, bi) {
    const b = world.blocks[bi];
    const c = [b.base[0] + 0.5, b.base[1] + (b.stair ? 0.5 : 1), b.base[2] + 0.5];
    if (b.mech < 0) return c;
    const m = world.mechs[b.mech];
    return transformPoint(m, c, mechPhase(m));
  }

  blockDepth(world, bi) {
    const b = world.blocks[bi];
    const c = [b.base[0] + 0.5, b.base[1] + 0.5, b.base[2] + 0.5];
    const p = b.mech < 0 ? c : transformPoint(world.mechs[b.mech], c, mechPhase(world.mechs[b.mech]));
    return depthOf(p) + b.bias;
  }

  drawBackground(time) {
    const { ctx, w, h, pal } = this;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, pal.bg[0]);
    g.addColorStop(1, pal.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (pal.stars) {
      for (const [x, y, r, ph] of this.stars) {
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(time * 0.8 + ph);
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x * w, y * h, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    const sun = ctx.createRadialGradient(w * 0.78, h * 0.2, 0, w * 0.78, h * 0.2, Math.max(w, h) * 0.35);
    sun.addColorStop(0, pal.sun);
    sun.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
  }

  // scene: { graph, player: {x,y,depth,dir,walking,time}, goalReached, time, flash }
  draw(world, scene) {
    const { ctx } = this;
    const time = scene.time;
    this.drawBackground(time);

    const items = [];
    world.blocks.forEach((b, bi) => {
      const m = b.mech >= 0 ? world.mechs[b.mech] : null;
      const ph = m ? mechPhase(m) : 0;
      // un cubo, o i gradini di una scala, in coordinate locali
      const boxes = (b.stair ? stairBoxes(b.stair) : CUBE).map(([lo, hi]) => {
        const corners = CORNERS.map((c) => {
          const p = [0, 1, 2].map((k) => b.base[k] + lo[k] + c[k] * (hi[k] - lo[k]));
          return m ? transformPoint(m, p, ph) : p;
        });
        const centre = [0, 1, 2].map((k) => (corners[0][k] + corners[7][k]) / 2);
        return { corners, d: depthOf(centre) };
      }).sort((a, c) => a.d - c.d);
      const centre = m ? transformPoint(m, [b.base[0] + 0.5, b.base[1] + 0.5, b.base[2] + 0.5], ph) : [b.base[0] + 0.5, b.base[1] + 0.5, b.base[2] + 0.5];
      items.push({ kind: 'block', bi, b, m, ph, boxes, cy: centre[1], depth: depthOf(centre) + b.bias });
    });
    if (scene.player) items.push({ kind: 'player', depth: scene.player.depth, ...scene.player });
    world.mechs.forEach((m, mi) => {
      if (m.leverBlock >= 0) items.push({ kind: 'lever', mi, depth: this.blockDepth(world, m.leverBlock) + 0.98 });
      if (m.plateBlock >= 0) items.push({ kind: 'plate', mi, depth: this.blockDepth(world, m.plateBlock) + 0.97 });
    });
    const gd = this.blockDepth(world, world.goalBlock);
    items.push({ kind: 'goal', depth: gd + 0.98 });
    items.sort((a, b) => a.depth - b.depth || (a.cy || 0) - (b.cy || 0));

    this.hits = [];
    this.handleHits = [];
    for (const it of items) {
      if (it.kind === 'block') this.drawBlock(it, scene);
      else if (it.kind === 'player') this.drawPlayer(it, time);
      else if (it.kind === 'lever') this.drawHandle(world, it.mi, time);
      else if (it.kind === 'plate') this.drawPlate(world, it.mi, scene.pressed === world.mechs[it.mi].plateBlock, time);
      else this.drawGoal(world, time, scene.goalReached);
    }
    world.mechs.forEach((m, mi) => { if (m.handle && m.leverBlock < 0) this.drawHandle(world, mi, time); });
    if (scene.marker) this.drawMarker(scene.marker, time);
  }

  drawBlock(it, scene) {
    const { ctx } = this;
    const set = it.b.mech >= 0 ? this.palRGB.mech : this.palRGB.stone;
    const fogT = Math.max(0, Math.min(1, (it.cy - this.fog.lo) / (this.fog.hi - this.fog.lo)));
    const fogMix = 0.25 + 0.75 * Math.pow(fogT, 0.8);
    const isNode = scene.graph.neighbors.has(it.bi) && !it.m?.anim && !it.b.stair;
    for (const box of it.boxes) {
      const pr = box.corners.map((p) => this.project(p));
      for (const f of FACES) {
        const n = it.m ? transformVec(it.m, f.n, it.ph) : f.n;
        if (n[0] + n[1] + n[2] <= 0.02) continue;
        const wt = [Math.max(0, n[1]), Math.max(0, n[0]), Math.max(0, n[2])];
        const sum = wt[0] + wt[1] + wt[2];
        let col = [0, 1, 2].map((c) => (set[0][c] * wt[0] + set[1][c] * wt[1] + set[2][c] * wt[2]) / sum);
        col = mix(this.palRGB.bg[1], col, fogMix);
        const pts = f.idx.map((i) => pr[i]);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        if (n[1] > 0.9) {
          ctx.fillStyle = rgb(col);
        } else {
          // leggera sfumatura verticale sulle pareti
          const ys = pts.map((p) => p[1]);
          const g = ctx.createLinearGradient(0, Math.min(...ys), 0, Math.max(...ys));
          g.addColorStop(0, rgb(col, 1.03));
          g.addColorStop(1, rgb(col, 0.9));
          ctx.fillStyle = g;
        }
        ctx.fill();
        // bordo sottile dello stesso colore per chiudere le fessure tra facce
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.6;
        ctx.stroke();
        this.hits.push({ bi: it.bi, pts });
        if (isNode && n[1] > 0.9 && fogT > 0) {
          // piastrella calpestabile: rombo interno appena più chiaro
          const c = pts.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
          ctx.beginPath();
          pts.forEach((p, i) => {
            const q = [c[0] + (p[0] - c[0]) * 0.72, c[1] + (p[1] - c[1]) * 0.72];
            i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fill();
        }
      }
    }
  }

  // Pulsante a pressione: un disco sulla piastrella che si abbassa sotto i piedi.
  drawPlate(world, mi, pressed, time) {
    const { ctx } = this;
    const s = this.view.s;
    const [x, y] = this.project(this.topCentre(world, world.mechs[mi].plateBlock));
    const rx = s * 0.36, ry = rx * 0.58;
    const lift = pressed ? s * 0.015 : s * 0.07;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.beginPath(); ctx.ellipse(x, y + s * 0.01, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this.pal.mech[2];
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x - rx, y - lift, rx * 2, lift);
    ctx.fillStyle = pressed ? this.pal.mech[1] : this.pal.hat;
    ctx.beginPath(); ctx.ellipse(x, y - lift, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    // segno al centro, come sui meccanismi collegati
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.45 + 0.2 * Math.sin(time * 2.5 + mi)) + ')';
    ctx.lineWidth = Math.max(1.2, s * 0.03);
    ctx.beginPath(); ctx.ellipse(x, y - lift, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  drawGoal(world, time, reached) {
    const { ctx } = this;
    const s = this.view.s;
    const [x, y] = this.project(this.topCentre(world, world.goalBlock));
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.2);
    // rombo luminoso sulla piastrella
    ctx.save();
    ctx.beginPath();
    const r = 0.36 * s;
    ctx.moveTo(x, y - r * 0.5); ctx.lineTo(x + r * C30 * 1.15, y); ctx.lineTo(x, y + r * 0.5); ctx.lineTo(x - r * C30 * 1.15, y);
    ctx.closePath();
    ctx.fillStyle = this.pal.glow;
    ctx.globalAlpha = 0.55 + 0.35 * pulse;
    ctx.fill();
    // fascio di luce verticale
    const beamH = s * (1.6 + (reached ? 3 : 0));
    const g = ctx.createLinearGradient(0, y, 0, y - beamH);
    g.addColorStop(0, 'rgba(255,250,220,0.55)');
    g.addColorStop(1, 'rgba(255,250,220,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.6 + 0.3 * pulse;
    ctx.fillRect(x - s * 0.16, y - beamH, s * 0.32, beamH);
    // gemma sospesa
    const gy = y - s * (0.95 + 0.08 * Math.sin(time * 1.7));
    const gr = s * 0.13;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(x, gy - gr * 1.4); ctx.lineTo(x + gr, gy); ctx.lineTo(x, gy + gr * 1.4); ctx.lineTo(x - gr, gy);
    ctx.closePath();
    ctx.fillStyle = this.pal.glow;
    ctx.shadowColor = this.pal.glow;
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.restore();
  }

  drawPlayer(p, time) {
    const { ctx } = this;
    const s = this.view.s;
    const bob = p.walking ? Math.abs(Math.sin(time * 14)) * s * 0.04 : Math.sin(time * 2) * s * 0.008;
    const x = p.x, y = p.y - bob;
    ctx.save();
    // ombra
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s * 0.2, s * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    // mantello
    const bodyH = s * 0.5, bodyW = s * 0.19;
    ctx.fillStyle = this.pal.char;
    ctx.beginPath();
    ctx.moveTo(x - bodyW, y);
    ctx.quadraticCurveTo(x - bodyW * 0.7, y - bodyH * 0.6, x - bodyW * 0.35, y - bodyH);
    ctx.lineTo(x + bodyW * 0.35, y - bodyH);
    ctx.quadraticCurveTo(x + bodyW * 0.7, y - bodyH * 0.6, x + bodyW, y);
    ctx.quadraticCurveTo(x, y + s * 0.05, x - bodyW, y);
    ctx.fill();
    // testa
    const hy = y - bodyH - s * 0.08;
    ctx.fillStyle = '#f6e3cf';
    ctx.beginPath();
    ctx.arc(x, hy, s * 0.09, 0, Math.PI * 2);
    ctx.fill();
    // cappello a falda larga
    ctx.fillStyle = this.pal.hat;
    ctx.beginPath();
    ctx.ellipse(x, hy - s * 0.04, s * 0.2, s * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.1, hy - s * 0.05);
    ctx.lineTo(x + s * 0.02 * p.dir, hy - s * 0.27);
    ctx.lineTo(x + s * 0.1, hy - s * 0.05);
    ctx.fill();
    // lanterna
    const lx = x + p.dir * s * 0.24, ly = y - bodyH * 0.45 + Math.sin(time * 3) * s * 0.01;
    ctx.strokeStyle = this.pal.char;
    ctx.lineWidth = Math.max(1, s * 0.02);
    ctx.beginPath();
    ctx.moveTo(x + p.dir * bodyW * 0.5, y - bodyH * 0.55);
    ctx.lineTo(lx, ly - s * 0.06);
    ctx.stroke();
    const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, s * 0.32);
    lg.addColorStop(0, 'rgba(255,236,170,0.55)');
    lg.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(lx, ly, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(lx, ly, s * 0.055, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawHandle(world, mi, time) {
    const { ctx } = this;
    const s = this.view.s;
    const m = world.mechs[mi];
    {
      const lever = m.leverBlock >= 0;
      const [x, y] = this.project(lever ? this.topCentre(world, m.leverBlock) : m.handle);
      const r = s * (lever ? 0.2 : 0.26);
      const ang = mechPhase(m) * Math.PI / 2 * (m.type === 'slide' ? 2 : 1);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 0.62); // disco appoggiato in prospettiva
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath(); ctx.arc(0, r * 0.25, r * 1.08, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = this.pal.mech[2];
      ctx.beginPath(); ctx.arc(0, r * 0.12, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = this.pal.mech[0];
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = this.pal.mech[2];
      ctx.lineWidth = Math.max(1.5, s * 0.05);
      ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = ang + k * Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.25, Math.sin(a) * r * 0.25);
        ctx.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
        ctx.stroke();
      }
      // pomello
      const a = ang;
      ctx.fillStyle = this.pal.hat;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, r * 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // invito discreto a toccare
      ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.2 * Math.sin(time * 2.5 + mi)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.45, r * 0.9, 0, 0, Math.PI * 2); ctx.stroke();
      this.handleHits.push({ mi, x, y, r: Math.max(26, r * 1.8) });
    }
  }

  drawMarker(mk, time) {
    const { ctx } = this;
    const age = time - mk.t0;
    if (age > 0.6) return;
    ctx.save();
    ctx.globalAlpha = 1 - age / 0.6;
    ctx.strokeStyle = mk.ok ? 'rgba(255,255,255,0.9)' : 'rgba(200,60,60,0.9)';
    ctx.lineWidth = 2;
    const r = this.view.s * (0.2 + age * 0.5);
    ctx.beginPath(); ctx.ellipse(mk.x, mk.y, r, r * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  hitTest(x, y) {
    for (const h of this.handleHits) {
      if (Math.hypot(x - h.x, y - h.y) < h.r) return { handle: h.mi };
    }
    for (let i = this.hits.length - 1; i >= 0; i--) {
      if (pointInPoly(x, y, this.hits[i].pts)) return { block: this.hits[i].bi };
    }
    return null;
  }
}
