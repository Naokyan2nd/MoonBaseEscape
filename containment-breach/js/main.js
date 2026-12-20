// 地面控制终端：渲染、界面、上行通讯流程
import * as THREE from 'three';
import { ROOMS, ROOM_ORDER, TUNING, NPCS } from './config.js';
import { buildFacility, createHuman, createMonster, updateDoorVis, addDecal, breakTank, crackTank } from './scene.js';
import { createCRT } from './crt.js';
import { World } from './world.js';
import { objectivesView } from './missions.js';
import { Interpreter, MODELS } from './llm.js';
import { namedCrew } from './parser.js';
import { Sfx } from './audio.js';
import { initTitleMoon } from './title-moon.js';
import { t, LANG, LANGS, setLang, applyI18n, FONT_SANS } from './i18n.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const rand = (a, b) => a + Math.random() * (b - a);
const pad2 = (n) => String(n).padStart(2, '0');

const store = {
  get(k, d) { try { const v = localStorage.getItem('s07.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('s07.' + k, JSON.stringify(v)); } catch { /* 隐私模式等 */ } },
};
const settings = {
  backend: store.get('backend', navigator.gpu ? 'webllm' : 'rules'),
  model: store.get('model', MODELS[0].key),
  endpoint: store.get('endpoint', 'http://localhost:11434/v1'),
  apiModel: store.get('apiModel', 'qwen2.5:7b'),
  voice: store.get('voice', true),
  sound: store.get('sound', true),
  debug: store.get('debug', false),
  routine: true,
};
if (!MODELS.find((m) => m.key === settings.model)) settings.model = MODELS[0].key;
applyI18n();

// ---------------------------------------------------------------- 渲染器
const screen = $('#screen');
const renderer = new THREE.WebGLRenderer({ canvas: screen, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
const crt = createCRT();
const SRC = { w: 384, h: 288 };
const TH = { w: 192, h: 144 };
const rtOpts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
const rtMain = new THREE.WebGLRenderTarget(SRC.w, SRC.h, rtOpts);
const rtThumb = new THREE.WebGLRenderTarget(TH.w, TH.h, rtOpts);

const OW = 640, OH = 480;
const osdCanvas = document.createElement('canvas');
osdCanvas.width = OW; osdCanvas.height = OH;
const osd = osdCanvas.getContext('2d');
const osdTex = new THREE.CanvasTexture(osdCanvas);
osdTex.minFilter = THREE.LinearFilter;
osdTex.generateMipmaps = false;

const sfx = new Sfx();
sfx.enabled = settings.sound;
const interp = new Interpreter();

let rooms = null, world = null, rigs = {}, monsterRig = null;
let mTrail = []; // 地图上 S-07 走过的轨迹（地图坐标）
let current = 'lab';
let state = 'title';
let paused = false;
let settingsOpen = false;
let parsing = 0;
let mainStatic = 0;
let gen = 0;
const fx = {};
ROOM_ORDER.forEach((r) => (fx[r] = { glitch: 0 }));
const thumbs = {};
let thumbIdx = 0;
const rosterEls = {};
const uplinks = [];
let parseChain = Promise.resolve();

// ---------------------------------------------------------------- 工具
function clock(tt) {
  const s = Math.floor(23 * 3600 + 41 * 60 + tt);
  return `${pad2(Math.floor(s / 3600) % 24)}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
}
function mmss(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
}
const camLabel = (id) => `CAM-0${ROOMS[id].cam}`;
// 按游戏时间等待（暂停时不走；换了新局的旧世界不再推进，等待也就作废）
function waitGame(w, until) {
  return new Promise((resolve) => w.after(Math.max(0, until - w.t), resolve));
}

// ---------------------------------------------------------------- 通讯记录
const logEl = $('#log');
function log(kind, who, text, room, level = '') {
  const div = el('div', `ln k-${kind}${level ? ' lv-' + level : ''}`);
  div.append(el('span', 'ts', clock(world?.t || 0)));
  if (room) div.append(el('span', 'cm', camLabel(room)));
  if (who) {
    const w = el('span', 'who', typeof who === 'string' ? who : t('log.who', { name: who.short }));
    if (who.color) w.style.color = who.color;
    div.append(w);
  }
  div.append(el('span', 'msg', text));
  const stick = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 40;
  logEl.append(div);
  while (logEl.children.length > 260) logEl.firstChild.remove();
  if (stick) logEl.scrollTop = logEl.scrollHeight;
  return div;
}

// ---------------------------------------------------------------- 语音
const VOICE_LANG = { zh: [/zh[-_]CN/i, /^zh/i, 'zh-CN'], en: [/en[-_]US/i, /^en/i, 'en-US'], ja: [/ja[-_]JP/i, /^ja/i, 'ja-JP'] }[LANG];
// 系统语音的性别只能按名字判断（macOS / Windows / Chrome 常见的语音名）
const MALE_VOICE = /\bmale\b|eddy|reed|rocko|grandpa|ralph|albert|bruce|junior|fred|\balex\b|daniel|\btom\b|aaron|arthur|gordon|rishi|david|\bmark\b|\bguy\b|christopher|\beric\b|roger|steffan|ryan|kangkang|yun(xi|yang|jian|ze|feng|hao)|yu-?shu|otoya|hattori|ichiro|keita|naoki|daichi|云希|云扬|云健|康康/i;
const FEMALE_VOICE = /female|samantha|victoria|karen|moira|tessa|fiona|allison|\bava\b|susan|zira|\baria\b|jenny|michelle|\bflo\b|grandma|sandy|shelley|kathy|ting-?ting|lili|mei-?jia|sinji|huihui|yaoyao|xiao|kyoko|o-?ren|ayumi|haruka|sayaka|nanami|nancy|婷婷|美嘉|善怡|莉莉|瑶瑶|晓晓|晓伊|慧慧/i;
// 各人偏好的声音（名字片段，按顺序挑）：老王成熟低沉、小陈年轻、赵工普通中年，李博士用女声
const VOICE_PREF = {
  wang: ['rocko', 'daniel', 'otoya', 'alex', 'eddy'],
  chen: ['reed', 'eddy', 'hattori', 'fred'],
  zhao: ['eddy', 'alex', 'rocko', 'otoya', 'reed'],
  li: ['flo', '婷婷', 'tingting', 'samantha', 'kyoko', 'shelley', 'sandy'],
};
// 每个人一个固定的声音：男性角色分到男声（有几个就错开用），李博士分到女声；没有对应性别的声音就靠音高区分
let voiceMap = {};
let speakQueue = 0;
function pickVoice() {
  const all = speechSynthesis.getVoices();
  let vs = all.filter((v) => VOICE_LANG[0].test(v.lang));
  if (!vs.length) vs = all.filter((v) => VOICE_LANG[1].test(v.lang));
  // 增强 / 高级 / 神经网络语音优先
  const rank = (v) => (/enhanced|premium|natural|neural|online/i.test(v.name) ? 0 : 1) + (v.localService ? 0 : 0.5);
  vs.sort((a, b) => rank(a) - rank(b));
  const male = vs.filter((v) => MALE_VOICE.test(v.name) && !FEMALE_VOICE.test(v.name));
  const female = vs.filter((v) => FEMALE_VOICE.test(v.name) && !MALE_VOICE.test(v.name));
  const fallback = vs[0] || null;
  voiceMap = {};
  const used = new Set();
  for (const n of NPCS) {
    const pool = n.gender === 'm' ? male : female;
    // 先按人物偏好挑（老王低沉、小陈年轻……），再挑没被用过的，最后才允许重复
    const prefs = VOICE_PREF[n.id] || [];
    let v = null;
    for (const p of prefs) { v = pool.find((x) => !used.has(x) && x.name.toLowerCase().includes(p)); if (v) break; }
    v ||= pool.find((x) => !used.has(x) && !/grandpa|grandma/i.test(x.name)) || pool.find((x) => !used.has(x)) || pool[0] || fallback;
    if (v) used.add(v);
    // 找不到男声时，用默认声音压低音高来区分
    const pitch = pool.length ? n.voicePitch : (n.gender === 'm' ? n.voicePitch * 0.62 : n.voicePitch * 1.15);
    voiceMap[n.id] = { voice: v, pitch: Math.max(0.1, Math.min(2, pitch)) };
  }
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(h, text) {
  if (!settings.voice || !settings.sound || !('speechSynthesis' in window)) return;
  if (speakQueue > 2) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = VOICE_LANG[2];
  const vm = voiceMap[h.id];
  if (vm?.voice) u.voice = vm.voice;
  u.pitch = vm ? vm.pitch : h.voicePitch;
  u.rate = LANG === 'en' ? 1.1 : 1.2;
  u.volume = h.room === current ? 1 : 0.55;
  speakQueue++;
  u.onend = u.onerror = () => { speakQueue = Math.max(0, speakQueue - 1); };
  speechSynthesis.speak(u);
}

// ---------------------------------------------------------------- 新游戏
function disposeScenes() {
  if (!rooms) return;
  for (const R of Object.values(rooms)) {
    R.scene.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) [].concat(o.material).forEach((m) => m.dispose());
    });
  }
}

function newGame() {
  disposeScenes();
  const built = buildFacility();
  rooms = built.rooms;
  world = new World(built.layout, { routine: settings.routine });
  gen++;
  rigs = {};
  for (const h of world.humans) {
    rigs[h.id] = createHuman(h);
    rooms[h.room].scene.add(rigs[h.id].group);
  }
  monsterRig = createMonster();
  rooms.lab.scene.add(monsterRig.group);
  wireWorld(world, gen);
  // 开局就熄灯 / 断电的舱段，不要淡入
  for (const id of ROOM_ORDER) rooms[id].extras.light.level = lightTarget(id);
  uplinks.length = 0;
  clearDialog();
  logEl.innerHTML = '';
  paused = false;
  $('#paused').classList.add('hidden');
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  speakQueue = 0;
  buildRoster();
  switchCam('lab', true);
  updateParseStat();
  renderObjectives();
  setTip(null);
  setUplinkUI();
  notify(t('log.connected'), 'info');
}

function wireWorld(w, g) {
  const on = (name, fn) => w.on(name, (...a) => { if (g === gen) fn(...a); });
  const near = (room) => room === current;
  on('say', (h, text) => {
    log('npc', h, text, h.room);
    dlAdd({ room: h.room, who: h.short, color: h.color, text });
    sfx.play('squelch');
    speak(h, text);
  });
  // 系统消息不进通讯记录：提示放到值班面板，警报 / 通知走顶部通告条
  on('sys', (text, level) => {
    if (level === 'hint' || level === 'info') setTip(text);
    else notify(text, level);
    if (level === 'alert') sfx.play('alert');
    if (level === 'mission' || level === 'good') sfx.play('chime');
  });
  on('objectives', renderObjectives);
  on('phase', () => { renderObjectives(); mainStatic = 0.6; });
  on('alarm', () => sfx.setAlarm(0.035));
  on('antenna', (lv) => {
    ROOM_ORDER.forEach((r) => (fx[r].glitch = Math.max(fx[r].glitch, lv === 'ok' ? 0.3 : 1)));
    mainStatic = Math.max(mainStatic, lv === 'ok' ? 0.4 : 1);
    if (lv !== 'ok') { rooms.eva.shake = 0.8; sfx.play('crash', { near: near('eva') }); }
    renderObjectives();
    setUplinkUI();
  });
  on('cycle', (door) => sfx.play('cycle', { near: near(door.a) || near(door.b) }));
  on('crateDown', () => { rooms.exit.shake = Math.max(rooms.exit.shake, 0.15); sfx.play('bash', { near: near('exit'), vol: 0.35 }); });
  on('fault', (room) => {
    const rs = room === 'airlock' ? ['airlock', 'eva'] : [room];
    rs.forEach((r) => (fx[r].glitch = Math.max(fx[r].glitch, 0.8)));
    if (rs.includes(current)) mainStatic = Math.max(mainStatic, 0.8);
    sfx.play('click', { near: rs.includes(current) });
  });
  on('suit', (h) => sfx.play('click', { near: near(h.room) }));
  on('crack', (amt) => {
    crackTank(rooms.lab, amt);
    fx.lab.glitch = 0.6;
    sfx.play('crack', { near: near('lab') });
  });
  on('tankBang', () => {
    fx.lab.glitch = Math.max(fx.lab.glitch, 0.25);
    rooms.lab.shake = 0.15;
    sfx.play('tankBang', { near: near('lab') });
  });
  on('breakout', () => {
    breakTank(rooms.lab);
    fx.lab.glitch = 1.2;
    rooms.lab.shake = 0.6;
    sfx.play('glass', { near: near('lab') });
    setTimeout(() => sfx.play('roar', { near: near('lab') }), 600);
    renderObjectives();
  });
  on('shot', (h) => {
    const R = rooms[h.room];
    R.flash.position.set(h.pos.x + Math.sin(h.face) * 0.7, 1.45, h.pos.z + Math.cos(h.face) * 0.7);
    R.flash.intensity = 30;
    R.flashT = 0.06;
    const rig = rigs[h.id];
    rig.flashT = 0.05;
    rig.recoil = 1;
    fx[h.room].glitch = Math.max(fx[h.room].glitch, 0.12);
    sfx.play('gun', { near: near(h.room), vol: 0.8 });
  });
  on('monsterHit', (m) => {
    monsterRig.hit = 0.2;
    if (Math.random() < 0.3) addDecal(rooms[m.room], m.pos.x + rand(-0.4, 0.4), m.pos.z + rand(-0.4, 0.4), rand(0.3, 0.6), 'ichor');
  });
  on('humanHit', (h) => {
    addDecal(rooms[h.room], h.pos.x + rand(-0.3, 0.3), h.pos.z + rand(-0.3, 0.3), rand(0.5, 0.9));
    fx[h.room].glitch = 0.5;
    sfx.play('hurt', { near: near(h.room) });
  });
  on('death', (h) => {
    addDecal(rooms[h.room], h.pos.x, h.pos.z, 1.5);
    fx[h.room].glitch = 0.9;
    sfx.play('death');
  });
  on('swipe', (room) => { monsterRig.swing = 1; sfx.play('swipe', { near: near(room) }); });
  on('roar', (room, kind) => { fx[room].glitch = Math.max(fx[room].glitch, 0.4); sfx.play(kind === 'pain' ? 'pain' : 'roar', { near: near(room) }); });
  on('bash', (door, room) => {
    rooms[door.a].doorVis[door.b].shake = 0.3;
    rooms[door.b].doorVis[door.a].shake = 0.3;
    rooms[room].shake = 0.2;
    fx[door.a].glitch = Math.max(fx[door.a].glitch, 0.3);
    fx[door.b].glitch = Math.max(fx[door.b].glitch, 0.3);
    sfx.play('bash', { near: near(door.a) || near(door.b) });
  });
  on('doorBroken', (door) => {
    rooms[door.a].shake = rooms[door.b].shake = 0.5;
    fx[door.a].glitch = fx[door.b].glitch = 1;
    sfx.play('crash', { near: near(door.a) || near(door.b) });
  });
  on('lockSfx', (room) => sfx.play('lock', { near: near(room) }));
  on('lureSfx', (room) => sfx.play('clang', { near: near(room) }));
  on('stunned', () => sfx.play('dart', { near: near(w.monster.room) }));
  on('monsterDeath', () => { sfx.play('pain', { near: near(w.monster.room) }); fx[w.monster.room].glitch = 1; });
  on('sealed', () => { sfx.play('seal', { near: near('lab') || near('corridor') }); rooms.lab.shake = rooms.corridor.shake = 0.8; fx.lab.glitch = fx.corridor.glitch = 1; });
  on('vent', () => {
    sfx.play('vent', { near: near('airlock') || near('hall') || near('eva') });
    rooms.airlock.shake = 1.4; rooms.hall.shake = 0.6; rooms.eva.shake = 0.6;
    fx.airlock.glitch = 1.5;
    rooms.airlock.extras.vent = 1;
    setTimeout(() => { if (g === gen) monsterRig.group.visible = false; }, 1400);
  });
  on('gateBash', () => {
    rooms.exit.extras.gate.shake = 0.3;
    rooms.exit.shake = 0.25;
    fx.exit.glitch = Math.max(fx.exit.glitch, 0.35);
    sfx.play('gate', { near: near('exit') });
  });
  on('gateBroken', () => { rooms.exit.extras.gate.broken = true; sfx.play('crash', { near: near('exit') }); fx.exit.glitch = 1.5; });
  on('broadcast', (room) => { fx[room].glitch = 0.3; });
  on('enter', (e, room) => {
    if (e === w.monster) { fx[room].glitch = Math.max(fx[room].glitch, 0.5); if (room === current) mainStatic = Math.max(mainStatic, 0.35); }
    if (room === current || e.prev === current) updateIntercomPeople();
  });
  // 上升器点火：切到月面镜头看它升空
  on('launch', () => {
    switchCam('eva');
    sfx.setAlarm(0);
    sfx.play('vent');
    mainStatic = 0.25;
  });
  on('end', (kind) => showEnding(kind));
}

// ---------------------------------------------------------------- 对话框
const dlBox = $('#dl-lines');
function clearDialog() {
  dlBox.innerHTML = '';
  dlQueue.length = 0;
  $('#dl-idle').classList.remove('hidden');
}
// 对话框像游戏字幕：当前一句居中放大、带说话人标签；上一句缩小变暗留在上面
// 宇航员的话排队逐句出现（几个人同时回话也看得清），自己发出的指令立刻显示
const dlQueue = [];
let dlNextAt = 0;
function dlAdd(opts) {
  if (opts.me) return dlShow(opts);
  dlQueue.push(opts);
  while (dlQueue.length > 4) dlQueue.shift();
  dlPump();
  return null;
}
function dlPump() {
  if (!dlQueue.length) return;
  const now = performance.now();
  if (now < dlNextAt) { setTimeout(dlPump, dlNextAt - now + 5); return; }
  const o = dlQueue.shift();
  dlShow(o);
  dlNextAt = now + Math.min(3200, 900 + [...o.text].length * (LANG === 'en' ? 18 : 45));
  if (dlQueue.length) setTimeout(dlPump, dlNextAt - now + 5);
}
function dlShow({ room, who, color, text, me = false }) {
  $('#dl-idle').classList.add('hidden');
  [...dlBox.children].forEach((c) => c.classList.add('old'));
  const row = el('div', 'dl' + (me ? ' me' : ''));
  const meta = el('span', 'dl-meta');
  const w = el('b', 'dl-who', who);
  if (color) w.style.color = color;
  meta.append(w, el('span', 'dl-cam', `${camLabel(room)} ${ROOMS[room].name}`));
  const tx = el('span', 'dl-text', '');
  row.append(meta, tx);
  dlBox.append(row);
  while (dlBox.children.length > 2) dlBox.firstChild.remove();
  // 打字速度按时间算，标签页被节流时也能追上
  const chars = [...text];
  const cps = LANG === 'en' ? 90 : 32;
  const t0 = performance.now();
  const scr = dlBox.parentElement;
  scr.classList.remove('tight', 'long');
  const fit = () => {
    if (dlBox.scrollHeight > scr.clientHeight - 6) scr.classList.add('tight');
    if (dlBox.scrollHeight > scr.clientHeight - 6) scr.classList.add('long');
  };
  const timer = setInterval(() => {
    const i = Math.min(chars.length, Math.ceil(((performance.now() - t0) / 1000) * cps));
    tx.textContent = chars.slice(0, i).join('');
    fit();
    if (i >= chars.length) clearInterval(timer);
  }, 30);
  return row;
}

// ---------------------------------------------------------------- 通告条 / 提示
const tickerQ = [];
let tickerUntil = 0;
function notify(text, level = 'info') {
  tickerQ.push({ text, level });
  pumpTicker();
}
function pumpTicker() {
  if (!tickerQ.length || performance.now() < tickerUntil) return;
  const m = tickerQ.shift();
  const tk = $('#ticker');
  tk.className = `ticker lv-${m.level} fresh`;
  setTimeout(() => tk.classList.remove('fresh'), 900);
  $('#ticker-text').textContent = m.text;
  $('#ticker-text').title = m.text;
  tickerUntil = performance.now() + 2200;
  setTimeout(pumpTicker, 2250);
}
function setTip(text) {
  const tip = $('#obj-tip');
  if (!text) { tip.classList.add('hidden'); return; }
  tip.textContent = text.replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '');
  tip.classList.remove('hidden');
}

// ---------------------------------------------------------------- 任务面板
function renderObjectives() {
  if (!world) return;
  const v = objectivesView(world);
  $('#obj-title').textContent = v.title;
  const ul = $('#obj-list');
  ul.innerHTML = '';
  // 已完成的事项收成一行，清单保持短小
  const done = v.lines.filter((l) => l.done);
  const lines = v.lines.filter((l) => !l.done);
  if (done.length > 1 || (done.length && lines.length)) lines.unshift({ text: t('obj.doneN', { n: done.length }), done: true });
  else lines.unshift(...done);
  for (const l of lines) {
    const li = el('li', [l.done ? 'done' : '', l.main ? 'main' : '', l.warn ? 'warn' : ''].join(' ').trim());
    li.append(el('i', null, l.done ? '[x]' : l.warn ? '[!]' : l.main ? '[>]' : '[ ]'), el('span', null, l.text));
    ul.append(li);
  }
  const ex = $('#obj-ex');
  ex.classList.toggle('hidden', !v.example);
  if (v.example) { ex.innerHTML = ''; ex.append(el('label', null, t('obj.example')), el('span', null, LANG === 'en' ? `"${v.example}"` : `「${v.example}」`)); }
}

// ---------------------------------------------------------------- 摄像头
function buildCams() {
  const box = $('#cams');
  box.innerHTML = '';
  for (const id of ROOM_ORDER) {
    const d = el('div', 'cam');
    const c = el('canvas');
    const lbl = el('div', 'lbl');
    lbl.innerHTML = `${camLabel(id)}<em>${ROOMS[id].name}</em>`;
    const ppl = el('div', 'ppl');
    d.append(c, lbl, ppl);
    d.addEventListener('click', () => { switchCam(id); $('#cmd').focus(); });
    box.append(d);
    thumbs[id] = { el: d, canvas: c, ctx: c.getContext('2d'), ppl };
  }
}

function switchCam(id, silent = false) {
  if (!silent && id === current) return;
  current = id;
  mainStatic = 1;
  if (world) world.flags.cam[id] = true;
  if (!silent) { sfx.play('static'); sfx.play('click'); }
  for (const [k, th] of Object.entries(thumbs)) th.el.classList.toggle('active', k === id);
  $('#ic-cam').textContent = camLabel(id);
  $('#ic-room').textContent = ROOMS[id].name;
  updateIntercomPeople();
}
function cycleCam(dir) {
  const i = ROOM_ORDER.indexOf(current);
  switchCam(ROOM_ORDER[(i + dir + ROOM_ORDER.length) % ROOM_ORDER.length]);
}
function updateIntercomPeople() {
  if (!world) return;
  const p = world.aliveIn(current);
  const e = $('#ic-people');
  e.textContent = p.length ? t('ic.present', { names: p.map((h) => h.short).join(t('list.sep')) }) : t('ic.nobody');
  e.style.color = p.length ? '' : 'var(--warn)';
}

// ---------------------------------------------------------------- 尺寸
const mapC = $('#map');
const mapG = mapC.getContext('2d');
const MAP = { w: 41, h: 26 };
let dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const box = $('#monitor-box');
  const mon = $('#monitor');
  const padd = parseFloat(getComputedStyle(mon).paddingLeft) * 2;
  const narrow = matchMedia('(max-width: 860px)').matches;
  const cons = $('#console');
  if (!narrow) {
    const cs = getComputedStyle(cons);
    const sideL = parseFloat(cs.getPropertyValue('--side-l')) || 300;
    const sideR = parseFloat(cs.getPropertyValue('--side-r')) || 380;
    const room = cons.clientWidth - parseFloat(cs.paddingLeft) * 2 - parseFloat(cs.columnGap) * 2 - sideL - sideR;
    const want = Math.floor((box.clientHeight - padd) * 4 / 3) + padd;
    cons.style.setProperty('--center-w', Math.max(300, Math.min(room, Math.max(want, 560))) + 'px');
  } else cons.style.removeProperty('--center-w');
  let w = box.clientWidth - padd;
  if (!narrow) w = Math.min(w, (box.clientHeight - padd) * 4 / 3);
  w = Math.max(240, Math.floor(w));
  const h = Math.floor(w * 0.75);
  screen.style.width = w + 'px';
  screen.style.height = h + 'px';
  if (!narrow) $('#left').style.setProperty('--stack-w', Math.min(box.clientWidth, Math.max(w + padd, 600)) + 'px');
  else $('#left').style.removeProperty('--stack-w');
  renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
  for (const th of Object.values(thumbs)) {
    th.canvas.width = Math.max(2, Math.round(th.el.clientWidth * dpr));
    th.canvas.height = Math.max(2, Math.round(th.el.clientHeight * dpr));
  }
  // 平面图填满右栏剩下的空间
  const wrap = mapC.parentElement;
  mapC.width = Math.max(2, Math.round(wrap.clientWidth * dpr));
  mapC.height = Math.max(2, Math.round(wrap.clientHeight * dpr));
}
window.addEventListener('resize', resize);
// 面板高度变化（值班清单变长、对话框等）也要重新排版画布
if ('ResizeObserver' in window) {
  let pending = false;
  const ro = new ResizeObserver(() => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; resize(); }); } });
  ro.observe(document.querySelector('#monitor-box'));
  ro.observe(document.querySelector('.map-wrap'));
}

// ---------------------------------------------------------------- 画面内 OSD
function txt(s, x, y, size, color = '#e6f2e8', align = 'left', sans = false) {
  osd.font = sans ? `${size}px ${FONT_SANS}` : `${size}px "VT323",${FONT_SANS}`;
  osd.textAlign = align;
  osd.fillStyle = 'rgba(0,0,0,0.75)';
  osd.fillText(s, x + 2, y + 2);
  osd.fillStyle = color;
  osd.fillText(s, x, y);
}
const _v = new THREE.Vector3();
function proj(cam, x, y, z) {
  _v.set(x, y, z).project(cam);
  return { x: (_v.x * 0.5 + 0.5) * OW, y: (1 - (_v.y * 0.5 + 0.5)) * OH, ok: _v.z < 1 && _v.z > -1 };
}
function tagBox(cam, pos, height, color, label, lying = false, labels = null) {
  const a = proj(cam, pos.x, 0, pos.z);
  const b = proj(cam, pos.x, height, pos.z);
  if (!a.ok || !b.ok) return;
  const top = Math.min(a.y, b.y), bot = Math.max(a.y, b.y);
  let hh = Math.max(16, bot - top);
  const w = hh * (lying ? 2.2 : 0.6);
  if (lying) { hh = Math.max(14, hh); }
  const cx = (a.x + b.x) / 2;
  const x0 = cx - w / 2, y0 = top, x1 = cx + w / 2, y1 = top + hh;
  const L = Math.max(5, Math.min(w, hh) * 0.28);
  osd.strokeStyle = color;
  osd.lineWidth = 2;
  osd.beginPath();
  osd.moveTo(x0, y0 + L); osd.lineTo(x0, y0); osd.lineTo(x0 + L, y0);
  osd.moveTo(x1 - L, y0); osd.lineTo(x1, y0); osd.lineTo(x1, y0 + L);
  osd.moveTo(x0, y1 - L); osd.lineTo(x0, y1); osd.lineTo(x0 + L, y1);
  osd.moveTo(x1 - L, y1); osd.lineTo(x1, y1); osd.lineTo(x1, y1 - L);
  osd.stroke();
  const fs = Math.round(Math.max(13, Math.min(19, hh * 0.16)));
  if (labels) labels.push({ text: label, x: x0, y: y0 - 5, fs, color });
  else txt(label, x0, y0 - 5, fs, color, 'left', true);
}
// 同一画面里几个人站得近时，名字标签依次往上错开，不叠在一起
function drawLabels(labels) {
  const placed = [];
  labels.sort((a, b) => b.y - a.y);
  for (const l of labels) {
    osd.font = `${l.fs}px ${FONT_SANS}`;
    const w = osd.measureText(l.text).width;
    let y = l.y;
    const hit = () => placed.some((p) => l.x < p.x + p.w + 4 && l.x + w + 4 > p.x && y > p.y - p.h - 2 && y - l.fs - 2 < p.y);
    for (let k = 0; k < 6 && hit(); k++) y -= l.fs + 3;
    placed.push({ x: l.x, y, w, h: l.fs });
    txt(l.text, l.x, y, l.fs, l.color, 'left', true);
  }
}

function drawOSD(tReal) {
  osd.clearRect(0, 0, OW, OH);
  const R = rooms[current];
  const def = ROOMS[current];
  txt(camLabel(current), 30, 52, 42);
  txt(def.en, 32, 76, 22, '#c2d2c6');
  if (Math.floor(tReal * 1.5) % 2 === 0) {
    osd.fillStyle = '#ff3020';
    osd.beginPath(); osd.arc(OW - 116, 39, 8, 0, Math.PI * 2); osd.fill();
  }
  txt('REC', OW - 30, 50, 36, '#e6f2e8', 'right');
  txt(`2026-10-26  ${clock(world.t)}`, OW - 30, OH - 28, 28, '#e6f2e8', 'right');
  txt(def.name, 32, OH - 30, 24, '#e6f2e8', 'left', true);
  txt(`DELAY ${world.commDelay.toFixed(1)}s`, OW - 30, 76, 20, world.antenna === 'ok' ? '#9fc8b0' : '#ffb020', 'right');

  if (world.feedOffline(current)) {
    const blink = Math.floor(tReal * 1.2) % 2 === 0;
    txt('NO SIGNAL', OW / 2, OH / 2 - 6, 54, blink ? '#e6f2e8' : '#9aa8a0', 'center');
    txt(t('fault.osd.camera'), OW / 2, OH / 2 + 30, 20, '#ffb020', 'center', true);
    osdTex.needsUpdate = true;
    return;
  }
  const fault = world.faults[current];
  if (fault) txt(t('fault.osd.' + fault), OW / 2, current === 'exit' ? 122 : 100, 20, Math.floor(tReal * 1.5) % 2 ? '#ffb020' : '#ff8a40', 'center', true);
  const cam = R.camera;
  cam.updateMatrixWorld();
  const labels = [];
  for (const h of world.humans) {
    if (h.room !== current) continue;
    if (h.dead) tagBox(cam, h.pos, 0.5, '#ff6a5a', t('osd.noVitals', { name: h.short }), true, labels);
    else tagBox(cam, h.pos, h.anim === 'crouch' ? 1.3 : 1.9, h.hidden ? '#7fb8a0' : '#9fffc8', `${h.short}${h.hidden ? t('osd.hidden') : ''}${h.suited ? t('osd.suited') : ''}`, false, labels);
  }
  drawLabels(labels);
  const m = world.monster;
  if (m.room === current && m.state !== 'vented') {
    if (m.state === 'contained') tagBox(cam, m.pos, 2.7, '#ffd040', t('osd.mContained'));
    else if (m.dead) tagBox(cam, m.pos, 0.8, '#9a9a9a', t('osd.mDead'), true);
    else if (m.stunT > 0) tagBox(cam, m.pos, 1.4, '#ffb020', t('osd.mStunned', { s: Math.ceil(m.stunT) }));
    else if (Math.floor(tReal * 3) % 3 !== 0) tagBox(cam, m.pos, 2.3, '#ff3b2f', t('osd.mActive'));
  }
  // 舱门状态
  for (const [other, v] of Object.entries(R.doorVis)) {
    const d = v.door;
    if (!(d.locked || d.barricade > 0 || d.sealed || d.broken)) continue;
    const a = world.anchor(current, other);
    const p = proj(cam, a.x, 2.9, a.z);
    if (!p.ok || p.x < 10 || p.x > OW - 10 || p.y < 90 || p.y > OH - 60) continue;
    let s, c = '#ff6a5a';
    if (d.sealed) { s = t('osd.bulkhead'); c = '#ffb020'; }
    else if (d.broken) { s = t('osd.doorBroken'); c = '#a0a0a0'; }
    else {
      s = t('osd.lock', { p: Math.max(0, Math.round((d.hp / TUNING.doorHp) * 100)) });
      if (d.barricade > 0) s += ' ' + t('osd.plate', { p: Math.round((d.barricade / TUNING.barricadeHp) * 100) });
    }
    txt(s, p.x, p.y, 17, c, 'center', true);
  }
  if (current === 'exit') {
    const g = world.gate;
    const r = g.hp / g.max;
    const bw = 220, bx = OW / 2 - bw / 2, by = 92;
    txt(t('osd.gate', { p: Math.round(r * 100) }), OW / 2, by - 6, 18, r > 0.5 ? '#e6f2e8' : '#ff6a5a', 'center', true);
    osd.fillStyle = 'rgba(0,0,0,0.6)'; osd.fillRect(bx, by, bw, 9);
    osd.fillStyle = r > 0.5 ? '#9fffc8' : '#ff4a3a'; osd.fillRect(bx + 1, by + 1, (bw - 2) * r, 7);
  }
  if (current === 'eva') {
    const ok = world.antenna === 'ok';
    txt(t(ok ? 'osd.antOk' : world.antenna === 'drift' ? 'osd.antDrift' : 'osd.antBad'), OW / 2, 100, 18, ok ? '#9fffc8' : (Math.floor(tReal * 2) % 2 ? '#ffb020' : '#ff6a5a'), 'center', true);
  }
  if (world.monsterIn(current) && Math.floor(tReal * 2) % 2 === 0) txt('MOTION DETECTED', OW / 2, 52, 30, '#ff5a48', 'center');

  osdTex.needsUpdate = true;
}

// ---------------------------------------------------------------- 平面图
function mapXform() {
  const p = 8 * dpr;
  const s = Math.min((mapC.width - p * 2) / MAP.w, (mapC.height - p * 2) / MAP.h);
  return { s, ox: (mapC.width - MAP.w * s) / 2, oy: (mapC.height - MAP.h * s) / 2 };
}
function drawMap(tReal) {
  const g = mapG;
  const { s, ox, oy } = mapXform();
  g.clearRect(0, 0, mapC.width, mapC.height);
  // 文字大小跟着图的缩放走（每米多少像素），大屏上图大字也大
  const mapFont = Math.max(10, Math.min(16, (s / dpr) * 1.05)) * dpr;
  for (const id of ROOM_ORDER) {
    const d = ROOMS[id];
    const x = ox + d.map[0] * s, y = oy + d.map[1] * s, w = d.w * s, h = d.d * s;
    const ext = d.exterior;
    g.fillStyle = id === current ? '#113322' : ext ? '#05080d' : '#09140f';
    g.fillRect(x, y, w, h);
    g.strokeStyle = id === current ? '#7dffb0' : ext ? '#2b3c55' : '#2b4a3b';
    g.lineWidth = dpr;
    if (ext) g.setLineDash([3 * dpr, 3 * dpr]);
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    g.setLineDash([]);
    g.fillStyle = id === current ? '#9fe8bf' : ext ? '#6f88aa' : '#55806a';
    g.font = `${mapFont}px ${FONT_SANS}`;
    g.textAlign = 'left';
    g.fillText(`${d.cam} ${d.name}`, x + 4 * dpr, y + mapFont * 1.25);
    const f = world.feedOffline(id) ? 'camera' : world.faults[id];
    if (f) {
      g.fillStyle = Math.floor(tReal * 2) % 2 ? '#ffb020' : '#c07010';
      g.fillText('⚠ ' + t('fault.short.' + f), x + 4 * dpr, y + h - mapFont * 0.45);
    }
  }
  // 舱外天线
  const E8 = ROOMS.eva;
  const ant = world.layout.eva.items.antennaBase;
  g.fillStyle = world.antenna === 'ok' ? '#7dffb0' : (Math.floor(tReal * 3) % 2 ? '#ffb020' : '#553300');
  g.beginPath(); g.arc(ox + (E8.map[0] + E8.w / 2 + ant.x) * s, oy + (E8.map[1] + E8.d / 2 + ant.z) * s, 3 * dpr, 0, Math.PI * 2); g.fill();
  for (const d of world.doors) {
    const [side, off] = d.at[d.a];
    const A = ROOMS[d.a], B = ROOMS[d.b];
    let x0, y0, x1, y1;
    if (side === 'S' || side === 'N') {
      const cx = A.map[0] + A.w / 2 + off;
      const ya = side === 'S' ? A.map[1] + A.d : A.map[1];
      const yb = side === 'S' ? B.map[1] : B.map[1] + B.d;
      x0 = cx - 0.7; x1 = cx + 0.7; y0 = Math.min(ya, yb); y1 = Math.max(ya, yb);
    } else {
      const cy = A.map[1] + A.d / 2 + off;
      const xa = side === 'E' ? A.map[0] + A.w : A.map[0];
      const xb = side === 'E' ? B.map[0] : B.map[0] + B.w;
      y0 = cy - 0.7; y1 = cy + 0.7; x0 = Math.min(xa, xb); x1 = Math.max(xa, xb);
    }
    let c = '#3fd27f';
    if (d.outer) c = '#5f86c0';
    else if (d.sealed) c = '#ff9a20';
    else if (d.broken) c = '#555';
    else if (d.barricade > 0) c = '#ff7a30';
    else if (d.locked) c = '#ff3b2f';
    g.fillStyle = c;
    g.fillRect(ox + x0 * s, oy + y0 * s, (x1 - x0) * s, Math.max(1.5 * dpr, (y1 - y0) * s));
    if (d.broken) {
      g.strokeStyle = '#999'; g.beginPath();
      g.moveTo(ox + x0 * s, oy + y0 * s); g.lineTo(ox + x1 * s, oy + y1 * s);
      g.moveTo(ox + x1 * s, oy + y0 * s); g.lineTo(ox + x0 * s, oy + y1 * s); g.stroke();
    }
  }
  // 返回舱舱门
  const E = ROOMS.exit;
  const r = world.gate.hp / world.gate.max;
  g.fillStyle = r > 0.5 ? '#c9a400' : (Math.floor(tReal * 4) % 2 ? '#ff3b2f' : '#601010');
  g.fillRect(ox + (E.map[0] + E.w / 2 - 2) * s, oy + (E.map[1] + E.d - 0.45) * s, 4 * s * Math.max(0.05, r), 0.45 * s);
  g.fillStyle = '#9a8a40';
  g.font = `${mapFont * 0.9}px ${FONT_SANS}`;
  g.textAlign = 'center';
  g.fillText(t('map.gate', { p: Math.round(r * 100) }), ox + (E.map[0] + E.w / 2) * s, oy + (E.map[1] + E.d - 0.9) * s);
  // S-07：红点 + 走过的轨迹 + 它正要穿过的那扇门
  const m = world.monster;
  if (mTrail.w !== world) { mTrail = []; mTrail.w = world; }
  if (world.monsterActive()) {
    const A = ROOMS[m.room];
    const mx = A.map[0] + A.w / 2 + m.pos.x, my = A.map[1] + A.d / 2 + m.pos.z;
    const last = mTrail[mTrail.length - 1];
    if (!last || Math.hypot(last.x - mx, last.y - my) > 0.35) { mTrail.push({ x: mx, y: my }); if (mTrail.length > 60) mTrail.shift(); }
    g.lineWidth = 1.5 * dpr;
    for (let i = 1; i < mTrail.length; i++) {
      g.strokeStyle = `rgba(255,59,47,${0.08 + 0.5 * (i / mTrail.length)})`;
      g.beginPath(); g.moveTo(ox + mTrail[i - 1].x * s, oy + mTrail[i - 1].y * s); g.lineTo(ox + mTrail[i].x * s, oy + mTrail[i].y * s); g.stroke();
    }
    if (['travel', 'bash'].includes(m.state) && m.next) {
      const a = world.anchor(m.room, m.next);
      g.strokeStyle = 'rgba(255,90,70,0.8)';
      g.setLineDash([3 * dpr, 3 * dpr]);
      g.beginPath(); g.moveTo(ox + mx * s, oy + my * s); g.lineTo(ox + (A.map[0] + A.w / 2 + a.x) * s, oy + (A.map[1] + A.d / 2 + a.z) * s); g.stroke();
      g.setLineDash([]);
    }
    const pr = mapFont * (0.55 + 0.15 * Math.sin(tReal * 6));
    g.beginPath(); g.arc(ox + mx * s, oy + my * s, pr * 1.8, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,40,30,0.18)'; g.fill();
    g.beginPath(); g.arc(ox + mx * s, oy + my * s, pr, 0, Math.PI * 2);
    g.fillStyle = m.stunT > 0 ? '#a05a50' : '#ff3b2f'; g.fill();
  }
  // 人员信标
  for (const h of world.humans) {
    const A = ROOMS[h.room];
    const px = ox + (A.map[0] + A.w / 2 + h.pos.x) * s;
    const py = oy + (A.map[1] + A.d / 2 + h.pos.z) * s;
    const rr = mapFont * 0.68;
    g.beginPath(); g.arc(px, py, rr, 0, Math.PI * 2);
    g.fillStyle = h.dead ? '#3a1a18' : h.suited ? '#d8dde6' : '#06100b';
    g.fill();
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = h.dead ? '#a04030' : h.color;
    if (h.hidden) g.setLineDash([2 * dpr, 2 * dpr]);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = h.dead ? '#a04030' : h.suited ? '#1a2030' : h.color;
    g.font = `bold ${rr * 1.3}px ${FONT_SANS}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(h.dead ? '×' : h.tag, px, py + 0.5);
    g.textBaseline = 'alphabetic';
  }
}
mapC.addEventListener('click', (e) => {
  if (!world) return;
  const rect = mapC.getBoundingClientRect();
  const { s, ox, oy } = mapXform();
  const mx = ((e.clientX - rect.left) * dpr - ox) / s;
  const my = ((e.clientY - rect.top) * dpr - oy) / s;
  for (const id of ROOM_ORDER) {
    const d = ROOMS[id];
    if (mx >= d.map[0] && mx <= d.map[0] + d.w && my >= d.map[1] && my <= d.map[1] + d.d) { switchCam(id); $('#cmd').focus(); return; }
  }
});

// ---------------------------------------------------------------- 人员面板
function buildRoster() {
  const box = $('#roster');
  box.innerHTML = '';
  for (const h of world.humans) {
    const d = el('div', 'npc');
    d.title = `${h.name} · ${h.roleName}\n${t(`npc.${h.id}.skill`)}`;
    d.innerHTML = `<div class="tag" style="color:${h.color}">${h.tag}</div>
      <div class="r1"><span class="nm">${h.short}<small>${h.roleName}</small></span><span class="loc"></span></div>
      <div class="r2"><span class="hp"><i></i></span><span class="am"></span><span class="it"></span><span class="fear"></span><span class="task"></span></div>`;
    d.addEventListener('click', () => { if (!h.dead) { switchCam(h.room); $('#cmd').focus(); } });
    box.append(d);
    rosterEls[h.id] = {
      root: d, loc: d.querySelector('.loc'), hp: d.querySelector('.hp i'), am: d.querySelector('.am'),
      it: d.querySelector('.it'), fear: d.querySelector('.fear'), task: d.querySelector('.task'),
    };
  }
}
function updateRoster() {
  for (const h of world.humans) {
    const e = rosterEls[h.id];
    e.root.classList.toggle('dead', h.dead);
    e.root.classList.toggle('here', !h.dead && h.room === current);
    e.loc.textContent = h.dead ? 'KIA' : `${camLabel(h.room)} ${ROOMS[h.room].name}`;
    e.hp.style.width = `${Math.max(0, h.hp)}%`;
    e.hp.style.background = h.hp > 50 ? 'var(--good)' : h.hp > 25 ? 'var(--warn)' : 'var(--alert)';
    e.am.textContent = h.role === 'guard' ? t('roster.ammo', { n: h.ammo }) : '';
    e.it.textContent = [h.items.has('sedative') ? t('item.sedative') : '', h.suited ? t('roster.suit') : ''].filter(Boolean).join(' · ');
    e.it.style.color = '#40ff90';
    e.fear.textContent = h.dead ? '' : h.panicT > 0 ? t('roster.panic') : h.fear > 60 ? t('roster.terrified') : h.fear > 30 ? t('roster.tense') : '';
    e.task.textContent = h.dead ? t('roster.noVitals') : h.task;
  }
}

// ---------------------------------------------------------------- 指令（上行）
const cmd = $('#cmd');
let composing = false;
cmd.addEventListener('compositionstart', () => (composing = true));
cmd.addEventListener('compositionend', () => setTimeout(() => (composing = false), 30));
cmd.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); });
$('#intercom').addEventListener('submit', (e) => {
  e.preventDefault();
  if (composing) return;
  const text = cmd.value.trim();
  if (!text || state !== 'playing') return;
  if (uplinks.length >= 4) { sfx.play('feedback'); return; }
  cmd.value = '';
  sendCommand(text);
});

function setUplinkUI() {
  const b = $('#ic-busy');
  b.classList.toggle('hidden', !uplinks.length);
  b.textContent = t('ic.inflight', { n: uplinks.length });
  if (world) $('#ic-delay').textContent = t('ic.delay', { s: world.commDelay.toFixed(1) });
  refreshPill();
}

// 对话框里每条上行指令的传输进度
function updateUplinkRows() {
  for (const u of uplinks) {
    const left = Math.max(0, u.arrive - world.t);
    const span = u.arrive - u.t0;
    const r = span > 0 ? 1 - left / span : 1;
    u.tx.innerHTML = '';
    const bar = el('i'); const fill = el('b'); fill.style.width = `${Math.round(r * 100)}%`; bar.append(fill);
    u.tx.append(bar, left > 0 ? `⇡ ${left.toFixed(1)}s` : t('dlg.decoding'));
  }
}

function updateParseStat() {
  if (!world) return;
  const s = world.stats;
  $('#parse-stat').textContent = s.commands ? t('log.stat', { llm: s.llm, rules: s.rules }) : '';
}

async function sendCommand(text) {
  const w = world, myGen = gen;
  const roomId = current;
  const line = log('player', t('log.you'), text, roomId);
  sfx.play('beep');
  const up = { room: roomId, t0: w.t, arrive: w.t + w.commDelay };
  up.row = dlAdd({ room: roomId, who: t('dlg.you'), text, me: true });
  up.tx = el('span', 'dl-tx');
  up.row.append(up.tx);
  uplinks.push(up);
  setUplinkUI();
  updateUplinkRows();
  const done = () => {
    const i = uplinks.indexOf(up); if (i >= 0) uplinks.splice(i, 1);
    up.row.classList.add('sent');
    up.tx.textContent = t('dlg.delivered');
    setUplinkUI();
  };
  // 收件人：点了名就只发给被点名的人（不管在哪个舱段，走个人耳机）；没点名就发给画面里的人
  const named = namedCrew(text).map((id) => w.human(id)).filter((h) => h && !h.dead);
  const present = named.length ? named : w.aliveIn(roomId);
  if (!present.length) {
    await waitGame(w, up.arrive);
    done();
    if (myGen !== gen || w.over) return;
    w.broadcast(roomId);
    notify(t('log.broadcast', { room: ROOMS[roomId].name }), 'info');
    sfx.play('feedback');
    return;
  }
  // 按收件人所在舱段分组解析：“锁门”“去隔壁”这类话要按他们自己所在的舱段来理解
  const groups = new Map();
  for (const h of present) { if (!groups.has(h.room)) groups.set(h.room, []); groups.get(h.room).push(h.id); }
  const jobs = [...groups].map(([room, ids]) => {
    const ctx = w.contextFor(room);
    if (room !== roomId) ctx.people = ctx.people.filter((p) => ids.includes(p.id));
    const job = parseChain.then(async () => {
      parsing++; refreshPill();
      try { return { room, ids, res: await interp.interpret(ctx, text) }; } finally { parsing--; refreshPill(); }
    });
    parseChain = job.catch(() => {});
    return job;
  });
  let outs;
  try {
    [outs] = await Promise.all([Promise.all(jobs), waitGame(w, up.arrive)]);
  } finally { done(); }
  if (myGen !== gen || w.over) return;
  const res = outs[0].res;
  if (res.source === 'llm') w.stats.llm++; else w.stats.rules++;
  line.append(el('span', 'src', res.source === 'llm' ? `↳ AI ${(res.ms / 1000).toFixed(1)}s` : t(res.error ? 'log.srcRulesFail' : 'log.srcRules')));
  sfx.play('squelch');
  for (const o of outs) {
    if (settings.debug) {
      log('debug', null, JSON.stringify({ orders: o.res.orders, replies: o.res.replies }), o.room);
      if (o.res.error) log('debug', null, `AI error: ${o.res.error}`, o.room);
    }
    w.applyCommand(o.room, { ...o.res, said: text }, o.ids);
  }
  updateParseStat();
}

// ---------------------------------------------------------------- 顶栏
function refreshPill() {
  const p = $('#ai-pill');
  const busy = parsing > 0;
  p.className = 'ai-pill ' + (busy ? 'busy' : interp.state);
  let tx;
  if (busy) tx = interp.ready ? t('pill.parsing', { name: interp.text }) : t('pill.rulesParsing');
  else if (interp.state === 'loading' || interp.state === 'warming') tx = t('pill.loading', { p: Math.round(interp.progress * 100) });
  else if (interp.state === 'error') tx = t('pill.error');
  else tx = interp.backend === 'rules' ? t('pill.rules') : interp.text;
  p.querySelector('.txt').textContent = tx;
}
interp.onChange(() => { refreshPill(); refreshLoadBox(); });

function updateHeader() {
  const tm = $('#timer');
  const tl = $('#timer-label');
  if (world.phase === 'routine') {
    tl.textContent = t('hdr.shift');
    const S = world.shift;
    tm.textContent = S ? `${S.doneCount}/${S.total}` : '—';
    tm.classList.remove('bad');
  } else {
    const left = world.rescueLeft;
    tl.textContent = t('hdr.rescue');
    tm.textContent = mmss(left);
    tm.classList.toggle('bad', left < 30 && !world.over);
  }
  const g = $('#gate-val');
  const r = world.gate.hp / world.gate.max;
  g.textContent = `${Math.round(r * 100)}%`;
  g.classList.toggle('bad', r < 0.6);
  const dl = $('#delay-val');
  dl.textContent = `${world.commDelay.toFixed(1)}s`;
  dl.classList.toggle('bad', world.antenna !== 'ok');
  const a = $('#alert');
  const m = world.monster;
  const calm = (s) => { a.textContent = s; a.classList.add('calm'); };
  const hot = (s) => { a.textContent = s; a.classList.remove('calm'); };
  if (m.dead) calm(t('alert.clear'));
  else if (world.result === 'contain') calm(t('alert.contained'));
  else if (m.state === 'vented') calm(t('alert.vented'));
  else if (world.phase === 'routine') calm(t('alert.routine'));
  else if (m.state === 'contained') hot(t('alert.pressure'));
  else if (m.stunT > 0) hot(t('alert.stunned', { s: Math.ceil(m.stunT) }));
  else hot(t('alert.breach'));
}

function updateThumbLabels() {
  for (const id of ROOM_ORDER) {
    const n = world.aliveIn(id).length;
    thumbs[id].ppl.textContent = n ? t('cam.beacons', { n }) : '';
    thumbs[id].el.classList.toggle('offline', world.feedOffline(id));
  }
}

// ---------------------------------------------------------------- 主循环
function noiseFor(id) {
  const comm = world.antenna === 'ok' ? 0 : world.antenna === 'drift' ? 0.04 : 0.09;
  return 0.075 + comm + (world.monsterIn(id) ? 0.07 : 0) + fx[id].glitch * 0.12;
}
function glitchFor(id) {
  const comm = world.antenna === 'damaged' && Math.random() < 0.02 ? 0.5 : 0;
  return Math.min(1.5, fx[id].glitch + comm + (world.monsterIn(id) ? 0.06 : 0));
}

function lightTarget(id) {
  const f = world.faults[id];
  return f === 'dark' ? 0.04 : f === 'power' ? 0.02 : 1;
}
function updateVisuals(vdt, dt, tReal) {
  const m = world.monster;
  for (const id of ROOM_ORDER) {
    const R = rooms[id];
    const lt = R.extras.light;
    lt.level += (lightTarget(id) - lt.level) * Math.min(1, dt * 2.5);
    if (R.extras.faultVis) R.extras.faultVis.visible = !!world.faults[id];
    if (R.extras.fixedVis) R.extras.fixedVis.visible = !world.faults[id];
    for (const fn of R.anims) fn(vdt, world.t, world.alarm, world);
    // 闪光
    if (R.flashT > 0) { R.flashT -= dt; if (R.flashT <= 0) R.flash.intensity = 0; }
    // 画面震动
    if (R.shake > 0) {
      R.shake = Math.max(0, R.shake - dt);
      const k = R.shake * 0.06;
      R.camera.position.set(R.camBase.x + rand(-k, k), R.camBase.y + rand(-k, k), R.camBase.z + rand(-k, k));
    } else R.camera.position.copy(R.camBase);
    // 干扰
    const f = fx[id];
    f.glitch = Math.max(0, f.glitch - dt * 1.8);
    if (world.monsterIn(id) && Math.random() < dt * 0.7) f.glitch = Math.max(f.glitch, rand(0.25, 0.7));
    // 门
    for (const [other, v] of Object.entries(R.doorVis)) {
      const aHere = world.anchor(id, other), aThere = world.anchor(other, id);
      let nearby = false;
      for (const h of world.humans) {
        if (h.dead) continue;
        if ((h.room === id && Math.hypot(h.pos.x - aHere.x, h.pos.z - aHere.z) < 1.5) || (h.room === other && Math.hypot(h.pos.x - aThere.x, h.pos.z - aThere.z) < 1.5)) { nearby = true; break; }
      }
      if (!nearby && world.monsterActive() && ((m.room === id && Math.hypot(m.pos.x - aHere.x, m.pos.z - aHere.z) < 1.7) || (m.room === other && Math.hypot(m.pos.x - aThere.x, m.pos.z - aThere.z) < 1.7))) nearby = true;
      updateDoorVis(v, vdt || 0.0001, tReal, nearby);
    }
  }
  // 人物
  for (const h of world.humans) {
    const rig = rigs[h.id];
    const R = rooms[h.room];
    if (rig.group.parent !== R.scene) R.scene.add(rig.group);
    rig.group.position.set(h.pos.x, 0, h.pos.z);
    rig.group.visible = !h.aboard;
    rig.update(vdt, { anim: h.anim, face: h.face, aiming: h.aiming, panic: h.panicT > 0 || h.fleeing, hasSedative: h.items.has('sedative'), suited: h.suited, carrying: !!h.carrying });
  }
  // 对接舱的货箱：堆在镜头前 / 被人抱着 / 码在东南角 / 半路放在地上
  const ex = rooms.exit.extras;
  if (ex.crates) {
    const St = ex.crateStack, Dr = ex.crateDrop;
    world.crates.forEach((c, i) => {
      const { group: g, h: ch } = ex.crates[i];
      if (c.at === 'stack') { g.position.set(St.x, i * ch, St.z); g.rotation.set(0, St.ry + (i % 2 ? 0.07 : -0.05), 0); g.scale.setScalar(1); }
      else if (c.at === 'held' && world.human(c.by)) {
        const hh = world.human(c.by);
        const bob = hh.anim === 'walk' || hh.anim === 'run' ? Math.abs(Math.sin(tReal * 7)) * 0.04 : 0;
        g.position.set(hh.pos.x + Math.sin(hh.face) * 0.5, 0.52 + bob, hh.pos.z + Math.cos(hh.face) * 0.5);
        g.rotation.set(0, hh.face, 0);
        g.scale.setScalar(0.72);
      } else if (c.at === 'placed') { g.position.set(Dr.x, c.slot * ch, Dr.z); g.rotation.set(0, Dr.ry + c.slot * 0.09, 0); g.scale.setScalar(1); }
      else if (c.pos) { g.position.set(c.pos.x, 0, c.pos.z); g.rotation.set(0, i * 0.7, 0); g.scale.setScalar(1); }
    });
  }
  const R = rooms[m.room];
  if (monsterRig.group.parent !== R.scene) R.scene.add(monsterRig.group);
  monsterRig.group.position.set(m.pos.x, 0, m.pos.z);
  monsterRig.update(vdt, m);
  // 道具
  const kit = rooms.storage.extras.kit;
  kit.group.visible = world.items.sedative.count > 0;
  kit.light.intensity = world.items.sedative.count > 0 ? 2.5 : 0;
  rooms.security.extras.ammo.visible = world.items.ammo.count > 0;
  // 返回舱舱门
  const gate = rooms.exit.extras.gate;
  const gr = world.gate.hp / world.gate.max;
  const c = 0.35 + 0.65 * gr;
  gate.shutter.material.color.setRGB(c, c * (0.85 + 0.15 * gr), c * (0.75 + 0.25 * gr));
  if (gate.shake > 0) gate.shake -= dt;
  gate.shutter.position.z = -0.15 + 0.06 + (gate.shake > 0 ? Math.sin(tReal * 90) * 0.05 : 0) - (1 - gr) * 0.12;
  if (gate.broken) { gate.shutter.position.y = 2.2; gate.shutter.rotation.x = -0.35; }
  // 培养舱灯光
  const tank = rooms.lab.extras.tank;
  if (m.state === 'contained') tank.light.intensity = 6 * (0.75 + 0.25 * Math.sin(tReal * 13) * (world.phase === 'crisis' ? 1 : 0.1));
}

function renderFrame(tReal) {
  const W = screen.width, H = screen.height;
  // 小画面（每帧轮流更新两路）
  for (let k = 0; k < 2; k++) {
    const id = ROOM_ORDER[thumbIdx++ % ROOM_ORDER.length];
    const T = thumbs[id];
    const tw = Math.min(T.canvas.width, W), th = Math.min(T.canvas.height, H);
    if (tw < 4 || th < 4) continue;
    renderer.setRenderTarget(rtThumb);
    renderer.render(rooms[id].scene, rooms[id].camera);
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, tw, th);
    renderer.setScissor(0, 0, tw, th);
    crt.render(renderer, {
      scene: rtThumb.texture, time: tReal, w: tw, h: th, srcW: TH.w, srcH: TH.h,
      noise: noiseFor(id) * 1.3, static: world.feedOffline(id) ? 0.95 : 0, glitch: glitchFor(id), distort: 0.6, seed: ROOMS[id].cam * 0.137, sat: 0.35,
    });
    T.ctx.drawImage(screen, 0, H - th, tw, th, 0, 0, T.canvas.width, T.canvas.height);
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  const R = rooms[current];
  renderer.setRenderTarget(rtMain);
  renderer.render(R.scene, R.camera);
  renderer.setRenderTarget(null);
  drawOSD(tReal);
  crt.render(renderer, {
    scene: rtMain.texture, osd: osdTex, time: tReal, w: W, h: H, srcW: SRC.w, srcH: SRC.h,
    noise: noiseFor(current), static: world.feedOffline(current) ? 0.85 : mainStatic, glitch: glitchFor(current), distort: 1, seed: 0, sat: 0.42,
  });
}

let last = performance.now();
let uiT = 0, mapT = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!world) return;
  const tReal = now / 1000;
  const running = state === 'playing' && !paused && !settingsOpen;
  if (running) world.update(dt);
  mainStatic = Math.max(0, mainStatic - dt * 3.2);
  if (world.alarm && world.ct > 22) sfx.setAlarm(world.over ? 0 : 0.006);
  updateVisuals(running ? dt : 0, dt, tReal);
  renderFrame(tReal);
  uiT -= dt; mapT -= dt;
  if (uiT <= 0) { uiT = 0.15; updateHeader(); updateRoster(); updateThumbLabels(); updateIntercomPeople(); updateUplinkRows(); }
  if (mapT <= 0) { mapT = 0.08; drawMap(tReal); }
}

