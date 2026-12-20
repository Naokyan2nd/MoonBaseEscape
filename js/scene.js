// 场景构建：房间、家具、门、角色模型（低多边形 + 低分辨率贴图，模拟老式 PS1 / 生化危机质感）
import * as THREE from 'three';
import { ROOMS, DOORS, ROOM_ORDER } from './config.js';
import { t, FONT_SANS } from './i18n.js';

const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- 贴图
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function toTex(c, { repeat = false, srgb = true, nearest = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; }
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function grime(g, w, h, n, rgb, alpha, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${rgb},${Math.random() * alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * size, 1 + Math.random() * size);
  }
}
function stain(g, x, y, r, rgb, a) {
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, `rgba(${rgb},${a})`);
  grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

function floorTex(base, grout, tile = 32) {
  const c = makeCanvas(64, 64), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += tile) for (let x = 0; x < 64; x += tile) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.06})`;
    g.fillRect(x, y, tile, tile);
    g.fillStyle = grout;
    g.fillRect(x, y, tile, 1); g.fillRect(x, y, 1, tile);
  }
  grime(g, 64, 64, 140, '0,0,0', 0.18, 2);
  stain(g, rand(10, 54), rand(10, 54), rand(8, 18), '20,16,10', 0.25);
  return toTex(c, { repeat: true });
}

function wallTex({ base, seam = 'rgba(0,0,0,0.35)', stripe = null, blocks = false, hazard = false }) {
  const c = makeCanvas(64, 128), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 64, 128);
  if (blocks) {
    for (let y = 0; y < 128; y += 16) {
      const off = (y / 16) % 2 ? 16 : 0;
      for (let x = -32; x < 64; x += 32) {
        g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`;
        g.fillRect(x + off, y, 32, 16);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(x + off, y, 32, 1); g.fillRect(x + off, y, 1, 16);
      }
    }
  } else {
    g.fillStyle = seam;
    g.fillRect(0, 0, 1, 128); g.fillRect(32, 0, 1, 128); g.fillRect(0, 44, 64, 1);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(1, 0, 1, 128); g.fillRect(33, 0, 1, 128);
  }
  if (stripe) { g.fillStyle = stripe; g.fillRect(0, 70, 64, 6); }
  // 扶手与魔术贴
  g.fillStyle = 'rgba(40,44,50,0.55)'; g.fillRect(0, 56, 64, 3);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, 56, 64, 1);
  for (let i = 0; i < 2; i++) { g.fillStyle = 'rgba(60,60,58,0.35)'; g.fillRect(rand(4, 50), rand(10, 40), 8, 5); }
  // 踢脚线
  g.fillStyle = 'rgba(10,10,10,0.55)'; g.fillRect(0, 116, 64, 12);
  if (hazard) {
    for (let x = -16; x < 80; x += 12) {
      g.fillStyle = '#c9a400';
      g.beginPath(); g.moveTo(x, 128); g.lineTo(x + 6, 128); g.lineTo(x + 14, 116); g.lineTo(x + 8, 116); g.fill();
    }
  }
  // 污渍、水痕
  grime(g, 64, 128, 160, '0,0,0', 0.15, 2);
  for (let i = 0; i < 3; i++) {
    const x = rand(0, 64), y = rand(0, 60);
    g.fillStyle = 'rgba(30,25,15,0.12)';
    g.fillRect(x, y, rand(1, 3), rand(20, 60));
  }
  return toTex(c, { repeat: true });
}

function simpleTex(w, h, draw, opts) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  draw(g, w, h);
  return toTex(c, opts);
}