// ---------------------------------------------------------------- 结局
const ENDINGS = {
  rescue: { win: true, code: 'OUTCOME: CONTAINED BY RESCUE TEAM' },
  kill: { win: true, code: 'OUTCOME: SPECIMEN TERMINATED' },
  contain: { win: true, code: 'OUTCOME: SPECIMEN RE-CONTAINED' },
  vent: { win: true, code: 'OUTCOME: SPECIMEN EJECTED' },
  escape: { win: false, code: 'OUTCOME: CAPSULE BREACH — EARTH COMPROMISED' },
  launch: { win: true, code: 'OUTCOME: STATION ABANDONED — CREW EVACUATED' },
};
function showEnding(kind) {
  if (state === 'ended') return;
  state = 'ended';
  const E = ENDINGS[kind];
  sfx.setAlarm(0);
  setTimeout(() => sfx.play(E.win ? 'win' : 'lose'), 300);
  const box = $('#ending');
  box.classList.toggle('win', E.win);
  box.classList.toggle('lose', !E.win);
  $('#end-code').textContent = `>> ${E.code}`;
  $('#rp-no').textContent = `${t('rp.no')} 1026-2341`;
  $('#rp-date').textContent = `2026-10-26 ${clock(world.t)} UTC`;
  const s = world.stats;
  const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
  // 人员一行一个，阵亡的划掉、红字
  const crew = el('div');
  for (const h of world.humans) {
    const line = el('div', 'crew-line' + (h.dead ? ' kia' : ''));
    line.append(el('b', null, `${h.short}`), el('span', null, h.roleName), el('em', null, h.dead ? t('end.kia') : t('end.alive')));
    crew.append(line);
  }
  const rows = [
    [t('rp.incident'), t('rp.incidentVal')],
    [t('rp.outcome'), t(`end.${kind}.title`), 'outcome'],
    [t('rp.duration'), mmss(Math.max(0, world.ct))],
    [t('rp.crew'), crew],
    [t('rp.fire'), t('rp.fireVal', { n: s.shots, p: acc })],
    [t('rp.orders'), t('rp.ordersVal', { n: s.commands, llm: s.llm, rules: s.rules })],
  ];
  const tb = $('#rp-fields');
  tb.innerHTML = '';
  for (const [k, v, cls] of rows) {
    const tr = el('tr', cls || null);
    const td = el('td');
    if (typeof v === 'string') td.textContent = v; else td.append(v);
    tr.append(el('th', null, k), td);
    tb.append(tr);
  }
  $('#end-text').textContent = t(`end.${kind}.text`);
  $('#rp-stamp').textContent = t(`rp.stamp.${kind}`);
  // 打印动画：纸推出来、逐行出现、最后盖章
  const rp = $('#report');
  rp.classList.remove('print');
  setTimeout(() => {
    box.classList.remove('hidden');
    void rp.offsetWidth;
    rp.classList.add('print');
    sfx.play('print');
    setTimeout(() => sfx.play('bash', { vol: 0.45 }), 1950);
  }, 1600);
}
$('#btn-retry').addEventListener('click', () => {
  $('#ending').classList.add('hidden');
  settings.routine = false;
  newGame();
  state = 'playing';
  cmd.focus();
});
$('#btn-menu').addEventListener('click', () => {
  $('#ending').classList.add('hidden');
  newGame();
  state = 'title';
  settingsOpen = false;
  $('#btn-start').classList.remove('hidden');
  $('#btn-skip').classList.remove('hidden');
  $('#btn-resume').classList.add('hidden');
  $('#title').classList.remove('hidden');
  showPage(null);
});

// ---------------------------------------------------------------- 标题 / 设置
function refreshLoadBox() {
  const bar = $('#load-bar'), tx = $('#load-text');
  const ready = interp.state === 'ready' && interp.backend !== 'rules';
  bar.style.width = `${Math.round((ready ? 1 : interp.progress) * 100)}%`;
  tx.className = 'load-text' + (interp.state === 'error' ? ' err' : ready ? ' ok' : '');
  if (ready) tx.textContent = t('load.ready', { name: interp.text });
  else if (interp.state === 'ready') tx.textContent = settings.backend === 'rules' ? t('load.rulesReady') : t('load.none');
  else tx.textContent = interp.text;
  const btn = $('#btn-load');
  btn.disabled = interp.state === 'loading' || interp.state === 'warming';
  btn.classList.toggle('hidden', settings.backend === 'rules');
  btn.textContent = settings.backend === 'openai' ? t('btn.connect') : t('btn.load');
}
function refreshTitle() {
  document.querySelectorAll('.sub').forEach((s) => s.classList.toggle('hidden', s.dataset.for !== settings.backend));
  refreshLoadBox();
}

async function startBackend() {
  const b = settings.backend;
  if (b === 'rules') { interp.useRules(); return; }
  if (b === 'webllm') {
    if (interp.loading) return;
    if (interp.backend === 'webllm' && interp.model?.key === settings.model && interp.state === 'ready') return;
    await interp.loadWebLLM(settings.model).catch(() => {});
  } else {
    await interp.useOpenAI(settings.endpoint, settings.apiModel).catch(() => {});
  }
}