let TEX = null;
function initTextures() {
  if (TEX) return TEX;
  TEX = {
    floorLab: floorTex('#8a9290', 'rgba(20,25,22,0.6)'),
    floorCor: floorTex('#6c7378', 'rgba(15,15,20,0.6)', 16),
    floorConcrete: floorTex('#6a6d70', 'rgba(0,0,0,0.3)', 16),
    floorSec: floorTex('#575d68', 'rgba(10,10,15,0.6)', 16),
    floorHall: floorTex('#5d6266', 'rgba(140,150,160,0.25)'),
    floorExit: floorTex('#5c6064', 'rgba(0,0,0,0.4)', 16),
    floorAirlock: floorTex('#4e5358', 'rgba(0,0,0,0.5)', 16),
    hull: floorTex('#b8bcbf', 'rgba(40,40,45,0.5)', 32),
    wallLab: wallTex({ base: '#c3cac7', stripe: '#3f6f60' }),
    wallCor: wallTex({ base: '#aeb4b6', stripe: '#2f4f6a' }),
    wallStorage: wallTex({ base: '#9a9e9c', stripe: '#6a5a2a' }),
    wallSec: wallTex({ base: '#a3abb6', stripe: '#2b3c5c' }),
    wallHall: wallTex({ base: '#b8b8b0', stripe: '#5a4a7a' }),
    wallExit: wallTex({ base: '#8e9396', hazard: true }),
    wallAirlock: wallTex({ base: '#8a9097', stripe: '#a07a10', hazard: true }),
    stars: simpleTex(256, 256, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 260; i++) { const b = Math.random(); g.fillStyle = `rgba(255,255,255,${0.3 + b * 0.7})`; g.fillRect(Math.random() * 256, Math.random() * 256, b > 0.93 ? 2 : 1, b > 0.93 ? 2 : 1); }
    }, { repeat: true }),
    solar: simpleTex(64, 64, (g) => {
      g.fillStyle = '#1a2a5a'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(160,190,255,0.35)';
      for (let i = 0; i <= 64; i += 8) { g.fillRect(i, 0, 1, 64); g.fillRect(0, i, 64, 1); }
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, 64, 20);
    }, { repeat: true }),
    regolith: simpleTex(256, 256, (g) => {
      g.fillStyle = '#8c8a84'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 90; i++) { const r = rand(3, 26); stain(g, rand(0, 256), rand(0, 256), r, Math.random() < 0.55 ? '60,58,55' : '190,188,180', rand(0.12, 0.3)); }
      // 小陨石坑：一侧亮一侧暗的圆环
      for (let i = 0; i < 40; i++) {
        const x = rand(0, 256), y = rand(0, 256), r = rand(2, 9);
        g.strokeStyle = 'rgba(40,38,36,0.45)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, Math.PI * 0.8, Math.PI * 1.9); g.stroke();
        g.strokeStyle = 'rgba(220,218,210,0.4)'; g.beginPath(); g.arc(x, y, r, -0.2, Math.PI * 0.8); g.stroke();
      }
      grime(g, 256, 256, 1600, '0,0,0', 0.18, 1.5);
    }, { repeat: true }),
    moon: simpleTex(128, 128, (g) => {
      g.fillStyle = '#8a8a86'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 60; i++) { const r = rand(2, 12); stain(g, rand(0, 128), rand(0, 128), r, Math.random() < 0.5 ? '40,40,40' : '200,200,195', rand(0.15, 0.4)); }
      grime(g, 128, 128, 400, '0,0,0', 0.2, 2);
    }, { repeat: true }),
    ceiling: simpleTex(64, 64, (g) => {
      g.fillStyle = '#3d3f40'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64);
      grime(g, 64, 64, 80, '0,0,0', 0.3);
    }, { repeat: true }),
    hazard: simpleTex(64, 64, (g) => {
      g.fillStyle = '#111'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#d4ad00';
      for (let x = -64; x < 128; x += 16) {
        g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 8, 64); g.lineTo(x + 72, 0); g.lineTo(x + 64, 0); g.fill();
      }
      grime(g, 64, 64, 60, '0,0,0', 0.4);
    }, { repeat: true }),
    crate: simpleTex(32, 32, (g) => {
      g.fillStyle = '#6e5634'; g.fillRect(0, 0, 32, 32);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (let y = 0; y < 32; y += 8) g.fillRect(0, y, 32, 1);
      g.fillStyle = '#4a3820'; g.fillRect(0, 0, 32, 3); g.fillRect(0, 29, 32, 3); g.fillRect(0, 0, 3, 32); g.fillRect(29, 0, 3, 32);
      grime(g, 32, 32, 30, '0,0,0', 0.3);
    }),
    militaryCrate: simpleTex(32, 32, (g) => {
      g.fillStyle = '#3c4a2c'; g.fillRect(0, 0, 32, 32);
      g.fillStyle = '#d8d0a0'; g.font = 'bold 9px monospace'; g.fillText('AMMO', 5, 19);
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, 0, 32, 2); g.fillRect(0, 30, 32, 2);
    }),
    screen: simpleTex(32, 24, (g) => {
      g.fillStyle = '#0b2a26'; g.fillRect(0, 0, 32, 24);
      for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(120,255,200,${rand(0.2, 0.7)})`; g.fillRect(2, 2 + i * 2.6, rand(6, 28), 1); }
    }, { srgb: true }),
    cctv: simpleTex(32, 24, (g) => {
      g.fillStyle = '#121a18'; g.fillRect(0, 0, 32, 24);
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
        g.fillStyle = `rgb(${40 + Math.random() * 40},${60 + Math.random() * 50},${50 + Math.random() * 30})`;
        g.fillRect(1 + x * 16, 1 + y * 12, 14, 10);
      }
    }),
    logo: simpleTex(256, 80, (g) => {
      g.fillStyle = '#1c1f22'; g.fillRect(0, 0, 256, 80);
      g.strokeStyle = '#8a8f88'; g.lineWidth = 2; g.strokeRect(4, 4, 248, 72);
      g.fillStyle = '#d8dcd2'; g.font = `bold 26px ${FONT_SANS}`;
      g.fillText(t('scene.logo'), 22, 40);
      g.font = '13px monospace'; g.fillStyle = '#9aa29a'; g.fillText('TRANQUILITY LUNAR STATION', 22, 64);
    }),
    exitSign: simpleTex(128, 48, (g) => {
      g.fillStyle = '#7a5a0b'; g.fillRect(0, 0, 128, 48);
      g.fillStyle = '#fff6e0'; g.font = `bold 18px ${FONT_SANS}`;
      g.fillText(t('scene.dockSign'), 8, 22); g.font = 'bold 14px monospace'; g.fillText('RETURN CAPSULE', 8, 40);
    }),
    bio: simpleTex(64, 64, (g) => {
      g.fillStyle = '#d6b400';
      g.beginPath(); g.moveTo(32, 4); g.lineTo(62, 58); g.lineTo(2, 58); g.closePath(); g.fill();
      g.fillStyle = '#111'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('☣', 32, 50);
    }),
    plate07: simpleTex(64, 32, (g) => {
      g.fillStyle = '#c9c4b0'; g.fillRect(0, 0, 64, 32);
      g.fillStyle = '#7a1010'; g.font = 'bold 20px monospace'; g.fillText('S-07', 7, 23);
    }),
    radial: simpleTex(64, 64, (g) => {
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    }, { srgb: false, nearest: false }),
    blood: simpleTex(64, 64, (g) => {
      g.fillStyle = 'rgba(110,8,8,0.9)';
      for (let i = 0; i < 14; i++) {
        const r = rand(3, 13), a = rand(0, Math.PI * 2), d = rand(0, 20);
        g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
      }
    }),
    cracks: simpleTex(128, 128, (g) => {
      g.strokeStyle = 'rgba(230,255,240,0.9)'; g.lineWidth = 1.5;
      for (let k = 0; k < 9; k++) {
        let x = 64, y = 64; g.beginPath(); g.moveTo(x, y);
        const a0 = rand(0, Math.PI * 2);
        for (let s = 0; s < 6; s++) { const a = a0 + rand(-0.5, 0.5); x += Math.cos(a) * rand(6, 14); y += Math.sin(a) * rand(6, 14); g.lineTo(x, y); }
        g.stroke();
      }
    }, { srgb: false }),
    roller: simpleTex(32, 32, (g) => {
      g.fillStyle = '#7d8086'; g.fillRect(0, 0, 32, 32);
      for (let y = 0; y < 32; y += 4) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y, 32, 1); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y + 1, 32, 1); }
      grime(g, 32, 32, 40, '40,20,0', 0.35);
    }, { repeat: true }),
  };
  return TEX;
}

function labelTex(text, sub, color = '#e9ecdf', bg = '#20262a') {
  return simpleTex(128, 40, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 128, 40);
    g.fillStyle = color; g.font = `bold ${text.length > 9 ? 13 : 18}px ${FONT_SANS}`;
    g.fillText(text, 8, 21);
    g.font = '10px monospace'; g.fillStyle = '#9aa29a'; g.fillText(sub, 9, 34);
  });
}

// ---------------------------------------------------------------- 材质辅助
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });

function retex(t, rx, ry) {
  const c = t.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

// ---------------------------------------------------------------- 房间构建上下文
class RoomCtx {
  constructor(def) {
    this.def = def;
    this.W = def.w; this.D = def.d; this.H = def.h;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.Fog(0x020303, 8, 26);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.obstacles = [];
    this.hides = [];
    this.items = {};
    this.anims = [];
    this.doorVis = {};
    this.anchors = {};
    this.extras = { light: { level: 1 } };
    this.stations = [];
    this.faultSpot = null;
  }
  // 工位：人站在 (x,z)，朝向 face（0=南 π=北 π/2=东 -π/2=西），label 是 i18n 键，who 为空表示谁都能用
  station(x, z, face, label, who = null, anim = 'work') { this.stations.push({ x, z, face, label, who, anim }); }
  mesh(geo, mat, x, y, z, parent = this.root) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  // y 为底面高度
  box(w, h, d, mat, x, y, z, o = {}) {
    const m = this.mesh(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, o.parent);
    if (o.ry) m.rotation.y = o.ry;
    if (o.block && !o.parent) {
      const swap = o.ry && Math.abs(Math.sin(o.ry)) > 0.7;
      this.obstacles.push({ x, z, hw: (swap ? d : w) / 2, hd: (swap ? w : d) / 2 });
    }
    return m;
  }
  cyl(rt, rb, h, mat, x, y, z, seg = 10, o = {}) {
    const m = this.mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y + h / 2, z, o.parent);
    if (o.block && !o.parent) this.obstacles.push({ x, z, hw: rb, hd: rb });
    return m;
  }
  block(x, z, w, d) { this.obstacles.push({ x, z, hw: w / 2, hd: d / 2 }); }
}

function shell(ctx, floorT, wallT, frx = 1.2) {
  const { W, D, H } = ctx;
  const fl = ctx.mesh(new THREE.PlaneGeometry(W, D), lam(0xffffff, { map: retex(floorT, W / frx, D / frx) }), 0, 0, 0);
  fl.rotation.x = -Math.PI / 2;
  const ce = ctx.mesh(new THREE.PlaneGeometry(W, D), lam(0xffffff, { map: retex(TEX.ceiling, W / 1.2, D / 1.2) }), 0, H, 0);
  ce.rotation.x = Math.PI / 2;
  const wall = (len, x, z, ry) => {
    const m = ctx.mesh(new THREE.PlaneGeometry(len, H), lam(0xffffff, { map: retex(wallT, len / 2, 1) }), x, H / 2, z);
    m.rotation.y = ry;
  };
  wall(W, 0, -D / 2, 0);
  wall(W, 0, D / 2, Math.PI);
  wall(D, -W / 2, 0, Math.PI / 2);
  wall(D, W / 2, 0, -Math.PI / 2);
}

function wallFrame(side, offset, W, D) {
  switch (side) {
    case 'N': return { x: offset, z: -D / 2, ry: 0, nx: 0, nz: 1 };
    case 'S': return { x: offset, z: D / 2, ry: Math.PI, nx: 0, nz: -1 };
    case 'W': return { x: -W / 2, z: offset, ry: Math.PI / 2, nx: 1, nz: 0 };
    default: return { x: W / 2, z: offset, ry: -Math.PI / 2, nx: -1, nz: 0 };
  }
}

// 墙面装饰物（贴墙平面）
function wallDecal(ctx, side, offset, y, w, h, mat) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const m = ctx.mesh(new THREE.PlaneGeometry(w, h), mat, f.x + f.nx * 0.02, y, f.z + f.nz * 0.02);
  m.rotation.y = f.ry;
  return m;
}

// 舷窗（星空）
function porthole(ctx, side, offset, y = 1.8, r = 0.38) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const g = new THREE.Group();
  g.position.set(f.x + f.nx * 0.03, y, f.z + f.nz * 0.03);
  g.rotation.y = f.ry;
  ctx.root.add(g);
  const sky = ctx.mesh(new THREE.CircleGeometry(r, 16), basic(0xffffff, { map: retex(TEX.stars, 0.6, 0.6), fog: false }), 0, 0, 0, g);
  sky.material.map.offset.set(Math.random(), Math.random());
  ctx.mesh(new THREE.TorusGeometry(r + 0.04, 0.06, 4, 16), lam(0x4a5058), 0, 0, 0.02, g);
  return g;
}

// ---------------------------------------------------------------- 灯光
function ambient(ctx, intensity = 0.55, color = 0x8a93a3) {
  const A = new THREE.AmbientLight(color, intensity);
  ctx.scene.add(A);
  const lt = ctx.extras.light;
  ctx.anims.push(() => { A.intensity = intensity * (0.04 + 0.96 * lt.level); });
}
function fluoro(ctx, x, z, { intensity = 16, flicker = 0, color = 0xdfe8ff, dist = 13 } = {}) {
  const fix = ctx.box(1.3, 0.06, 0.24, basic(0xeef4ff), x, ctx.H - 0.07, z);
  ctx.box(1.4, 0.04, 0.32, lam(0x222222), x, ctx.H - 0.02, z);
  const L = new THREE.PointLight(color, intensity, dist, 1.4);
  L.position.set(x, ctx.H - 0.45, z);
  ctx.scene.add(L);
  let off = 0;
  const lt = ctx.extras.light;
  ctx.anims.push((dt) => {
    if (off > 0) { off -= dt; return; }
    L.intensity = intensity * lt.level;
    fix.material.color.setScalar(0.2 + 0.8 * lt.level).multiply(new THREE.Color(0xeef4ff));
    if (flicker && lt.level > 0.5 && Math.random() < flicker * dt) {
      off = rand(0.04, 0.35);
      L.intensity = intensity * rand(0, 0.25);
      fix.material.color.setHex(0x333840);
    }
  });
  return L;
}
function alarmLamp(ctx, side, offset, y = null) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const yy = y ?? ctx.H - 0.35;
  const lampMat = basic(0x330000);
  const lamp = ctx.mesh(new THREE.BoxGeometry(0.25, 0.14, 0.12), lampMat, f.x + f.nx * 0.07, yy, f.z + f.nz * 0.07);
  lamp.rotation.y = f.ry;
  const L = new THREE.PointLight(0xff1a0a, 0, 11, 1.3);
  L.position.set(f.x + f.nx * 0.6, yy - 0.2, f.z + f.nz * 0.6);
  ctx.scene.add(L);
  ctx.anims.push((dt, t, alarm) => {
    if (!alarm) { L.intensity = 0; lampMat.color.setHex(0x330000); return; }
    const p = Math.pow(0.5 + 0.5 * Math.sin(t * 4.2), 2);
    L.intensity = 9 * p;
    lampMat.color.setRGB(0.25 + 0.75 * p, 0.03, 0.02);
  });
}

// ---------------------------------------------------------------- 门
function buildDoor(ctx, door, side, offset, otherRoom) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const g = new THREE.Group();
  g.position.set(f.x, 0, f.z);
  g.rotation.y = f.ry;
  ctx.root.add(g);
  const frameMat = lam(0x2e3236);
  const p = { parent: g };
  ctx.box(0.16, 2.5, 0.22, frameMat, -0.79, 0, 0.05, p);
  ctx.box(0.16, 2.5, 0.22, frameMat, 0.79, 0, 0.05, p);
  ctx.box(1.74, 0.2, 0.22, frameMat, 0, 2.4, 0.05, p);
  ctx.box(1.42, 2.4, 0.02, basic(0x020202), 0, 0, 0.01, p);
  // 滑动门板
  const panel = new THREE.Group();
  panel.position.set(0, 0, 0.06);
  g.add(panel);
  ctx.box(1.42, 2.4, 0.07, lam(door.outer ? 0xb8a46a : 0x8a9098), 0, 0, 0, { parent: panel });
  if (door.outer) {
    // 外舱门：圆形观察窗 + 加强环
    const win = ctx.mesh(new THREE.CircleGeometry(0.22, 12), basic(0x0a1830), 0, 1.5, 0.045, panel);
    const ring = ctx.mesh(new THREE.TorusGeometry(0.25, 0.04, 4, 12), lam(0x3a3a34), 0, 1.5, 0.05, panel);
    win.rotation.y = ring.rotation.y = 0;
  } else ctx.box(0.44, 0.34, 0.08, lam(0x10161a), 0, 1.55, 0.005, { parent: panel });
  const haz = ctx.box(1.42, 0.22, 0.075, lam(0xffffff, { map: TEX.hazard }), 0, 0.05, 0.002, { parent: panel });
  haz.material.map = retex(TEX.hazard, 3, 0.5);
  // 状态灯
  const lightMat = basic(0x20ff40);
  ctx.box(0.2, 0.09, 0.05, lightMat, 0, 2.62, 0.12, p);
  // 门牌
  const sign = ctx.mesh(new THREE.PlaneGeometry(0.64, 0.2), lam(0xffffff, { map: labelTex('→ ' + ROOMS[otherRoom].name, ROOMS[otherRoom].en) }), 0.6, 2.82, 0.03, g);
  sign.position.x = 0;
  // 路障木板
  const barricade = new THREE.Group();
  barricade.position.z = 0.22;
  g.add(barricade);
  const plankMat = lam(0x7a8088);
  [[-0.35, 0.95], [0.4, 1.45], [-0.2, 1.95], [0.1, 0.6]].forEach(([r, y]) => {
    const pl = ctx.box(2.0, 0.17, 0.06, plankMat, 0, y, 0, { parent: barricade });
    pl.rotation.z = r;
  });
  ctx.box(0.9, 0.7, 0.5, lam(0xffffff, { map: TEX.crate }), -0.3, 0, 0.15, { parent: barricade });
  barricade.visible = false;
  // 隔离闸门（仅培养室门）
  let blast = null;
  if (door.id === 'lab-corridor') {
    blast = new THREE.Group();
    g.add(blast);
    ctx.box(1.9, 2.7, 0.22, lam(0xffffff, { map: retex(TEX.hazard, 3, 4) }), 0, 0, 0.18, { parent: blast });
    ctx.box(1.5, 0.5, 0.05, lam(0x2a2a2a), 0, 1.1, 0.3, { parent: blast });
    blast.visible = false;
    blast.position.y = 2.6;
  }
  const anchor = { x: f.x + f.nx * 0.75, z: f.z + f.nz * 0.75 };
  ctx.anchors[otherRoom] = anchor;
  const vis = { door, group: g, panel, lightMat, barricade, blast, open: 0, shake: 0, blastY: 2.6 };
  ctx.doorVis[otherRoom] = vis;
  return vis;
}

export function updateDoorVis(v, dt, t, nearby) {
  const d = v.door;
  const target = (!d.locked && !d.sealed && !d.broken && (d.pulse > 0 || nearby)) ? 1 : 0;
  v.open += (target - v.open) * Math.min(1, dt * 6);
  if (d.broken) {
    v.panel.position.set(0.15, 0.08, 0.9);
    v.panel.rotation.set(-Math.PI / 2 + 0.08, 0, 0.25);
  } else {
    v.panel.position.set(v.open * 1.48, 0, 0.06);
    v.panel.rotation.set(0, 0, 0);
  }
  if (v.shake > 0) {
    v.shake -= dt;
    v.panel.position.z += Math.sin(t * 70) * 0.03 * v.shake * 4;
    v.barricade.position.z = 0.22 + Math.sin(t * 60) * 0.03;
  }
  v.barricade.visible = d.barricade > 0;
  let c;
  if (d.sealed) c = 0xff8a00;
  else if (d.broken) c = Math.sin(t * 23) > 0.6 ? 0xff3010 : 0x050505;
  else if (d.locked || d.barricade > 0) c = 0xff1810;
  else c = 0x20ff40;
  v.lightMat.color.setHex(c);
  if (v.blast) {
    v.blast.visible = d.sealed || v.blastY < 2.59;
    if (d.sealed) { v.blastY = Math.max(0, v.blastY - dt * 3.5); }
    v.blast.position.y = v.blastY;
  }
}

// ---------------------------------------------------------------- 家具
function desk(ctx, x, z, w, d, ry = 0, top = 0x5b4f43) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; ctx.root.add(g);
  ctx.box(w, 0.06, d, lam(top), 0, 0.74, 0, { parent: g });
  ctx.box(w - 0.1, 0.7, 0.04, lam(0x3a3d40), 0, 0.04, -d / 2 + 0.05, { parent: g });
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => ctx.box(0.05, 0.74, 0.05, lam(0x2a2c2e), sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), { parent: g }));
  const swap = Math.abs(Math.sin(ry)) > 0.7;
  ctx.block(x, z, swap ? d : w, swap ? w : d);
  return g;
}
function monitor(ctx, parent, x, y, z, tex = TEX.screen, ry = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  ctx.box(0.46, 0.34, 0.3, lam(0x2c2e30), 0, 0.06, 0, { parent: g });
  const s = ctx.mesh(new THREE.PlaneGeometry(0.4, 0.28), basic(0xffffff, { map: tex }), 0, 0.23, 0.151, g);
  ctx.box(0.12, 0.06, 0.12, lam(0x2c2e30), 0, 0, 0, { parent: g });
  return s;
}
function shelf(ctx, x, z, w, d, h, ry = 0, fill = true) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; ctx.root.add(g);
  const m = lam(0x4a4f55);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => ctx.box(0.05, h, 0.05, m, sx * (w / 2 - 0.03), 0, sz * (d / 2 - 0.03), { parent: g }));
  const levels = 4;
  for (let i = 0; i < levels; i++) {
    const y = 0.1 + i * (h - 0.2) / (levels - 1);
    ctx.box(w, 0.03, d, m, 0, y, 0, { parent: g });
    if (!fill || i === levels - 1) continue;
    let cx = -w / 2 + 0.1;
    while (cx < w / 2 - 0.3) {
      const bw = rand(0.2, 0.45), bh = rand(0.15, 0.4);
      if (Math.random() < 0.8) {
        const col = [0x8a7a5a, 0x6e6a60, 0x5d6b70, 0x9a9a8a, 0x40504a][Math.floor(Math.random() * 5)];
        ctx.box(bw, bh, d * rand(0.6, 0.9), lam(col), cx + bw / 2, y + 0.03, 0, { parent: g });
      }
      cx += bw + 0.05;
    }
  }
  const swap = Math.abs(Math.sin(ry)) > 0.7;
  ctx.block(x, z, swap ? d : w, swap ? w : d);
  return g;
}
function crate(ctx, x, z, s = 1, y = 0, ry = 0) {
  const m = ctx.box(s, s, s, lam(0xffffff, { map: TEX.crate }), x, y, z, { ry });
  if (y === 0) ctx.block(x, z, s, s);
  return m;
}
function barrel(ctx, x, z, col = 0x3c5a7a, haz = false) {
  ctx.cyl(0.3, 0.3, 0.9, lam(col), x, 0, z, 10, { block: true });
  ctx.cyl(0.31, 0.31, 0.05, lam(0x222222), x, 0.3, z, 10);
  ctx.cyl(0.31, 0.31, 0.05, lam(0x222222), x, 0.62, z, 10);
  if (haz) ctx.cyl(0.305, 0.305, 0.16, lam(0xffffff, { map: TEX.hazard }), x, 0.4, z, 10);
}
function chair(ctx, x, z, ry) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; ctx.root.add(g);
  const m = lam(0x26292e);
  ctx.box(0.44, 0.07, 0.42, m, 0, 0.44, 0, { parent: g });
  ctx.box(0.44, 0.5, 0.06, m, 0, 0.5, -0.19, { parent: g });
  ctx.cyl(0.03, 0.03, 0.42, lam(0x444444), 0, 0.02, 0, 6, { parent: g });
  return g;
}
function tank(ctx, x, z, r, h, liquidCol, specimen = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); ctx.root.add(g);
  const metal = lam(0x3b4044);
  ctx.cyl(r + 0.15, r + 0.2, 0.35, metal, 0, 0, 0, 14, { parent: g });
  ctx.cyl(r + 0.15, r + 0.15, 0.3, metal, 0, h + 0.35, 0, 14, { parent: g });
  const liquid = ctx.cyl(r - 0.03, r - 0.03, h * 0.92, basic(liquidCol, { transparent: true, opacity: 0.42, depthWrite: false }), 0, 0.35, 0, 14, { parent: g });
  const glass = ctx.cyl(r, r, h, lam(0xbfffe8, { transparent: true, opacity: 0.18, depthWrite: false, emissive: 0x0a2a20 }), 0, 0.35, 0, 14, { parent: g });
  ctx.cyl(0.07, 0.07, 1.2, metal, r * 0.5, h + 0.65, 0, 6, { parent: g });
  ctx.cyl(0.07, 0.07, 1.2, metal, -r * 0.5, h + 0.65, 0, 6, { parent: g });
  if (specimen) {
    const sm = lam(0x2a1612, { emissive: 0x050200 });
    const s = ctx.mesh(new THREE.SphereGeometry(0.22 * specimen, 7, 5), sm, 0, 1.35, 0, g);
    s.scale.set(1, 1.6, 0.9);
    ctx.mesh(new THREE.SphereGeometry(0.13 * specimen, 6, 4), sm, 0.05, 1.82, 0.04, g);
    ctx.anims.push((dt, t) => { s.position.y = 1.35 + Math.sin(t * 0.7 + x) * 0.05; s.rotation.y += dt * 0.1; });
  }
  ctx.block(x, z, (r + 0.2) * 2, (r + 0.2) * 2);
  return { group: g, glass, liquid };
}
function pillar(ctx, x, z) {
  ctx.box(0.6, ctx.H, 0.6, lam(0x8d8679), x, 0, z, { block: true });
  ctx.box(0.66, 0.12, 0.66, lam(0x2c2a28), x, 0, z);
}
function bench(ctx, x, z, len, ry = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; ctx.root.add(g);
  ctx.box(len, 0.06, 0.42, lam(0x4d3a2a), 0, 0.42, 0, { parent: g });
  ctx.box(0.06, 0.42, 0.36, lam(0x222222), -len / 2 + 0.15, 0, 0, { parent: g });
  ctx.box(0.06, 0.42, 0.36, lam(0x222222), len / 2 - 0.15, 0, 0, { parent: g });
  const swap = Math.abs(Math.sin(ry)) > 0.7;
  ctx.block(x, z, swap ? 0.42 : len, swap ? len : 0.42);
}
function plant(ctx, x, z) {
  ctx.cyl(0.22, 0.17, 0.45, lam(0x3a3430), x, 0, z, 8, { block: true });
  for (let i = 0; i < 5; i++) {
    const l = ctx.box(0.05, rand(0.4, 0.8), 0.05, lam(0x3b3a22), x + rand(-0.1, 0.1), 0.45, z + rand(-0.1, 0.1));
    l.rotation.set(rand(-0.6, 0.6), 0, rand(-0.6, 0.6));
  }
}
function extinguisher(ctx, side, offset) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const x = f.x + f.nx * 0.15, z = f.z + f.nz * 0.15;
  ctx.cyl(0.09, 0.09, 0.5, lam(0xb01010), x, 0.6, z, 8);
  ctx.cyl(0.03, 0.05, 0.1, lam(0x222222), x, 1.1, z, 6);
}
function pipeRun(ctx, x1, x2, y, z, r, axis = 'x', mat = lam(0x4b5258)) {
  const len = Math.abs(x2 - x1);
  const m = ctx.mesh(new THREE.CylinderGeometry(r, r, len, 8), mat, (x1 + x2) / 2, y, z);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  else { m.rotation.x = Math.PI / 2; m.position.set(z, y, (x1 + x2) / 2); }
  return m;
}

// 太空站道具：软包货袋、设备机架、墙面控制面板、扶手
function cargoBags(ctx, x, z, n = 3, ry = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; ctx.root.add(g);
  const cols = [0xdedbd2, 0xcfccc2, 0xe6e3da];
  let y = 0;
  for (let i = 0; i < n; i++) {
    const w = rand(0.55, 0.7), h = rand(0.3, 0.42), d = rand(0.4, 0.5);
    ctx.box(w, h, d, lam(cols[i % 3]), rand(-0.04, 0.04), y, 0, { parent: g });
    ctx.box(w + 0.01, 0.04, 0.06, lam(0x2a4a7a), 0, y + h * 0.5, 0, { parent: g });
    y += h;
  }
  const swap = Math.abs(Math.sin(ry)) > 0.7;
  ctx.block(x, z, swap ? 0.5 : 0.72, swap ? 0.72 : 0.5);
}
function rack(ctx, side, offset, w = 1.1, h = 2.1, col = 0xc9ccc8) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const g = new THREE.Group(); g.position.set(f.x + f.nx * 0.3, 0, f.z + f.nz * 0.3); g.rotation.y = f.ry; ctx.root.add(g);
  ctx.box(w, h, 0.6, lam(col), 0, 0, 0, { parent: g });
  for (let i = 0; i < 4; i++) ctx.box(w - 0.12, 0.02, 0.02, lam(0x6a6e70), 0, 0.35 + i * 0.45, 0.3, { parent: g });
  ctx.mesh(new THREE.PlaneGeometry(w * 0.45, 0.22), basic(0xffffff, { map: TEX.screen }), -w * 0.18, 1.35, 0.305, g);
  const led = basic(0x30ff60);
  [0.2, 0.3, 0.4].forEach((dx, i) => ctx.box(0.03, 0.03, 0.01, i === 2 ? basic(0xffa020) : led, w * 0.18 + dx - 0.3, 1.25, 0.305, { parent: g }));
  const swap = side === 'E' || side === 'W';
  ctx.block(g.position.x, g.position.z, swap ? 0.6 : w, swap ? w : 0.6);
  return g;
}
function wallPanel(ctx, side, offset, y = 1.35, w = 1.0, h = 0.7) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const g = new THREE.Group(); g.position.set(f.x + f.nx * 0.06, y, f.z + f.nz * 0.06); g.rotation.y = f.ry; ctx.root.add(g);
  ctx.box(w, h, 0.1, lam(0x2c3134), 0, -h / 2, 0, { parent: g });
  ctx.mesh(new THREE.PlaneGeometry(w * 0.6, h * 0.5), basic(0xffffff, { map: TEX.screen }), -w * 0.12, 0.05, 0.055, g);
  for (let i = 0; i < 3; i++) ctx.box(0.05, 0.05, 0.02, basic([0x30ff60, 0xffa020, 0x30a0ff][i]), w * 0.32, 0.18 - i * 0.14, 0.055, { parent: g });
  return g;
}
function handrail(ctx, side, offset, len, y = 1.05) {
  const f = wallFrame(side, offset, ctx.W, ctx.D);
  const m = ctx.mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), lam(0xc8a030), f.x + f.nx * 0.09, y, f.z + f.nz * 0.09);
  m.rotation.set(0, f.ry, Math.PI / 2);
}

// ---------------------------------------------------------------- 各房间
const BUILDERS = {
  lab(ctx) {
    shell(ctx, TEX.floorLab, TEX.wallLab);
    ambient(ctx, 0.5, 0x7f9a90);
    fluoro(ctx, -2.2, -0.6, { intensity: 14, flicker: 0.25 });
    fluoro(ctx, 2.4, 1.4, { intensity: 12 });
    alarmLamp(ctx, 'W', 2.8);
    alarmLamp(ctx, 'S', -2.0);
    // 主培养舱 S-07
    const t = tank(ctx, -1.4, 0.2, 0.95, 2.3, 0x168a58);
    t.liquid.material.opacity = 0.2;
    t.glass.material.emissive.setHex(0x041810);
    const crack = ctx.cyl(0.98, 0.98, 2.3, basic(0xffffff, { map: TEX.cracks, transparent: true, opacity: 0, depthWrite: false }), 0, 0.35, 0, 14, { parent: t.group });
    const plate = ctx.mesh(new THREE.PlaneGeometry(0.4, 0.2), lam(0xffffff, { map: TEX.plate07 }), 0, 0.2, 1.17, t.group);
    plate.rotation.y = 0;
    const tankLight = new THREE.PointLight(0x2cff9a, 6, 7, 1.4);
    tankLight.position.set(-0.75, 1.6, -0.25);
    ctx.scene.add(tankLight);
    // 碎玻璃与积液（破舱后显示）
    const shards = new THREE.Group(); ctx.root.add(shards); shards.visible = false;
    const shardMat = lam(0xcfffee, { transparent: true, opacity: 0.6, emissive: 0x103028 });
    for (let i = 0; i < 22; i++) {
      const a = rand(0, Math.PI * 2), d = rand(0.9, 2.4);
      const s = ctx.box(rand(0.08, 0.3), 0.015, rand(0.05, 0.2), shardMat, -1.4 + Math.cos(a) * d, 0.005, 0.2 + Math.sin(a) * d, { parent: shards });
      s.rotation.y = rand(0, 3);
    }
    const puddle = ctx.mesh(new THREE.CircleGeometry(2.3, 16), basic(0x1f8a5a, { transparent: true, opacity: 0.35, depthWrite: false }), -1.2, 0.012, 0.6);
    puddle.rotation.x = -Math.PI / 2; puddle.visible = false;
    ctx.extras.tank = { ...t, crack, shards, puddle, light: tankLight };
    // 西墙标本舱
    [-2.6, -0.8, 1.0, 2.8].forEach((z, i) => tank(ctx, -4.25, z, 0.42, 1.9, i % 2 ? 0x3aa070 : 0x6a9a40, 1));
    // 南墙实验台（门在 x=0）
    desk(ctx, -2.9, 3.45, 2.4, 0.85, 0, 0xbfc4c0);
    desk(ctx, 3.0, 3.45, 2.4, 0.85, 0, 0xbfc4c0);
    const deskTop = ctx.root;
    monitor(ctx, deskTop, -3.4, 0.8, 3.55, TEX.screen, Math.PI);
    monitor(ctx, deskTop, 2.5, 0.8, 3.55, TEX.screen, Math.PI);
    ctx.cyl(0.05, 0.08, 0.3, lam(0x2c3c3c), -2.2, 0.8, 3.4, 6);
    for (let i = 0; i < 5; i++) ctx.cyl(0.04, 0.04, rand(0.12, 0.22), basic([0x6af0c0, 0xe0e070, 0xff7060][i % 3], { transparent: true, opacity: 0.7 }), 3.4 + i * 0.12, 0.8, 3.3, 6);
    // 中央不锈钢台 + 显微镜
    desk(ctx, 2.2, 0.0, 1.6, 0.8, Math.PI / 2, 0x9aa3a6);
    ctx.box(0.3, 0.06, 0.3, lam(0x2c3134), 2.15, 0.8, 0);
    ctx.cyl(0.035, 0.035, 0.32, lam(0x2c3134), 2.25, 0.86, 0, 6);
    ctx.box(0.12, 0.1, 0.22, lam(0xd8dcda), 2.2, 1.12, 0);
    // 东墙控制台
    ctx.box(0.7, 1.05, 2.0, lam(0x30353a), 4.6, 0, 1.2, { block: true });
    ctx.mesh(new THREE.PlaneGeometry(1.6, 0.35), basic(0xffffff, { map: TEX.screen }), 4.24, 1.2, 1.2).rotation.y = -Math.PI / 2;
    // 地面线缆
    pipeRun(ctx, -4.6, -2.4, 0.04, -0.4, 0.04);
    pipeRun(ctx, -4.6, -2.4, 0.04, 0.0, 0.03, 'x', lam(0x222222));
    wallDecal(ctx, 'W', -1.8, 1.9, 0.5, 0.5, lam(0xffffff, { map: TEX.bio, transparent: true }));
    wallDecal(ctx, 'S', -1.3, 1.9, 0.45, 0.45, lam(0xffffff, { map: TEX.bio, transparent: true }));
    porthole(ctx, 'E', -2.6, 1.9, 0.42);
    // 收容舱正前方的监测台：李博士平时就站在这里盯着 S-07
    const ped = new THREE.Group(); ped.position.set(-1.4, 0, 1.85); ctx.root.add(ped);
    ctx.box(0.55, 0.95, 0.32, lam(0x30353a), 0, 0, 0, { parent: ped });
    const scr = ctx.mesh(new THREE.PlaneGeometry(0.5, 0.32), basic(0xffffff, { map: TEX.screen }), 0, 1.08, 0.04, ped);
    scr.rotation.x = -0.7;
    ctx.box(0.08, 0.04, 0.02, basic(0x30ff60), 0.18, 0.88, 0.17, { parent: ped });
    ctx.block(-1.4, 1.85, 0.55, 0.32);
    ctx.station(-1.4, 2.45, Math.PI, 'work.labTank', ['li'], 'type');
    wallPanel(ctx, 'S', 1.35, 1.45, 0.45, 0.4);
    ctx.faultSpot = { x: 1.35, z: 3.2, face: 0 };
    ctx.station(-2.9, 2.75, 0, 'work.labBench', ['li'], 'work');
    ctx.station(1.45, 0.1, Math.PI / 2, 'work.microscope', ['li'], 'work');
    ctx.hides.push({ x: 3.1, z: 2.55 }, { x: 3.4, z: -0.9 }, { x: -3.5, z: -2.2 });
  },

  corridor(ctx) {
    shell(ctx, TEX.floorCor, TEX.wallCor);
    ambient(ctx, 0.45, 0x8a8f86);
    fluoro(ctx, -6, 0, { intensity: 11, flicker: 0.6 });
    fluoro(ctx, 0, 0, { intensity: 11 });
    fluoro(ctx, 6, 0, { intensity: 11, flicker: 0.15 });
    alarmLamp(ctx, 'S', -3);
    alarmLamp(ctx, 'S', 6);
    // 顶部管线
    pipeRun(ctx, -9, 9, 2.7, 1.55, 0.11);
    pipeRun(ctx, -9, 9, 2.82, 1.25, 0.07, 'x', lam(0x6a4a2a));
    pipeRun(ctx, -9, 9, 2.55, 1.75, 0.05, 'x', lam(0x2c4c3a));
    // 地面黄线
    [-1.55, 1.55].forEach((z) => {
      const s = ctx.mesh(new THREE.PlaneGeometry(17.6, 0.08), basic(0x8c7a10), 0, 0.01, z);
      s.rotation.x = -Math.PI / 2;
    });
    // 生命维持机架（赵工的检修点）、设备机架、货袋
    rack(ctx, 'N', 1.6, 1.3, 2.2, 0xbfc3c0);
    wallPanel(ctx, 'N', 0.4, 1.5, 0.7, 0.5);
    rack(ctx, 'S', -2.2, 1.2, 2.0);
    rack(ctx, 'S', 2.6, 1.2, 2.0, 0xb8bdc0);
    cargoBags(ctx, -7.6, -1.35, 3);
    cargoBags(ctx, 7.6, 1.35, 2);
    extinguisher(ctx, 'S', 4.4);
    [-1.85, 1.85].forEach((z) => handrail(ctx, z < 0 ? 'N' : 'S', z < 0 ? -7.5 : 6.5, 2.6));
    wallDecal(ctx, 'N', 3.2, 1.9, 0.4, 0.4, lam(0xffffff, { map: TEX.bio, transparent: true }));
    porthole(ctx, 'N', -1.2, 1.75, 0.4);
    porthole(ctx, 'N', 8.0, 1.75, 0.4);
    ctx.station(1.6, -1.15, Math.PI, 'work.lifeSupport', ['zhao'], 'inspect');
    ctx.faultSpot = { x: 0.4, z: -1.35, face: Math.PI };
    ctx.hides.push({ x: -2.2, z: 1.05 }, { x: -6.9, z: -1.3 }, { x: 6.9, z: 1.3 });
  },

  storage(ctx) {
    shell(ctx, TEX.floorConcrete, TEX.wallStorage);
    ambient(ctx, 0.42, 0x8f8a7a);
    fluoro(ctx, 0, 0, { intensity: 12, flicker: 1.2, color: 0xfff0d0 });
    alarmLamp(ctx, 'S', 1.3);
    shelf(ctx, -2.2, 3.15, 2.2, 0.6, 2.2);
    shelf(ctx, 2.2, 3.15, 2.2, 0.6, 2.2);
    shelf(ctx, 3.15, 2.3, 1.8, 0.6, 2.2, Math.PI / 2);
    // 工程工作台：台钳、拆开的面板、工具板
    desk(ctx, 3.0, -2.2, 2.0, 0.8, Math.PI / 2, 0x5e6266);
    ctx.box(0.18, 0.14, 0.24, lam(0x3a4a6a), 3.05, 0.8, -2.9);
    ctx.box(0.7, 0.03, 0.5, lam(0x3a7a4a), 3.0, 0.8, -2.0);
    for (let i = 0; i < 6; i++) ctx.box(0.04, 0.012, 0.03, basic([0xffd040, 0x40ff80, 0xff5040][i % 3]), 2.85 + (i % 3) * 0.12, 0.83, -2.1 + Math.floor(i / 3) * 0.15);
    ctx.cyl(0.04, 0.05, 0.22, lam(0xd0a020), 3.1, 0.8, -1.5, 6);
    wallDecal(ctx, 'E', -2.2, 1.55, 1.8, 0.8, lam(0x4a4f4a));
    for (let i = 0; i < 7; i++) wallDecal(ctx, 'E', -2.9 + i * 0.23, 1.6 + (i % 2) * 0.15, 0.05, 0.4, lam(0x9aa0a4));
    const lamp = new THREE.PointLight(0xfff0d0, 3, 3.5, 1.5); lamp.position.set(2.6, 1.9, -2.2); ctx.scene.add(lamp);
    // 镇静剂药箱（南侧货架）
    const kit = new THREE.Group(); kit.position.set(2.0, 1.2, 3.05); ctx.root.add(kit);
    ctx.box(0.42, 0.26, 0.3, lam(0xe6e6e0), 0, 0, 0, { parent: kit });
    ctx.box(0.08, 0.2, 0.01, basic(0x20d060), 0, 0.03, -0.155, { parent: kit });
    ctx.box(0.2, 0.06, 0.01, basic(0x20d060), 0, 0.1, -0.155, { parent: kit });
    const kitLight = new THREE.PointLight(0x40ff80, 2.5, 2.5, 1.5);
    kitLight.position.set(2.0, 1.4, 2.6); ctx.scene.add(kitLight);
    ctx.extras.kit = { group: kit, light: kitLight };
    ctx.items.sedative = { x: 2.0, z: 2.45 };
    // 货袋与气瓶（氧气蓝、氮气灰）
    cargoBags(ctx, -0.7, -0.6, 3);
    cargoBags(ctx, 0.1, -0.7, 2, 0.3);
    barrel(ctx, -2.4, -2.5, 0x2c5a9a);
    barrel(ctx, -1.7, -2.6, 0x8a8f94);
    barrel(ctx, -2.5, -1.8, 0x2c5a9a);
    ctx.station(2.15, -2.2, Math.PI / 2, 'work.workbench', ['zhao'], 'work');
    ctx.station(-2.2, 2.35, 0, 'work.inventory', null, 'inspect');
    ctx.hides.push({ x: -0.8, z: 0.4 }, { x: -1.4, z: -1.6 });
  },

  security(ctx) {
    shell(ctx, TEX.floorSec, TEX.wallSec);
    ambient(ctx, 0.5, 0x8c93a8);
    fluoro(ctx, -1.5, 0, { intensity: 13 });
    fluoro(ctx, 2.0, 0.5, { intensity: 10, flicker: 0.2 });
    alarmLamp(ctx, 'S', 2.4);
    // 南墙监控台
    const d1 = desk(ctx, -2.4, 3.05, 2.6, 0.8, 0, 0x3d4148);
    monitor(ctx, ctx.root, -3.1, 0.8, 3.2, TEX.cctv, Math.PI);
    monitor(ctx, ctx.root, -2.4, 0.8, 3.2, TEX.cctv, Math.PI);
    monitor(ctx, ctx.root, -1.7, 0.8, 3.2, TEX.cctv, Math.PI);
    desk(ctx, 2.4, 3.05, 2.4, 0.8, 0, 0x3d4148);
    monitor(ctx, ctx.root, 2.4, 0.8, 3.2, TEX.screen, Math.PI);
    // 飞控台上方的大屏
    wallDecal(ctx, 'S', -2.4, 2.05, 2.2, 0.75, basic(0xffffff, { map: TEX.cctv }));
    wallDecal(ctx, 'S', 2.4, 2.0, 1.4, 0.6, basic(0xffffff, { map: TEX.screen }));
    ctx.box(0.2, 0.08, 0.16, lam(0x222222), 2.0, 0.8, 2.9);
    // 武器柜与弹药箱
    ctx.box(0.5, 2.0, 1.3, lam(0x2c3a2a), -3.75, 0, -2.0, { block: true });
    ctx.box(0.02, 1.7, 1.1, lam(0x161e14), -3.49, 0.15, -2.0);
    const ammo = ctx.box(0.45, 0.4, 0.8, lam(0xffffff, { map: TEX.militaryCrate }), -3.2, 0, -2.0, { ry: Math.PI / 2 });
    ctx.extras.ammo = ammo;
    ctx.items.ammo = { x: -2.6, z: -2.0 };
    // 储物柜
    for (let i = 0; i < 3; i++) ctx.box(0.5, 1.9, 0.55, lam(0x5b6370), -3.75, 0, 1.4 + i * 0.58, { block: true });
    // 中央任务规划台（矮台面，台面是屏幕）
    ctx.box(1.3, 0.9, 0.8, lam(0x2c3134), 0.6, 0, -0.7, { block: true });
    ctx.mesh(new THREE.PlaneGeometry(1.2, 0.7), basic(0xffffff, { map: TEX.screen }), 0.6, 0.905, -0.7).rotation.x = -Math.PI / 2;
    ctx.box(1.36, 0.04, 0.86, lam(0x8a9096), 0.6, 0.86, -0.7);
    handrail(ctx, 'N', -1.5, 2.4);
    // 饮水机
    ctx.box(0.35, 1.1, 0.35, lam(0xd0d4d8), 3.6, 0, 1.7, { block: true });
    ctx.cyl(0.14, 0.14, 0.4, basic(0x6aa8d0, { transparent: true, opacity: 0.6 }), 3.6, 1.1, 1.7, 8);
    porthole(ctx, 'N', 0.6, 1.8, 0.45);
    porthole(ctx, 'N', 2.6, 1.8, 0.45);
    ctx.station(-2.4, 2.3, 0, 'work.flight', ['wang'], 'type');
    ctx.station(2.4, 2.3, 0, 'work.comms', null, 'type');
    ctx.station(-3.0, -2.0, -Math.PI / 2, 'work.locker', ['wang', 'chen'], 'inspect');
    ctx.hides.push({ x: 0.6, z: 0.05 }, { x: 3.1, z: 1.2 });
  },

  hall(ctx) {
    shell(ctx, TEX.floorHall, TEX.wallHall, 1.5);
    ambient(ctx, 0.48, 0x9a9080);
    fluoro(ctx, -2.2, -1.5, { intensity: 14 });
    fluoro(ctx, 2.2, 1.5, { intensity: 14, flicker: 0.3 });
    fluoro(ctx, -2.2, 2.5, { intensity: 9 });
    alarmLamp(ctx, 'W', 2.6);
    alarmLamp(ctx, 'S', 3.2);
    // 值守台（东墙南段，让出通往气闸舱的东侧舱门）
    ctx.box(1.0, 1.05, 1.9, lam(0x6e5a44), 3.6, 0, 2.75, { block: true });
    ctx.box(1.1, 0.06, 2.0, lam(0x2a2420), 3.6, 1.05, 2.75);
    monitor(ctx, ctx.root, 3.8, 1.11, 2.75, TEX.screen, -Math.PI / 2);
    rack(ctx, 'N', 3.3, 1.2, 2.3);
    rack(ctx, 'N', -3.6, 1.2, 2.3, 0xbfc3c0);
    cargoBags(ctx, -4.4, 3.0, 3, Math.PI / 2);
    // 四个舱门之间的中央环形地标
    const ring = ctx.mesh(new THREE.RingGeometry(1.1, 1.25, 24), basic(0x6a6a40, { transparent: true, opacity: 0.5 }), 0, 0.012, 0.3);
    ring.rotation.x = -Math.PI / 2;
    handrail(ctx, 'W', 2.9, 1.6);
    wallDecal(ctx, 'W', 1.8, 2.3, 2.6, 0.8, lam(0xffffff, { map: TEX.logo }));
    // 出口指示牌
    const sign = ctx.mesh(new THREE.PlaneGeometry(0.9, 0.34), basic(0xffffff, { map: TEX.exitSign }), 0, 3.0, 4.42);
    sign.rotation.y = Math.PI;
    porthole(ctx, 'E', -3.0, 2.2, 0.5);
    ctx.station(2.85, 2.75, Math.PI / 2, 'work.watch', ['chen', 'wang'], 'type');
    ctx.hides.push({ x: -3.8, z: 3.0 }, { x: 3.3, z: -3.0 }, { x: -3.6, z: -3.0 });
  },

  exit(ctx) {
    shell(ctx, TEX.floorExit, TEX.wallExit);
    ambient(ctx, 0.42, 0x8a8a80);
    fluoro(ctx, 0, -1.2, { intensity: 12, flicker: 0.4 });
    fluoro(ctx, 0, 1.6, { intensity: 10 });
    // 出口闸门
    const gate = new THREE.Group(); gate.position.set(0, 0, ctx.D / 2 - 0.05); ctx.root.add(gate);
    ctx.box(4.6, 3.1, 0.2, lam(0xffffff, { map: retex(TEX.hazard, 6, 4) }), 0, 0, -0.02, { parent: gate });
    const shutter = ctx.box(4.0, 2.8, 0.12, lam(0xffffff, { map: retex(TEX.roller, 4, 4) }), 0, 0, -0.15, { parent: gate });
    ctx.box(4.2, 0.18, 0.18, lam(0x2a2a2a), 0, 2.8, -0.2, { parent: gate });
    const exitSign = ctx.mesh(new THREE.PlaneGeometry(1.1, 0.42), basic(0xffffff, { map: TEX.exitSign }), 0, 3.12, ctx.D / 2 - 0.12);
    exitSign.rotation.y = Math.PI;
    // 旋转警示灯
    const beacons = [];
    [-2.6, 2.6].forEach((x) => {
      const b = new THREE.Group(); b.position.set(x, 2.9, ctx.D / 2 - 0.3); ctx.root.add(b);
      const domeMat = basic(0x400000);
      ctx.cyl(0.13, 0.15, 0.22, domeMat, 0, 0, 0, 8, { parent: b });
      const L = new THREE.PointLight(0xff2200, 0, 9, 1.3);
      L.position.set(x, 2.6, ctx.D / 2 - 0.8); ctx.scene.add(L);
      beacons.push({ b, L, domeMat });
    });
    ctx.anims.push((dt, t, alarm) => {
      beacons.forEach(({ b, L, domeMat }, i) => {
        const p = alarm ? Math.pow(Math.max(0, Math.sin(t * 6 + i * 1.6)), 3) : 0;
        L.intensity = 10 * p;
        domeMat.color.setRGB(0.25 + 0.75 * p, 0.05, 0.02);
        b.rotation.y += dt * 6;
      });
    });
    ctx.extras.gate = { group: gate, shutter, shake: 0 };
    ctx.extras.gatePos = { x: 0, z: ctx.D / 2 - 0.9 };
    // 隔离栏
    ctx.box(1.6, 1.0, 0.12, lam(0xffffff, { map: retex(TEX.hazard, 2, 1) }), -2.6, 0, 0.6, { block: true });
    ctx.box(1.6, 1.0, 0.12, lam(0xffffff, { map: retex(TEX.hazard, 2, 1) }), 2.6, 0, 0.6, { block: true });
    rack(ctx, 'E', -1.6, 1.2, 2.2);
    wallPanel(ctx, 'W', -1.0, 1.5, 1.1, 0.75);
    extinguisher(ctx, 'E', 1.0);
    porthole(ctx, 'W', 1.4, 1.9, 0.42);
    // 松脱的货箱：三只独立的箱子，堆在摄像头正前方；安全员一只一只搬到东南角
    const crates = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group(); ctx.root.add(g);
      ctx.box(1.1, 0.84, 0.85, lam(0xd8d4c8), 0, 0, 0, { parent: g });
      ctx.box(1.12, 0.06, 0.87, lam(0x2a4a7a), 0, 0.39, 0, { parent: g });
      ctx.box(0.06, 0.86, 0.87, lam(0x2a4a7a), 0.3, 0, 0, { parent: g });
      ctx.box(0.3, 0.16, 0.01, lam(0xd0a020), -0.25, 0.5, 0.43, { parent: g });
      crates.push({ group: g, h: 0.84 });
    }
    ctx.extras.crates = crates;
    ctx.extras.crateStack = { x: -2.7, z: -2.2, ry: 0.35 };
    ctx.extras.crateDrop = { x: 3.05, z: 2.6, ry: 0.12 };
    ctx.block(-2.7, -2.2, 1.3, 1.2);
    ctx.items.cargo = {
      pick: { x: -2.05, z: -1.5, face: Math.atan2(-0.65, -0.7) },
      drop: { x: 2.4, z: 1.95, face: Math.atan2(0.65, 0.65) },
    };
    ctx.faultSpot = { ...ctx.items.cargo.pick };
    ctx.station(-1.6, 2.45, 0, 'work.capsule', null, 'inspect');
    ctx.station(-3.25, -1.0, -Math.PI / 2, 'work.dockPanel', null, 'type');
    ctx.hides.push({ x: -2.6, z: 1.2 }, { x: 2.6, z: 1.2 });
  },
  airlock(ctx) {
    shell(ctx, TEX.floorAirlock, TEX.wallAirlock);
    ambient(ctx, 0.5, 0x8a93a3);
    fluoro(ctx, 0, -0.4, { intensity: 11, flicker: 0.1 });
    alarmLamp(ctx, 'N', -1.2);
    // 宇航服架（东墙）
    const suitMat = lam(0xe6e8ea), visor = lam(0xc89a2a, { emissive: 0x2a1a00 });
    [-1.1, 0.7].forEach((z) => {
      const g = new THREE.Group(); g.position.set(2.55, 0, z); g.rotation.y = -Math.PI / 2; ctx.root.add(g);
      ctx.box(0.06, 2.0, 0.06, lam(0x3a3f44), 0, 0, -0.3, { parent: g });
      ctx.box(0.54, 0.7, 0.34, suitMat, 0, 1.1, 0, { parent: g });
      ctx.box(0.44, 0.52, 0.2, lam(0xd0d2d4), 0, 1.15, -0.26, { parent: g });
      ctx.mesh(new THREE.SphereGeometry(0.21, 8, 6), suitMat, 0, 1.68, 0.02, g);
      ctx.mesh(new THREE.SphereGeometry(0.16, 8, 6), visor, 0, 1.68, 0.1, g);
      ctx.box(0.2, 0.7, 0.22, suitMat, -0.13, 0.35, 0, { parent: g });
      ctx.box(0.2, 0.7, 0.22, suitMat, 0.13, 0.35, 0, { parent: g });
      ctx.box(0.15, 0.6, 0.17, suitMat, -0.36, 1.0, 0, { parent: g });
      ctx.box(0.15, 0.6, 0.17, suitMat, 0.36, 1.0, 0, { parent: g });
      ctx.block(2.55, z, 0.7, 0.8);
    });
    ctx.items.suit = { x: 1.6, z: -0.2 };
    // 气闸控制面板（北墙）
    ctx.box(0.9, 1.0, 0.3, lam(0x30353a), 1.2, 0.7, -2.35, { block: true });
    ctx.mesh(new THREE.PlaneGeometry(0.7, 0.4), basic(0xffffff, { map: TEX.screen }), 1.2, 1.35, -2.19);
    const pMat = basic(0x2060ff);
    ctx.box(0.3, 0.08, 0.08, pMat, 1.2, 1.85, -2.2);
    const pL = new THREE.PointLight(0x3080ff, 1.5, 4, 1.5); pL.position.set(1.2, 1.9, -1.8); ctx.scene.add(pL);
    // 排气效果：红色频闪 + 雾气
    const vL = new THREE.PointLight(0xff2a10, 0, 9, 1.2); vL.position.set(0, 2.2, 0.8); ctx.scene.add(vL);
    const mist = ctx.mesh(new THREE.PlaneGeometry(5.6, 2.6), basic(0xd8e4ee, { transparent: true, opacity: 0, depthWrite: false }), 0, 1.3, 0.6);
    ctx.extras.vent = 0;
    ctx.anims.push((dt, tt) => {
      const v = ctx.extras.vent;
      if (v <= 0) { vL.intensity = 0; mist.material.opacity = 0; pMat.color.setHex(0x2060ff); return; }
      ctx.extras.vent = Math.max(0, v - dt * 0.25);
      const p = Math.sin(tt * 18) > 0 ? 1 : 0.2;
      vL.intensity = 12 * p * v;
      pMat.color.setHex(p > 0.5 ? 0xff2010 : 0x400000);
      mist.material.opacity = 0.55 * Math.sin(Math.min(1, (1 - v) * 3) * Math.PI) * v;
    });
    // 摄像头下方的接线盒，线缆松脱垂下
    ctx.box(0.4, 0.3, 0.12, lam(0x3a3f44), -2.2, 2.2, -2.43);
    const cables = new THREE.Group(); ctx.root.add(cables);
    [[-2.3, 0x202020], [-2.15, 0xb02020], [-2.05, 0xd0a020]].forEach(([x, c], i) => {
      const m = ctx.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9 + i * 0.2, 4), lam(c), x, 1.75 - i * 0.1, -2.38, cables);
      m.rotation.z = (i - 1) * 0.2;
    });
    ctx.extras.faultVis = cables;
    ctx.faultSpot = { x: -1.95, z: -1.75, face: Math.PI };
    ctx.station(1.6, -0.2, Math.PI / 2, 'work.suits', null, 'inspect');
    ctx.station(1.2, -1.65, Math.PI, 'work.airlockPanel', ['zhao'], 'type');
    ctx.hides.push({ x: -1.8, z: 1.5 });
  },

  eva(ctx) {
    const { W, D } = ctx;
    ctx.scene.fog = null;
    // 月面静海：漆黑星空、头顶的地球、一望无际的灰色月壤
    const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 16, 12), basic(0xffffff, { map: retex(TEX.stars, 8, 4), side: THREE.BackSide, fog: false }));
    ctx.scene.add(sky);
    const earth = new THREE.Group(); earth.position.set(-36, 8, 24); ctx.scene.add(earth);
    earth.add(new THREE.Mesh(new THREE.SphereGeometry(3, 18, 12), basic(0x2a64c8)));
    const land = new THREE.Mesh(new THREE.SphereGeometry(3.02, 10, 8), basic(0x3a8a4a, { transparent: true, opacity: 0.55 }));
    land.scale.set(1, 0.6, 1); earth.add(land);
    const clouds = new THREE.Mesh(new THREE.SphereGeometry(3.08, 14, 10), basic(0xffffff, { transparent: true, opacity: 0.25 }));
    earth.add(clouds);
    ctx.scene.add(new THREE.AmbientLight(0x6a7488, 0.3));
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.8);
    sun.position.set(9, 6, -3);
    ctx.scene.add(sun);
    const ground = ctx.mesh(new THREE.PlaneGeometry(160, 160), lam(0xffffff, { map: retex(TEX.regolith, 40, 40) }), 0, 0, 0);
    ground.rotation.x = -Math.PI / 2;
    // 远处的陨石坑和石块（不在能走动的范围里）
    const rock = lam(0x7d7c78);
    for (let i = 0; i < 70; i++) {
      const a = rand(0, Math.PI * 2), r = rand(7, 45);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z < -D / 2 - 1 && Math.abs(x) < 20) continue;
      const s = rand(0.1, 0.6) * (r > 20 ? 2 : 1);
      const m = ctx.mesh(new THREE.DodecahedronGeometry(s, 0), rock, x, s * 0.35, z);
      m.rotation.set(rand(0, 3), rand(0, 3), 0); m.scale.y = rand(0.4, 0.8);
    }
    [[9, 9, 3], [-16, 14, 5], [20, -2, 4], [-9, 26, 7]].forEach(([x, z, r]) => {
      const rim = ctx.mesh(new THREE.TorusGeometry(r, r * 0.12, 6, 24), lam(0x9a9993), x, 0, z);
      rim.rotation.x = Math.PI / 2; rim.scale.z = 0.5;
      const pit = ctx.mesh(new THREE.CircleGeometry(r, 24), lam(0x55544f), x, 0.01, z);
      pit.rotation.x = -Math.PI / 2;
    });
    // 站体：气闸舱外壁和埋在月壤里的舱段（北侧）
    ctx.box(W, 3.2, 0.3, lam(0xffffff, { map: retex(TEX.hull, W / 2, 1.6) }), 0, 0, -D / 2 - 0.16);
    const shellCyl = ctx.mesh(new THREE.CylinderGeometry(1.9, 1.9, W + 6, 16, 1, false, 0, Math.PI), lam(0xc9cdd0), 0, 1.6, -D / 2 - 1.1);
    shellCyl.rotation.z = Math.PI / 2;
    const berm = ctx.mesh(new THREE.CylinderGeometry(2.6, 3.4, W + 8, 12, 1, false, 0, Math.PI), lam(0x8d8b85, { map: retex(TEX.regolith, 6, 2) }), 0, 0.2, -D / 2 - 2.6);
    berm.rotation.z = Math.PI / 2;
    // 地面太阳能阵列
    [[8, 1, 0.25], [8, -2.5, 0.25]].forEach(([x, z, ry]) => {
      ctx.box(0.08, 1.3, 0.08, lam(0x8a8e92), x, 0, z);
      const p = ctx.mesh(new THREE.PlaneGeometry(4.5, 2.4), lam(0xffffff, { map: retex(TEX.solar, 5, 2.5), side: THREE.DoubleSide, emissive: 0x050a20 }), x, 1.5, z);
      p.rotation.set(-0.8, ry + Math.PI / 2, 0, 'YXZ');
    });
    // 设备箱（可以躲在后面）
    ctx.box(1.2, 0.8, 0.9, lam(0xd8dadc), 0.6, 0, 2.2, { block: true });
    ctx.box(1.3, 0.06, 1.0, lam(0xc89a2a), 0.6, 0.8, 2.2);
    ctx.hides.push({ x: 0.6, z: 1.45 });
    // 高增益天线
    const ant = { x: 2.8, z: 1.3 };
    ctx.cyl(0.08, 0.1, 2.0, lam(0x9a9ea2), ant.x, 0, ant.z, 8, { block: true });
    ctx.box(0.5, 0.25, 0.5, lam(0x5a5e62), ant.x, 0, ant.z);
    const head = new THREE.Group(); head.position.set(ant.x, 2.0, ant.z); ctx.root.add(head);
    const dish = ctx.mesh(new THREE.SphereGeometry(0.75, 12, 6, 0, Math.PI * 2, 0, 0.9), lam(0xe8eaec, { side: THREE.DoubleSide }), 0, 0, 0, head);
    dish.rotation.x = Math.PI;
    ctx.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 4), lam(0x555555), 0, -0.25, 0, head);
    const lampMat = basic(0x20ff60);
    ctx.mesh(new THREE.SphereGeometry(0.07, 6, 4), lampMat, 0.3, -0.1, 0, head);
    const aL = new THREE.PointLight(0x20ff60, 1.2, 3, 1.5); aL.position.set(ant.x, 2.2, ant.z); ctx.scene.add(aL);
    head.rotation.set(-0.5, 2.4, 0);
    ctx.items.antenna = { x: ant.x - 0.9, z: ant.z - 0.4 };
    ctx.items.antennaBase = ant;

    // 发射台 LP-1 和备用上升器：全员撤离用
    const R = { x: -3.0, z: 2.0 };
    const pad = ctx.mesh(new THREE.CylinderGeometry(1.9, 2.0, 0.12, 24), lam(0x5a5c5e), R.x, 0.06, R.z);
    ctx.mesh(new THREE.CircleGeometry(1.4, 24), basic(0x1a1a1a, { transparent: true, opacity: 0.6 }), R.x, 0.125, R.z).rotation.x = -Math.PI / 2;
    void pad;
    const rocket = new THREE.Group(); rocket.position.set(R.x, 0.12, R.z); ctx.root.add(rocket);
    const white = lam(0xe6e8ea), dark = lam(0x2a2d31), gold = lam(0xc8a040, { emissive: 0x201000 });
    const P = (geo, mat, x, y, z) => ctx.mesh(geo, mat, x, y, z, rocket);
    P(new THREE.CylinderGeometry(0.62, 0.7, 0.55, 16), gold, 0, 0.75, 0);                 // 下降级残段（金色隔热层）
    P(new THREE.CylinderGeometry(0.62, 0.62, 2.2, 16), white, 0, 2.12, 0);                // 舱体
    P(new THREE.CylinderGeometry(0.63, 0.63, 0.12, 16), dark, 0, 1.45, 0);
    P(new THREE.CylinderGeometry(0.63, 0.63, 0.12, 16), dark, 0, 2.75, 0);
    P(new THREE.ConeGeometry(0.62, 1.1, 16), white, 0, 3.77, 0);                           // 头锥
    P(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 4), dark, 0, 4.5, 0);
    P(new THREE.ConeGeometry(0.32, 0.5, 12, 1, true), dark, 0, 0.3, 0);                    // 发动机喷管
    for (let k = 0; k < 4; k++) {                                                          // 四条着陆腿
      const a = Math.PI / 4 + k * Math.PI / 2;
      const leg = P(new THREE.BoxGeometry(0.07, 1.25, 0.07), lam(0x9aa0a6), Math.cos(a) * 0.95, 0.55, Math.sin(a) * 0.95);
      leg.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55);
      P(new THREE.CylinderGeometry(0.16, 0.18, 0.05, 10), lam(0x9aa0a6), Math.cos(a) * 1.28, 0.03, Math.sin(a) * 1.28);
    }
    // 北侧（朝向气闸）的舱门、梯子和舷窗
    P(new THREE.BoxGeometry(0.5, 0.7, 0.05), dark, 0, 1.95, -0.62);
    const hatchLamp = basic(0xffb020);
    P(new THREE.SphereGeometry(0.04, 6, 4), hatchLamp, 0.32, 2.35, -0.63);
    for (const x of [-0.18, 0.18]) P(new THREE.BoxGeometry(0.03, 1.6, 0.03), lam(0x9aa0a6), x, 0.8, -0.85);
    for (let y = 0.25; y < 1.6; y += 0.3) P(new THREE.BoxGeometry(0.39, 0.03, 0.03), lam(0x9aa0a6), 0, y, -0.85);
    P(new THREE.CircleGeometry(0.1, 10), basic(0x9fd8ff), 0, 2.55, -0.63).rotation.y = Math.PI;
    // 加注塔：琥珀灯 = 正在加注，绿灯 = 加满
    const tower = { x: R.x - 1.9, z: R.z - 0.3 };
    ctx.box(0.3, 3.2, 0.3, lam(0x8a6a30), tower.x, 0, tower.z, { block: true });
    const arm = ctx.box(1.3, 0.08, 0.08, lam(0x8a6a30), tower.x + 0.7, 2.6, tower.z);
    void arm;
    const fuelMat = basic(0xffb020);
    ctx.mesh(new THREE.SphereGeometry(0.09, 8, 6), fuelMat, tower.x, 3.3, tower.z);
    const fuelL = new THREE.PointLight(0xffb020, 1.5, 4, 1.5); fuelL.position.set(tower.x, 3.3, tower.z); ctx.scene.add(fuelL);
    // 尾焰与月尘
    const flame = P(new THREE.ConeGeometry(0.35, 1.8, 12), basic(0xffd27a, { transparent: true, opacity: 0.9 }), 0, -0.6, 0);
    flame.rotation.x = Math.PI; flame.visible = false;
    const burnL = new THREE.PointLight(0xffa040, 0, 14, 1.2); burnL.position.set(0, -0.2, 0); rocket.add(burnL);
    const dust = ctx.mesh(new THREE.RingGeometry(0.5, 1.2, 32), basic(0xbab6ae, { transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }), R.x, 0.15, R.z);
    dust.rotation.x = -Math.PI / 2;
    ctx.block(R.x, R.z, 2.5, 2.5);
    ctx.items.rocket = { x: R.x, z: R.z - 1.2, face: 0 };
    ctx.extras.rocket = { group: rocket };
    let liftT = -1;

    ctx.anims.push((dt, tt, alarm, w) => {
      const st = w?.antenna || 'ok';
      const off = st === 'ok' ? 0 : st === 'drift' ? 0.35 : 1.0;
      head.rotation.x += ((-0.5 + off * 0.9) - head.rotation.x) * Math.min(1, dt * 2);
      head.rotation.z += ((st === 'damaged' ? 0.6 : 0) - head.rotation.z) * Math.min(1, dt * 2);
      const blink = Math.sin(tt * 8) > 0;
      const c = st === 'ok' ? 0x20ff60 : blink ? 0xff3010 : 0x300000;
      lampMat.color.setHex(c);
      aL.color.setHex(st === 'ok' ? 0x20ff60 : 0xff3010);
      aL.intensity = st === 'ok' ? 1.2 : blink ? 2 : 0;
      earth.rotation.y += dt * 0.02;
      clouds.rotation.y += dt * 0.03;
      // 加注状态
      const full = (w?.rocket?.fuel ?? 0) >= 1, fuelling = w?.phase === 'crisis' && !full;
      const fc = full ? 0x30ff70 : fuelling ? (Math.sin(tt * 4) > 0 ? 0xffb020 : 0x402800) : 0x553300;
      fuelMat.color.setHex(fc); fuelL.color.setHex(full ? 0x30ff70 : 0xffb020); fuelL.intensity = full ? 1.5 : fuelling ? 1.2 : 0.2;
      hatchLamp.color.setHex(w?.humans?.some((h) => h.aboard) ? 0x30ff70 : 0xffb020);
      // 点火升空：先喷 1.5 秒把月尘吹开，再加速离开画面
      if (w?.rocket?.launching) {
        if (liftT < 0) liftT = 0;
        liftT += dt;
        flame.visible = true;
        flame.scale.set(1 + Math.sin(tt * 40) * 0.08, 1 + Math.sin(tt * 31) * 0.15 + Math.min(1, liftT) * 0.6, 1);
        burnL.intensity = 8 + Math.sin(tt * 25) * 2;
        const up = Math.max(0, liftT - 1.5);
        rocket.position.y = 0.12 + 1.6 * up * up;
        dust.material.opacity = Math.max(0, 0.7 - liftT * 0.12);
        dust.scale.setScalar(1 + liftT * 4);
      }
    });
  },
};

// ---------------------------------------------------------------- 角色模型
function part(geo, mat, x, y, z, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);

function blobShadow(group, r = 0.4) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: TEX.radial, transparent: true, opacity: 0.65, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  group.add(m);
  return m;
}

export function createHuman(npc) {
  initTextures();
  const st = npc.style;
  const g = new THREE.Group();
  const skin = lam(0xc49a7a);
  const top = lam(st.top);
  const pants = lam(st.pants);
  const shoe = lam(0x141414);
  const hips = new THREE.Group(); hips.position.y = 0.88; g.add(hips);
  const torso = part(BOX(0.44, 0.6, 0.25), top, 0, 0.32, 0, hips);
  if (st.vest) part(BOX(0.46, 0.42, 0.27), lam(st.vest), 0, 0.34, 0, hips);
  if (st.coat) {
    part(BOX(0.48, 0.5, 0.29), top, 0, -0.12, 0, hips);
    part(BOX(0.16, 0.3, 0.02), lam(0x2a3a5a), 0, 0.45, 0.13, hips);
  }
  if (npc.role === 'guard') part(BOX(0.46, 0.36, 0.29), lam(0x1a1e24), 0, 0.36, 0, hips);
  const head = new THREE.Group(); head.position.set(0, 0.78, 0); hips.add(head);
  part(BOX(0.22, 0.26, 0.24), skin, 0, 0, 0, head);
  part(BOX(0.24, 0.09, 0.26), lam(st.hair), 0, 0.12, -0.01, head);
  if (st.coat) part(BOX(0.24, 0.24, 0.08), lam(st.hair), 0, -0.02, -0.12, head);
  if (st.helmet) { part(BOX(0.29, 0.14, 0.3), lam(st.helmet), 0, 0.15, 0, head); part(BOX(0.24, 0.05, 0.02), basic(0x223040), 0, 0.03, 0.13, head); }
  if (st.cap) { part(BOX(0.26, 0.08, 0.27), lam(st.cap), 0, 0.15, 0, head); part(BOX(0.24, 0.02, 0.12), lam(st.cap), 0, 0.12, 0.17, head); }
  if (st.hardhat) { part(new THREE.CylinderGeometry(0.15, 0.17, 0.12, 8), lam(st.hardhat), 0, 0.18, 0, head); part(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 8), lam(st.hardhat), 0, 0.12, 0.02, head); }
  const mkLimb = (x, y, w, len, mat, parent) => {
    const pv = new THREE.Group(); pv.position.set(x, y, 0); parent.add(pv);
    part(BOX(w, len, w + 0.02), mat, 0, -len / 2, 0, pv);
    return pv;
  };
  const legL = mkLimb(-0.11, 0, 0.17, 0.84, pants, hips);
  const legR = mkLimb(0.11, 0, 0.17, 0.84, pants, hips);
  part(BOX(0.18, 0.08, 0.28), shoe, 0, -0.84, 0.04, legL);
  part(BOX(0.18, 0.08, 0.28), shoe, 0, -0.84, 0.04, legR);
  const armMat = st.coat ? top : (st.vest ? lam(st.top) : top);
  const armL = mkLimb(-0.29, 0.58, 0.12, 0.6, armMat, hips);
  const armR = mkLimb(0.29, 0.58, 0.12, 0.6, armMat, hips);
  part(BOX(0.1, 0.1, 0.1), skin, 0, -0.64, 0, armL);
  part(BOX(0.1, 0.1, 0.1), skin, 0, -0.64, 0, armR);
  let gun = null, flash = null;
  if (npc.role === 'guard') {
    gun = part(BOX(0.07, 0.55, 0.09), lam(0x111111), 0.0, -0.72, 0.06, armR);
    flash = part(new THREE.SphereGeometry(0.12, 6, 4), basic(0xfff2a0, { transparent: true, opacity: 0.95 }), 0, -1.05, 0.06, armR);
    flash.visible = false;
  }
  // 手持镇静剂
  const syringe = part(BOX(0.05, 0.22, 0.05), basic(0x40ff90), 0, -0.72, 0.05, armL);
  syringe.visible = false;
  // 宇航服（舱外活动时显示）：白色外套、生命维持背包、头盔与金色面罩
  const headWear = [...head.children];
  const suitMat = lam(0xe9ebee);
  const suitParts = [];
  const S = (geo, mat, x, y, z, parent) => { const m = part(geo, mat, x, y, z, parent); m.visible = false; suitParts.push(m); return m; };
  S(BOX(0.54, 0.68, 0.34), suitMat, 0, 0.32, 0, hips);
  S(BOX(0.44, 0.54, 0.2), lam(0xcfd2d6), 0, 0.36, -0.26, hips);
  S(BOX(0.16, 0.1, 0.02), basic(0xff4020), 0.12, 0.5, 0.175, hips);
  S(new THREE.SphereGeometry(0.21, 9, 7), suitMat, 0, 0.03, 0, head);
  S(new THREE.SphereGeometry(0.165, 9, 7), lam(0xd8a62a, { emissive: 0x3a2400 }), 0, 0.03, 0.075, head);
  [legL, legR].forEach((l) => S(BOX(0.24, 0.86, 0.26), suitMat, 0, -0.43, 0, l));
  [armL, armR].forEach((a) => S(BOX(0.17, 0.64, 0.19), suitMat, 0, -0.32, 0, a));
  const shadow = blobShadow(g, 0.42);
  const rig = { group: g, hips, torso, head, legL, legR, armL, armR, gun, flash, syringe, shadow, suitParts, headWear, suited: false, phase: Math.random() * 6, recoil: 0, flashT: 0 };
  rig.update = (dt, e) => animateHuman(rig, dt, e);
  return rig;
}

function animateHuman(r, dt, e) {
  const a = e.anim;
  const run = a === 'walk' || a === 'run';
  r.phase += dt * (a === 'run' ? 13 : run ? 10 : 2);
  const s = Math.sin(r.phase);
  r.group.rotation.set(0, e.face, 0);
  r.group.position.y = 0;
  r.hips.position.y = 0.88;
  r.hips.rotation.set(0, 0, 0);
  r.head.rotation.set(0, 0, 0);
  r.shadow.visible = true;
  let la = 0, ra = 0, ll = 0, rl = 0;
  if (a === 'dead') {
    r.group.rotation.set(0, e.face, Math.PI / 2);
    r.group.position.y = 0.16;
    r.shadow.visible = false;
    r.legL.rotation.x = 0.2; r.legR.rotation.x = -0.1; r.armL.rotation.x = -0.6; r.armR.rotation.x = 0.4;
    if (r.flash) r.flash.visible = false;
    return;
  }
  if (run) {
    ll = s * 0.7; rl = -s * 0.7; la = -s * 0.6; ra = s * 0.6;
    r.hips.position.y = 0.88 + Math.abs(Math.cos(r.phase)) * 0.04;
    if (e.panic) { la = -2.6 + s * 0.3; ra = -2.6 - s * 0.3; }
  } else {
    r.hips.position.y = 0.88 + Math.sin(r.phase) * 0.006;
  }
  if (a === 'work') {
    la = -1.0 + Math.sin(r.phase * 6) * 0.25; ra = -1.1 - Math.sin(r.phase * 6) * 0.25;
    r.hips.rotation.x = 0.28;
  }
  if (a === 'type') {
    const k = Math.sin(r.phase * 9) * 0.06;
    la = -0.95 + k; ra = -1.0 - k;
    r.hips.rotation.x = 0.08;
    r.head.rotation.x = 0.28;
  }
  if (a === 'inspect') {
    ra = -1.55 + Math.sin(r.phase * 1.6) * 0.18; la = -0.25;
    r.head.rotation.x = -0.08;
    r.head.rotation.y = Math.sin(r.phase * 0.5) * 0.15;
  }
  if (a === 'crouch') {
    r.hips.position.y = 0.5; ll = -1.3; rl = -1.1; la = -0.4; ra = -0.5;
    r.hips.rotation.x = 0.35; r.head.rotation.x = -0.3;
    r.legL.position.z = 0; r.legR.position.z = 0;
  }
  if (e.carrying) {
    la = -1.25 + Math.sin(r.phase) * 0.04; ra = -1.25 - Math.sin(r.phase) * 0.04;
    r.hips.rotation.x = -0.06;
  }
  if (e.aiming) {
    ra = -Math.PI / 2 + r.recoil * 0.5; la = -Math.PI / 2 + 0.15 + r.recoil * 0.3;
    r.armL.rotation.z = -0.35; r.armR.rotation.z = 0.08;
  } else if (e.carrying) { r.armL.rotation.z = -0.32; r.armR.rotation.z = 0.32; }
  else { r.armL.rotation.z = 0; r.armR.rotation.z = 0; }
  if (a === 'idle' && !e.aiming) {
    r.head.rotation.y = Math.sin(r.phase * 0.37) * 0.35;
  }
  r.legL.rotation.x = ll; r.legR.rotation.x = rl;
  r.armL.rotation.x = la; r.armR.rotation.x = ra;
  r.recoil = Math.max(0, r.recoil - dt * 8);
  if (r.flash) { r.flashT -= dt; r.flash.visible = r.flashT > 0; }
  r.syringe.visible = !!e.hasSedative;
  if (r.suited !== !!e.suited) {
    r.suited = !!e.suited;
    r.suitParts.forEach((m) => (m.visible = r.suited));
    r.headWear.forEach((m) => (m.visible = !r.suited));
  }
}

export function createMonster() {
  initTextures();
  const g = new THREE.Group();
  const flesh = lam(0x6e2a22, { emissive: 0x1c0604 });
  const dark = lam(0x2e100c, { emissive: 0x080101 });
  const bone = lam(0xc0b090);
  const glow = basic(0xff3010);
  const body = new THREE.Group(); body.position.y = 1.2; g.add(body);
  const torso = part(new THREE.SphereGeometry(0.55, 8, 6), flesh, 0, 0.1, 0, body);
  torso.scale.set(1.05, 1.15, 0.85);
  part(new THREE.SphereGeometry(0.38, 7, 5), dark, 0, -0.45, -0.05, body).scale.set(1, 0.9, 0.9);
  // 背部骨刺与肿瘤
  for (let i = 0; i < 5; i++) {
    const c = part(new THREE.ConeGeometry(0.06, 0.32, 5), bone, rand(-0.12, 0.12), 0.45 - i * 0.18, -0.42 + i * 0.02, body);
    c.rotation.x = -1.1;
  }
  const tumors = [];
  for (let i = 0; i < 4; i++) {
    tumors.push(part(new THREE.SphereGeometry(rand(0.08, 0.15), 6, 4), glow.clone(), rand(-0.4, 0.4), rand(-0.1, 0.5), rand(-0.45, -0.25), body));
  }
  // 头部
  const head = new THREE.Group(); head.position.set(0, 0.62, 0.38); body.add(head);
  part(new THREE.SphereGeometry(0.27, 8, 6), flesh, 0, 0, 0, head).scale.set(1, 0.8, 1.35);
  const jaw = new THREE.Group(); jaw.position.set(0, -0.1, 0.05); head.add(jaw);
  part(BOX(0.34, 0.1, 0.42), dark, 0, -0.04, 0.12, jaw);
  for (let i = 0; i < 5; i++) part(BOX(0.03, 0.07, 0.03), bone, -0.12 + i * 0.06, 0.03, 0.3, jaw);
  const eyeMat = basic(0xffd040);
  part(new THREE.SphereGeometry(0.045, 5, 4), eyeMat, -0.1, 0.06, 0.3, head);
  part(new THREE.SphereGeometry(0.045, 5, 4), eyeMat, 0.1, 0.06, 0.3, head);
  part(new THREE.SphereGeometry(0.03, 5, 4), eyeMat, 0.0, 0.14, 0.27, head);
  // 手臂（长，带爪）
  const mkArm = (sx) => {
    const sh = new THREE.Group(); sh.position.set(sx * 0.58, 0.35, 0.1); body.add(sh);
    part(BOX(0.22, 0.75, 0.24), flesh, 0, -0.36, 0, sh);
    const el = new THREE.Group(); el.position.set(0, -0.72, 0); sh.add(el);
    part(BOX(0.17, 0.8, 0.18), dark, 0, -0.4, 0, el);
    for (let i = 0; i < 3; i++) {
      const c = part(new THREE.ConeGeometry(0.035, 0.32, 4), bone, -0.06 + i * 0.06, -0.92, 0.04, el);
      c.rotation.x = Math.PI;
    }
    return { sh, el };
  };
  const armL = mkArm(-1), armR = mkArm(1);
  const mkLeg = (sx) => {
    const hp = new THREE.Group(); hp.position.set(sx * 0.27, 0.9, 0); g.add(hp);
    part(BOX(0.27, 0.5, 0.3), flesh, 0, -0.25, 0.05, hp);
    const kn = new THREE.Group(); kn.position.set(0, -0.48, 0.1); hp.add(kn);
    part(BOX(0.2, 0.46, 0.22), dark, 0, -0.23, -0.05, kn);
    part(BOX(0.24, 0.07, 0.36), dark, 0, -0.44, 0.04, kn);
    return { hp, kn };
  };
  const legL = mkLeg(-1), legR = mkLeg(1);
  const shadow = blobShadow(g, 0.7);
  const rig = { group: g, body, torso, head, jaw, armL, armR, legL, legR, tumors, eyeMat, shadow, phase: 0, hit: 0, swing: 0, twitch: 0, twitchT: 0 };
  rig.update = (dt, m) => animateMonster(rig, dt, m);
  return rig;
}

function animateMonster(r, dt, m) {
  const a = m.anim;
  const fast = a === 'run';
  r.phase += dt * (a === 'run' ? 9 : a === 'walk' ? 5.5 : 2.2);
  const s = Math.sin(r.phase), c = Math.cos(r.phase);
  r.group.rotation.set(0, m.face, 0);
  r.group.position.y = 0;
  r.shadow.visible = true;
  r.body.position.set(0, 1.2, 0);
  r.body.rotation.set(fast ? 0.75 : 0.5, 0, 0);
  r.jaw.rotation.x = 0.15;
  let al = -0.2, ar = -0.2, el = -0.3, er = -0.3, ll = 0, lr = 0, kl = 0.4, kr = 0.4;
  r.twitchT -= dt;
  if (r.twitchT <= 0) { r.twitchT = rand(0.15, 1.2); r.twitch = rand(-0.5, 0.5); }
  r.head.rotation.set(-0.3, r.twitch * 0.8, r.twitch * 0.4);
  if (a === 'walk' || a === 'run') {
    const amp = fast ? 0.8 : 0.5;
    ll = s * amp; lr = -s * amp;
    al = -0.3 - s * amp * 0.8; ar = -0.3 + s * amp * 0.8;
    r.body.position.y = 1.2 + Math.abs(c) * 0.07;
    r.body.rotation.z = s * 0.08;
  } else if (a === 'bash') {
    const p = Math.sin(r.phase * 3.2);
    al = -1.9 + p * 0.9; ar = -1.9 - p * 0.9; el = -0.6; er = -0.6;
    r.body.rotation.x = 0.4 + p * 0.15;
    r.jaw.rotation.x = 0.5;
  } else if (a === 'attack') {
    al = -1.2; ar = -0.6 - r.swing * 2.2; er = -0.2 - r.swing;
    r.jaw.rotation.x = 0.6;
    r.body.rotation.x = 0.6 + r.swing * 0.3;
  } else if (a === 'stunned') {
    r.body.position.y = 0.75; r.body.rotation.set(1.0, 0, 0.25);
    al = 0.3; ar = 0.2; el = -0.1; er = -0.1;
    ll = -1.2; lr = -1.0; kl = 1.6; kr = 1.4;
    r.head.rotation.set(0.5, 0.3, 0.4);
    r.jaw.rotation.x = 0.4;
  } else if (a === 'contained') {
    r.body.position.y = 1.35 + Math.sin(r.phase * 0.6) * 0.06;
    r.body.rotation.x = 0.15;
    ll = 0.1; lr = -0.1;
    al = -0.1 + Math.sin(r.phase * 0.5) * 0.2; ar = -0.15;
    r.group.position.y = 0.36;
    r.shadow.visible = false;
    if (m.bang > 0) { ar = -1.8 + Math.sin(r.phase * 10) * 0.5; al = -1.6; r.body.rotation.x = 0.4; }
  } else if (a === 'dead') {
    r.group.rotation.set(0, m.face, Math.PI / 2);
    r.group.position.y = 0.4;
    r.shadow.visible = false;
    r.eyeMat.color.setHex(0x221100);
    r.tumors.forEach((t) => t.material.color.setHex(0x200404));
    return;
  } else {
    // 嗅探
    r.body.position.y = 1.2 + Math.sin(r.phase) * 0.03;
    al = -0.3 + Math.sin(r.phase * 0.7) * 0.1; ar = -0.25;
    r.head.rotation.y += Math.sin(r.phase * 1.3) * 0.4;
  }
  if (r.hit > 0) { r.hit -= dt; r.body.rotation.x -= r.hit * 1.2; }
  r.swing = Math.max(0, r.swing - dt * 2.5);
  r.armL.sh.rotation.x = al; r.armR.sh.rotation.x = ar;
  r.armL.el.rotation.x = el; r.armR.el.rotation.x = er;
  r.legL.hp.rotation.x = ll; r.legR.hp.rotation.x = lr;
  r.legL.kn.rotation.x = kl; r.legR.kn.rotation.x = kr;
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 300);
  r.tumors.forEach((t, i) => t.material.color.setRGB(0.6 + 0.4 * pulse, 0.1 + 0.05 * i, 0.05));
}

// ---------------------------------------------------------------- 特效
export function addDecal(room, x, z, size = 1, kind = 'blood') {
  const mat = new THREE.MeshBasicMaterial({ map: TEX.blood, transparent: true, depthWrite: false, opacity: kind === 'blood' ? 0.9 : 0.7, color: kind === 'ichor' ? 0x40ff80 : 0xffffff });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  m.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
  m.position.set(x, 0.02 + Math.random() * 0.005, z);
  room.scene.add(m);
  room.decals.push(m);
  if (room.decals.length > 40) { const old = room.decals.shift(); room.scene.remove(old); }
}

// ---------------------------------------------------------------- 总装
function computeSpots(ctx) {
  const spots = [];
  const { W, D } = ctx;
  const anchors = Object.values(ctx.anchors);
  for (let x = -W / 2 + 0.9; x <= W / 2 - 0.9; x += 0.85) {
    for (let z = -D / 2 + 0.9; z <= D / 2 - 0.9; z += 0.85) {
      if (ctx.obstacles.some((o) => Math.abs(x - o.x) < o.hw + 0.45 && Math.abs(z - o.z) < o.hd + 0.45)) continue;
      if (anchors.some((a) => Math.hypot(a.x - x, a.z - z) < 1.1)) continue;
      spots.push({ x: +x.toFixed(2), z: +z.toFixed(2) });
    }
  }
  return spots;
}

export function buildFacility() {
  initTextures();
  const rooms = {};
  const layout = {};
  for (const id of ROOM_ORDER) {
    const def = ROOMS[id];
    const ctx = new RoomCtx(def);
    if (def.exterior) ctx.scene.background = new THREE.Color(0x000000);
    for (const door of DOORS) {
      if (door.at[id]) {
        const [side, off] = door.at[id];
        buildDoor(ctx, door, side, off, door.a === id ? door.b : door.a);
      }
    }
    BUILDERS[id](ctx);
    const cam = new THREE.PerspectiveCamera(72, 4 / 3, 0.05, def.exterior ? 200 : 40);
    cam.position.set(...def.camPos);
    cam.lookAt(new THREE.Vector3(...def.camLook));
    // 枪口闪光灯（每个房间一个，避免光源数量变化导致重编译）
    const flash = new THREE.PointLight(0xffd890, 0, 9, 1.6);
    ctx.scene.add(flash);
    rooms[id] = {
      id, def, scene: ctx.scene, camera: cam, camBase: cam.position.clone(), camQuat: cam.quaternion.clone(),
      doorVis: ctx.doorVis, anims: ctx.anims, extras: ctx.extras, flash, flashT: 0, decals: [], shake: 0,
    };
    layout[id] = {
      w: def.w, d: def.d,
      anchors: ctx.anchors,
      spots: computeSpots(ctx),
      obstacles: ctx.obstacles,
      hides: ctx.hides,
      items: ctx.items,
      stations: ctx.stations,
      faultSpot: ctx.faultSpot,
      gate: ctx.extras.gatePos || null,
      tank: id === 'lab' ? { x: -1.4, z: 0.2 } : null,
    };
  }
  return { rooms, layout };
}

export function breakTank(room) {
  const t = room.extras.tank;
  if (!t) return;
  t.glass.visible = false;
  t.liquid.visible = false;
  t.crack.visible = false;
  t.shards.visible = true;
  t.puddle.visible = true;
  t.light.intensity = 1.5;
}
export function crackTank(room, amount) {
  const t = room.extras.tank;
  if (t) t.crack.material.opacity = amount;
}