function initTitle() {
  // 语言：在菜单上循环切换（切换后刷新页面）
  $('#lang-name').textContent = LANGS[LANG];
  $('#btn-lang').addEventListener('click', () => {
    const ks = Object.keys(LANGS);
    setLang(ks[(ks.indexOf(LANG) + 1) % ks.length]);
  });
  // 菜单子页面：任务简报 / 设置
  document.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));
  document.querySelectorAll('.page .back').forEach((b) => b.addEventListener('click', () => showPage(null)));
  const sel = $('#model-select');
  MODELS.forEach((m) => sel.add(new Option(m.label, m.key)));
  sel.value = settings.model;
  sel.addEventListener('change', () => { settings.model = sel.value; store.set('model', sel.value); refreshLoadBox(); });
  // WebGPU 只在安全上下文里可用：用 http://[::]:8807 或局域网 IP 打开时也会“看不到”显卡
  if (!navigator.gpu) $('#gpu-note').textContent = t(window.isSecureContext ? 'title.noGpu' : 'title.insecure', { url: `http://localhost:${location.port || 80}/` });
  document.querySelectorAll('input[name=backend]').forEach((r) => {
    r.checked = r.value === settings.backend;
    r.addEventListener('change', () => {
      if (!r.checked) return;
      settings.backend = r.value;
      store.set('backend', r.value);
      if (r.value === 'rules') interp.useRules();
      refreshTitle();
    });
  });
  const ep = $('#endpoint'), am = $('#api-model');
  ep.value = settings.endpoint; am.value = settings.apiModel;
  ep.addEventListener('change', () => { settings.endpoint = ep.value.trim(); store.set('endpoint', settings.endpoint); });
  am.addEventListener('change', () => { settings.apiModel = am.value.trim(); store.set('apiModel', settings.apiModel); });
  const chk = (id, key, after) => {
    const c = $(id);
    c.checked = settings[key];
    c.addEventListener('change', () => { settings[key] = c.checked; store.set(key, c.checked); after?.(); });
  };
  chk('#opt-voice', 'voice', syncTools);
  chk('#opt-debug', 'debug');
  $('#btn-load').addEventListener('click', () => { sfx.init(); startBackend(); });
  $('#btn-start').addEventListener('click', () => startGame(true));
  $('#btn-skip').addEventListener('click', () => startGame(false));
  $('#btn-resume').addEventListener('click', closeSettings);
  if (settings.backend === 'rules') interp.useRules();
  refreshTitle();
}

async function startGame(routine = true) {
  sfx.init();
  sfx.setEnabled(settings.sound);
  settings.routine = routine;
  $('#title').classList.add('hidden');
  try { await Promise.all(['20px VT323', `16px ${FONT_SANS}`].map((f) => document.fonts.load(f))); } catch { /* 字体加载失败也能玩 */ }
  newGame();
  state = 'playing';
  if (settings.backend !== 'rules' && !interp.ready && !interp.loading) startBackend();
  cmd.focus();
}

function showPage(id) {
  $('#menu-main').classList.toggle('hidden', !!id);
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('hidden', p.id !== 'page-' + id));
  if (id === 'settings') refreshTitle();
  const first = id ? $(`#page-${id} .back`) : [...document.querySelectorAll('#menu-main .mi')].find((b) => !b.classList.contains('hidden'));
  first?.focus({ preventScroll: true });
}
function openSettings() {
  if (state !== 'playing') return;
  settingsOpen = true;
  $('#btn-start').classList.add('hidden');
  $('#btn-skip').classList.add('hidden');
  $('#btn-resume').classList.remove('hidden');
  $('#title').classList.remove('hidden');
  showPage('settings');
}
// 标题菜单可以用方向键 + 回车操作
window.addEventListener('keydown', (e) => {
  if ($('#title').classList.contains('hidden') || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  if (document.activeElement?.matches('input, select')) return;
  const items = [...document.querySelectorAll('#title .mi')].filter((b) => b.offsetParent);
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
});
function closeSettings() {
  settingsOpen = false;
  showPage(null);
  $('#title').classList.add('hidden');
  if (settings.backend !== 'rules' && !interp.ready && !interp.loading) startBackend();
  cmd.focus();
}
$('#ai-pill').addEventListener('click', openSettings);

function syncTools() {
  $('#btn-sound').classList.toggle('off', !settings.sound);
  $('#btn-voice').classList.toggle('off', !settings.voice);
  $('#opt-voice').checked = settings.voice;
}
$('#btn-sound').addEventListener('click', () => {
  settings.sound = !settings.sound; store.set('sound', settings.sound);
  sfx.init(); sfx.setEnabled(settings.sound);
  if (!settings.sound && 'speechSynthesis' in window) speechSynthesis.cancel();
  syncTools();
});
$('#btn-voice').addEventListener('click', () => {
  settings.voice = !settings.voice; store.set('voice', settings.voice);
  if (!settings.voice && 'speechSynthesis' in window) speechSynthesis.cancel();
  syncTools();
});
function togglePause() {
  if (state !== 'playing') return;
  paused = !paused;
  $('#paused').classList.toggle('hidden', !paused);
  $('#btn-pause span').textContent = paused ? 'RUN' : 'PAUSE';
  $('#btn-pause').classList.toggle('off', paused);
}
$('#btn-pause').addEventListener('click', togglePause);

window.addEventListener('keydown', (e) => {
  if (state !== 'playing' || settingsOpen) return;
  const inInput = document.activeElement === cmd;
  if (e.key === 'Tab') { e.preventDefault(); cycleCam(e.shiftKey ? -1 : 1); return; }
  if (e.altKey && /^Digit[1-8]$/.test(e.code)) { e.preventDefault(); switchCam(ROOM_ORDER[+e.code.slice(5) - 1]); return; }
  if (inInput) { if (e.key === 'Escape') cmd.blur(); return; }
  if (/^[1-8]$/.test(e.key)) { switchCam(ROOM_ORDER[+e.key - 1]); return; }
  if (e.key === 'p' || e.key === 'P') { togglePause(); return; }
  if (e.key === 'Enter') { e.preventDefault(); cmd.focus(); }
});

// ---------------------------------------------------------------- 启动
buildCams();
initTitleMoon($('#moon-canvas'), () => !$('#title').classList.contains('hidden'));
initTitle();
showPage(null);
syncTools();
newGame();
state = 'title';
resize();
requestAnimationFrame(loop);
// 供调试：index.html#autostart&skip&cam=hall&ff=30 直接开局（skip 跳过例行值班）、切到指定摄像头、快进若干秒
window.__s07 = { get world() { return world; }, interp, switchCam, send: (s) => sendCommand(s), voices: () => Object.fromEntries(Object.entries(voiceMap).map(([k, v]) => [k, `${v.voice?.name ?? '-'} (${v.voice?.lang ?? ''}) pitch ${v.pitch.toFixed(2)}`])) };
{
  const q = new URLSearchParams(location.hash.slice(1));
  if (q.has('autostart')) {
    settings.backend = 'rules';
    interp.useRules();
    startGame(!q.has('skip')).then(() => {
      const ff = +q.get('ff') || 0;
      for (let i = 0; i < ff * 30; i++) world.update(1 / 30);
      if (q.get('cam') && ROOMS[q.get('cam')]) switchCam(q.get('cam'), true);
      mainStatic = 0;
    });
  }
}
