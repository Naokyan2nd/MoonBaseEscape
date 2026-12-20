// 游戏模拟：人员行为（协程任务队列）、实验体 AI、舱门与噪音、舱外活动、通讯延迟
import { ROOMS, DOORS, NPCS, ITEMS, TUNING, ROOM_ORDER, START_FAULTS, FAULT_FIXER, FAULT_KIND } from './config.js';
import { t } from './i18n.js';
import { Shift } from './missions.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angleTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

export class World {
  constructor(layout, { routine = true } = {}) {
    this.layout = layout;
    this.t = 0;
    this.paused = false;
    this.over = false;
    this.result = null;
    this.alarm = false;
    this.handlers = {};
    this.timers = [];
    this.doors = DOORS.map((d) => ({ id: d.id, a: d.a, b: d.b, at: d.at, outer: !!d.outer, locked: false, broken: false, sealed: false, hp: TUNING.doorHp, barricade: 0, pulse: 0 }));
    this.adj = {};
    ROOM_ORDER.forEach((r) => (this.adj[r] = []));
    for (const d of this.doors) {
      this.adj[d.a].push({ to: d.b, door: d });
      this.adj[d.b].push({ to: d.a, door: d });
    }
    this.items = { sedative: { ...ITEMS.sedative }, ammo: { ...ITEMS.ammo } };
    this.gate = { hp: TUNING.gateHp, max: TUNING.gateHp, warned: false };
    this.antenna = 'ok';
    this.faults = routine ? { ...START_FAULTS } : {};
    this.crates = [0, 1, 2].map((i) => ({ at: this.faults.exit === 'cargo' ? 'stack' : 'placed', by: null, pos: null, slot: i }));
    this.noises = [];
    this.calloutT = {};
    // 发射台上的上升器：危机开始后远程加注，fuel 0~1；全员登机且加满就发射
    this.rocket = { fuel: 0, launching: false, waitSaid: false };
    this.scriptDone = {};
    this.flags = { cam: {}, talked: {}, locked: false, barricaded: false, unlocked: false, sedative: false, ammo: false, suited: false, antennaFixed: false };
    this.humans = NPCS.map((n) => this.makeHuman(n));
    this.monster = this.makeMonster();
    this.stats = { shots: 0, hits: 0, commands: 0, llm: 0, rules: 0 };
    this.commanded = false;
    this.phase = routine ? 'routine' : 'crisis';
    this.crisisT0 = routine ? null : 0;
    this.shift = routine ? new Shift(this) : null;
  }

  // ------------------------------------------------------------ 事件 / 计时
  on(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, ...args) { (this.handlers[name] || []).forEach((fn) => fn(...args)); }
  say(h, text) { if (!h.dead && text) this.emit('say', h, text); }
  sys(text, level = 'info') { this.emit('sys', text, level); }
  after(sec, fn) { this.timers.push({ at: this.t + sec, fn }); }
  get commDelay() { return TUNING.commDelay[this.antenna]; }
  // 摄像头无信号（舱外那路走气闸舱的接线盒）
  feedOffline(room) { return this.faults[room] === 'camera' || (room === 'eva' && this.faults.airlock === 'camera'); }
  // 离 from 最近、类型符合的故障舱段
  faultRoom(kind, from) {
    const types = FAULT_KIND[kind] || [];
    let best = null, bd = 1e9;
    for (const [r, f] of Object.entries(this.faults)) {
      if (!types.includes(f)) continue;
      const d = this.graphDist(from, r);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  get ct() { return this.crisisT0 === null ? -1 : this.t - this.crisisT0; }
  get rescueLeft() { return this.crisisT0 === null ? TUNING.rescueTime : TUNING.rescueTime - this.ct; }

  // ------------------------------------------------------------ 初始化
  makeHuman(n) {
    // 开局每个人都在自己的岗位上
    const st = this.layout[n.home].stations.find((x) => x.who?.includes(n.id)) || this.nearestSpot(n.home, { x: 0, z: 0 });
    return {
      ...n, name: t(`npc.${n.id}.name`), short: t(`npc.${n.id}.short`), roleName: t(`npc.${n.id}.role`), persona: t(`npc.${n.id}.persona`),
      tag: t(`npc.${n.id}.tag`), room: n.home, pos: { x: st.x, z: st.z }, face: st.face ?? 0, hp: 100, maxHp: 100,
      sentTo: null, holdHere: false,
      ammo: n.role === 'guard' ? TUNING.maxAmmo : 0, items: new Set(), fear: 0, suited: false,
      hidden: false, dead: false, co: null, task: t('task.standby'), anim: 'idle', aiming: false,
      fireCd: rand(0, 0.5), panicT: 0, fleeing: false, braveAct: false, prev: null, dest: null, destRoom: null,
    };
  }
  makeMonster() {
    const tk = this.layout.lab.tank;
    return {
      room: 'lab', pos: { x: tk.x, z: tk.z }, face: 0.6, hp: TUNING.monsterHp, maxHp: TUNING.monsterHp,
      state: 'contained', anim: 'contained', linger: 0, next: null, goal: null, rush: false, mode: null,
      target: null, atkCd: 0, bashCd: 0, stunT: 0, lastHurt: -99, lastNoise: 0, prev: null, bang: 0,
      dead: false, fleeCd: 0, followRoom: null, followT: -99, wanderTo: null, swing: 0, enteredAt: 0,
    };
  }

  // ------------------------------------------------------------ 查询
  human(id) { return this.humans.find((h) => h.id === id); }
  aliveIn(room) { return this.humans.filter((h) => !h.dead && h.room === room); }
  visibleHumans(room) { return this.humans.filter((h) => !h.dead && h.room === room && !h.hidden); }
  monsterActive() { const m = this.monster; return !m.dead && m.state !== 'contained' && m.state !== 'vented'; }
  monsterIn(room) { return this.monsterActive() && this.monster.room === room; }
  doorBetween(a, b) { const x = this.adj[a]?.find((e) => e.to === b); return x ? x.door : null; }
  anchor(room, other) { return this.layout[room].anchors[other]; }
  doorSide(door, room) { return door.at[room][0]; }
  doorState(d) {
    if (d.sealed) return t('door.sealed');
    if (d.outer) return t('door.outer');
    if (d.broken) return t('door.broken');
    if (d.barricade > 0) return t('door.barricaded');
    if (d.locked) return t('door.locked');
    return t('door.open');
  }
  nearestSpot(room, p) {
    let best = null, bd = 1e9;
    for (const s of this.layout[room].spots) { const d = dist(s, p); if (d < bd) { bd = d; best = s; } }
    return best || { x: 0, z: 0 };
  }
  graphDist(a, b) {
    if (a === b) return 0;
    const seen = { [a]: 0 }, q = [a];
    while (q.length) {
      const r = q.shift();
      for (const e of this.adj[r]) {
        if (e.door.sealed || e.to in seen) continue;
        seen[e.to] = seen[r] + 1;
        if (e.to === b) return seen[e.to];
        q.push(e.to);
      }
    }
    return 99;
  }
  dijkstra(from, to, cost) {
    const d = {}, prev = {}, done = new Set();
    ROOM_ORDER.forEach((r) => (d[r] = Infinity));
    d[from] = 0;
    while (true) {
      let u = null;
      for (const r of ROOM_ORDER) if (!done.has(r) && d[r] < Infinity && (u === null || d[r] < d[u])) u = r;
      if (u === null) return null;
      if (u === to) break;
      done.add(u);
      for (const e of this.adj[u]) {
        const c = cost(e, u);
        if (c === Infinity) continue;
        if (d[u] + c < d[e.to]) { d[e.to] = d[u] + c; prev[e.to] = u; }
      }
    }
    const path = [];
    for (let r = to; r !== from; r = prev[r]) path.unshift(r);
    return path;
  }
  // 船员路线：尽量绕开 S-07 所在的舱段和它正要进入的舱段（avoid=false 时求不考虑怪物的最短路）
  humanPath(from, to, avoid = true) {
    const m = this.monster;
    const heading = this.monsterActive() && ['travel', 'bash'].includes(m.state) ? m.next : null;
    return this.dijkstra(from, to, (e) => {
      if (e.door.sealed) return Infinity;
      let c = 1;
      if (avoid && e.to !== to) {
        if (this.monsterIn(e.to)) c += 30;
        else if (e.to === heading) c += 12;
        else if (this.monsterActive() && this.adj[e.to].some((x) => x.to === m.room && !x.door.sealed)) c += 0.8;
      }
      if (e.door.locked && !e.door.broken) c += 0.3;
      if (e.door.barricade > 0) c += 1.5;
      if (e.door.outer && e.to === 'eva' && to !== 'eva') c += 50;
      return c;
    });
  }
  monsterPath(from, to) {
    return this.dijkstra(from, to, (e) => {
      if (e.door.sealed || e.door.outer) return Infinity;
      let c = 1;
      if (!e.door.broken) {
        if (e.door.locked) c += 3;
        if (e.door.barricade > 0) c += 5;
      }
      return c;
    });
  }
  // 人员逃跑 / 撤退可选的出口（不会没穿宇航服就往舱外跑）
  exits(room) { return this.adj[room].filter((e) => !e.door.sealed && !e.door.outer); }
  safestRoom(from) {
    const m = this.monster;
    let best = from, bs = -1e9;
    for (const e of this.exits(from)) {
      const s = this.graphDist(e.to, m.room) * 2 + rand(0, 0.5) - (this.monsterIn(e.to) ? 50 : 0);
      if (s > bs) { bs = s; best = e.to; }
    }
    return best;
  }
  defaultDoorTarget(room) {
    // 没说哪扇门时：危机中默认是朝向实验体方向的那扇，平时是第一扇
    const m = this.monster;
    const opts = this.exits(room);
    let best = opts[0]?.to, bd = 1e9;
    if (!this.monsterActive()) return best;
    for (const e of opts) {
      const d = this.graphDist(e.to, m.room);
      if (d < bd) { bd = d; best = e.to; }
    }
    return best;
  }

  // ------------------------------------------------------------ 主循环
  update(dt) {
    if (this.over) return;
    this.t += dt;
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= this.t);
      this.timers = this.timers.filter((x) => x.at > this.t);
      due.forEach((x) => x.fn());
    }
    if (this.over) return;
    if (this.phase === 'routine') this.shift.update(dt);
    else this.script();
    for (const d of this.doors) d.pulse = Math.max(0, d.pulse - dt);
    this.noises = this.noises.filter((n) => this.t - n.t < 10);
    for (const h of this.humans) this.updateHuman(h, dt);
    this.updateMonster(dt);
    if (!this.over && this.phase === 'crisis' && this.ct >= TUNING.rescueTime) this.end('rescue');
  }

  startCrisis() {
    if (this.phase === 'crisis' && this.crisisT0 !== null) return;
    this.phase = 'crisis';
    this.crisisT0 = this.t;
    // 手头的例行工作全部停下，等待指示
    for (const h of this.humans) {
      h.station = null;
      if (!h.busy) continue;
      h.busy = false;
      this.setCo(h, null);
      h.anim = 'idle';
      h.task = t('task.standby');
    }
    this.scriptDone = {};
    this.emit('phase', 'crisis');
  }

  script() {
    const ct = this.ct;
    const S = (key, at, fn) => { if (!this.scriptDone[key] && ct >= at) { this.scriptDone[key] = true; fn(); } };
    const H = (id) => this.human(id);
    const B = TUNING.breakoutTime;
    S('a0', 0.4, () => { this.alarm = true; this.sys(t('sys.pressure'), 'alert'); this.emit('alarm'); });
    S('l0', 3, () => this.say(H('li'), t('crisis.li0')));
    S('c1', 15, () => { this.emit('crack', 0.3); this.sys(t('sys.crack'), 'alert'); });
    S('w0', 8, () => this.say(H('wang'), t('crisis.wang0')));
    S('c2', 40, () => this.emit('crack', 0.6));
    S('hint0', 12, () => this.sys(t('crisis.hint0'), 'hint'));
    S('brk', B, () => this.breakout());
    S('l1', 25, () => this.say(H('li'), t('crisis.li1')));
    S('z1', 34, () => this.say(H('zhao'), t('crisis.zhao1')));
    S('hint1', 45, () => this.sys(t('crisis.hint1'), 'hint'));
    S('ant', TUNING.antennaHitTime, () => this.damageAntenna());
    S('z2', 20, () => this.say(H('zhao'), t('crisis.zhao2')));
    this.rocket.fuel = clamp(ct / TUNING.rocketReady, 0, 1);
    const step = Math.floor(this.rocket.fuel * 20);
    if (step !== this.rocket.step) { this.rocket.step = step; this.emit('objectives'); }
    S('fuel', TUNING.rocketReady, () => this.sys(t('sys.fuelReady'), 'good'));
    this.checkLaunch();
    S('r1', TUNING.rescueTime - 60, () => this.sys(t('sys.rescue1m'), 'good'));
    S('r2', TUNING.rescueTime - 30, () => this.sys(t('sys.rescue30'), 'good'));
  }

  // 所有活着的人都在上升器里：加满燃料就点火，没加满就等
  checkLaunch() {
    const R = this.rocket;
    if (R.launching || this.over) return;
    const alive = this.humans.filter((h) => !h.dead);
    if (!alive.length || !alive.every((h) => h.aboard)) { R.waitSaid = false; return; }
    if (R.fuel < 1) {
      if (!R.waitSaid) { R.waitSaid = true; this.sys(t('sys.fuelWait', { s: Math.ceil((1 - R.fuel) * TUNING.rocketReady) }), 'hint'); }
      return;
    }
    R.launching = true;
    this.sys(t('sys.liftoff'), 'good');
    this.say(alive.find((h) => h.id === 'wang') || alive[0], t('line.launchGo'));
    this.emit('launch');
    this.after(5.5, () => this.end('launch'));
  }

  damageAntenna(level = 'damaged') {
    this.antenna = level;
    this.flags.antennaFixed = false;
    this.emit('antenna', level);
    this.sys(t(level === 'damaged' ? 'sys.antennaHit' : 'sys.antennaDrift', { s: this.commDelay }), 'alert');
  }

  breakout() {
    const m = this.monster;
    m.state = 'idle';
    m.linger = 3;
    m.anim = 'sniff';
    m.bang = 0;
    m.enteredAt = this.t;
    this.emit('breakout');
    this.sys(t('sys.breakout'), 'alert');
  }

  end(kind) {
    if (this.over) return;
    this.over = true;
    this.result = kind;
    this.emit('end', kind);
  }

  noise(room, hops, pos, kind = 'noise') {
    const n = { room, hops, pos: pos ? { ...pos } : { x: 0, z: 0 }, t: this.t, kind };
    this.noises.push(n);
    // 故意引它的声音：过一会儿告诉地面它听没听到、为什么没听到
    if ((kind === 'broadcast' || kind === 'lure') && this.monsterActive()) this.after(1.5, () => this.lureFeedback(n));
  }
  broadcast(room) {
    this.noise(room, 2, { x: 0, z: 0 }, 'broadcast');
    this.emit('broadcast', room);
  }
  lureFeedback(n) {
    const m = this.monster;
    if (n.heard || !this.monsterActive() || this.over) return;
    if (m.room === n.room || m.goal === n.room) return;
    if (this.t - (this.calloutT.lureMiss || 0) < 6) return;
    this.calloutT.lureMiss = this.t;
    let key = 'sys.lureBusy';
    if (m.stunT > 0) key = 'sys.lureStunned';
    else if (this.graphDist(m.room, n.room) > n.hops) key = 'sys.lureFar';
    this.sys(t(key, { room: ROOMS[n.room].name, at: ROOMS[m.room].name }), 'hint');
  }

  // ------------------------------------------------------------ 人员
  // 换任务时先结束旧协程，这样 finally 里的收尾（比如把抱着的箱子放下）一定会执行
  setCo(h, co) {
    const old = h.co;
    h.co = co;
    if (old && old !== co) { try { old.return(); } catch { /* 正在执行中的协程不能 return */ } }
    if (!co) this.dropCrate(h);
  }
  dropCrate(h) {
    for (const c of this.crates) if (c.at === 'held' && c.by === h.id) { c.at = 'floor'; c.by = null; c.pos = { ...h.pos }; }
    h.carrying = false;
  }

  updateHuman(h, dt) {
    if (h.dead) return;
    if (h.aboard && !h.co) { h.anim = 'idle'; h.fear = Math.max(0, h.fear - dt * 6); return; }
    const m = this.monster;
    const mHere = this.monsterIn(h.room);
    const threat = mHere && m.stunT <= 0;
    if (threat) h.fear += dt * (h.role === 'guard' ? 5 : 15) * h.brave;
    else h.fear -= dt * 6;
    if (threat && h.hp < 45) h.fear += dt * 8;
    h.fear = clamp(h.fear, 0, 100);
    if (h.panicT > 0) h.panicT -= dt;

    h.aiming = false;
    if (h.role === 'guard' && mHere && !h.hidden && h.panicT <= 0 && h.ammo > 0 && h.anim !== 'work') {
      h.aiming = true;
      if (h.anim !== 'walk' && h.anim !== 'run') h.face = angleTo(h.pos, m.pos);
      h.fireCd -= dt * (h.anim === 'walk' || h.anim === 'run' ? 0.5 : 1);
      if (h.fireCd <= 0) {
        h.fireCd = TUNING.fireInterval * rand(0.85, 1.25);
        this.shoot(h);
      }
    }

    if (threat && !h.fleeing && h.panicT <= 0) {
      if (h.fear >= 100) {
        h.panicT = 7;
        this.say(h, t(`panic.${h.id}`));
        this.startFlee(h);
      } else if (h.role !== 'guard' && !h.hidden && !h.braveAct && h.fear >= 55) {
        this.say(h, t('line.flee'));
        this.startFlee(h);
      } else if (h.role === 'guard' && h.ammo <= 0 && !h.hidden) {
        this.say(h, t('line.noAmmoFlee'));
        this.startFlee(h);
      }
    }

    // 例行值班时，没事做的人会在所在舱段找个工位忙自己的活
    if (!h.co && this.phase === 'routine' && !h.hidden) {
      h.idleT = (h.idleT || 0) + dt;
      if (h.idleT > 1.2) { h.idleT = 0; h.busy = true; this.setCo(h, this.busyWork(h)); }
    }
    if (h.co) {
      const r = h.co.next(dt);
      if (r.done) {
        h.co = null;
        this.dropCrate(h);
        h.fleeing = false;
        h.braveAct = false;
        if (!h.hidden) h.anim = 'idle';
        h.task = h.aboard ? t('task.aboard') : h.hidden ? t('task.hiding') : (h.role === 'guard' && this.phase === 'crisis' ? t('task.guard') : t('task.standby'));
      }
    }
  }

  shoot(h) {
    const m = this.monster;
    h.ammo--;
    this.stats.shots++;
    this.noise(h.room, 1, h.pos, 'gunfire');
    const stunned = m.stunT > 0;
    const hit = Math.random() < (stunned ? 0.95 : TUNING.hitChance);
    this.emit('shot', h, hit);
    if (hit) {
      this.stats.hits++;
      this.hurtMonster(rand(4, 7) * (stunned ? 2 : 1), h);
    }
    if (h.ammo === 0) this.say(h, t(h.id === 'wang' ? 'line.emptyWang' : 'line.empty'));
    else if (h.ammo === 4) this.say(h, t('line.lowAmmo'));
  }

  hurtHuman(h, dmg) {
    h.hp -= dmg;
    h.fear = Math.min(100, h.fear + (h.role === 'guard' ? 8 : 15));
    h.hidden = false;
    this.emit('humanHit', h, dmg);
    if (h.hp <= 0) { this.killHuman(h); return; }
    if (h.hp < 50 && !h.saidHurt) { h.saidHurt = true; this.say(h, t('line.hurt')); }
  }
  killHuman(h) {
    h.hp = 0;
    h.dead = true;
    h.anim = 'dead';
    this.setCo(h, null);
    h.aiming = false;
    h.hidden = false;
    h.task = t('task.kia');
    h.items.clear();
    this.emit('death', h);
    this.sys(t('sys.death', { name: h.name, role: h.roleName }), 'alert');
    for (const o of this.aliveIn(h.room)) o.fear = Math.min(100, o.fear + 30);
    if (this.humans.every((x) => x.dead)) this.sys(t('sys.allDead'), 'alert');
  }

  startFlee(h) {
    const m = this.monster;
    const opts = this.exits(h.room).filter((e) => e.to !== m.room);
    if (!opts.length) { this.setCo(h, this.exec(h, { action: 'hide' })); return; }
    let best = opts[0], bs = -1e9;
    for (const e of opts) {
      const s = this.graphDist(e.to, m.room) * 2 - (e.door.locked && !e.door.broken ? 1 : 0) - (e.door.barricade > 0 ? 2.5 : 0) + rand(0, 0.6);
      if (s > bs) { bs = s; best = e; }
    }
    h.fleeing = true;
    h.hidden = false;
    h.braveAct = false;
    this.setCo(h, this.fleeRoutine(h, best.to));
  }
  *fleeRoutine(h, to) {
    h.task = t('task.fleeTo', { room: ROOMS[to].name });
    yield* this.goRoom(h, to, TUNING.humanFlee);
    h.fleeing = false;
  }

  // 朝 (x,z) 走一步；中间有设备 / 货架挡着时沿网格路径绕过去。返回离终点的剩余直线距离
  stepToward(e, x, z, speed, dt, stop = 0) {
    const d = Math.hypot(x - e.pos.x, z - e.pos.z);
    if (d <= stop + 1e-4) return d;
    const wp = this.navNext(e, x, z);
    const final = wp.x === x && wp.z === z;
    const dx = wp.x - e.pos.x, dz = wp.z - e.pos.z;
    const dw = Math.hypot(dx, dz);
    if (dw < 1e-4) return d;
    const step = Math.min(speed * dt, final ? dw - stop : dw);
    e.pos.x += (dx / dw) * step;
    e.pos.z += (dz / dw) * step;
    e.face = Math.atan2(dx, dz);
    return Math.hypot(x - e.pos.x, z - e.pos.z);
  }

  // ------------------------------------------------------------ 舱内寻路
  // 每个舱段按家具占位做一张 0.25 m 的网格（家具外扩 0.35 m、墙内缩 0.3 m）
  navGrid(room) {
    const L = this.layout[room];
    if (L.nav) return L.nav;
    const C = 0.25, nx = Math.round(L.w / C), nz = Math.round(L.d / C), pad = 0.35;
    const free = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x = -L.w / 2 + (i + 0.5) * C, z = -L.d / 2 + (j + 0.5) * C;
        const inWalls = Math.abs(x) < L.w / 2 - 0.3 && Math.abs(z) < L.d / 2 - 0.3;
        free[i + j * nx] = inWalls && !(L.obstacles || []).some((o) => Math.abs(x - o.x) < o.hw + pad && Math.abs(z - o.z) < o.hd + pad) ? 1 : 0;
      }
    }
    L.nav = { C, nx, nz, free, w: L.w, d: L.d };
    return L.nav;
  }
  navCell(g, x, z) {
    return [Math.max(0, Math.min(g.nx - 1, Math.floor((x + g.w / 2) / g.C))), Math.max(0, Math.min(g.nz - 1, Math.floor((z + g.d / 2) / g.C)))];
  }
  navFree(g, x, z) { const [i, j] = this.navCell(g, x, z); return g.free[i + j * g.nx] === 1; }
  // 两点之间能不能直接走过去（起点 / 终点附近 0.5 m 不算，人常常就站在桌边、门口）
  navClear(g, a, b) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 0.1);
    for (let k = 1; k < n; k++) {
      const s = k / n, x = a.x + (b.x - a.x) * s, z = a.z + (b.z - a.z) * s;
      if (s * L < 0.5 || (1 - s) * L < 0.5) continue;
      if (!this.navFree(g, x, z)) return false;
    }
    return true;
  }
  navNearestFree(g, i0, j0) {
    if (g.free[i0 + j0 * g.nx]) return [i0, j0];
    for (let r = 1; r < 12; r++) {
      for (let di = -r; di <= r; di++) {
        for (const dj of [-r, r]) {
          const i = i0 + di, j = j0 + dj;
          if (i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.free[i + j * g.nx]) return [i, j];
          const i2 = i0 + dj, j2 = j0 + di;
          if (i2 >= 0 && j2 >= 0 && i2 < g.nx && j2 < g.nz && g.free[i2 + j2 * g.nx]) return [i2, j2];
        }
      }
    }
    return [i0, j0];
  }
  // A*（8 邻接、不切墙角），再把能直线连上的拐点拉直
  navPath(room, from, to) {
    const g = this.navGrid(room), N = g.nx * g.nz;
    const [si, sj] = this.navNearestFree(g, ...this.navCell(g, from.x, from.z));
    const [gi, gj] = this.navNearestFree(g, ...this.navCell(g, to.x, to.z));
    const S = si + sj * g.nx, G = gi + gj * g.nx;
    const cost = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const h = (k) => Math.hypot((k % g.nx) - gi, Math.floor(k / g.nx) - gj);
    const open = [S];
    cost[S] = 0;
    while (open.length) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (cost[open[k]] + h(open[k]) < cost[open[bi]] + h(open[bi])) bi = k;
      const c = open[bi];
      open[bi] = open[open.length - 1]; open.pop();
      if (c === G) break;
      if (done[c]) continue;
      done[c] = 1;
      const ci = c % g.nx, cj = Math.floor(c / g.nx);
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
          const k = i + j * g.nx;
          if (!g.free[k] || done[k]) continue;
          if (di && dj && (!g.free[ci + di + cj * g.nx] || !g.free[ci + (cj + dj) * g.nx])) continue;
          const nc = cost[c] + (di && dj ? Math.SQRT2 : 1);
          if (nc < cost[k]) { cost[k] = nc; prev[k] = c; open.push(k); }
        }
      }
    }
    if (prev[G] === -1 && G !== S) return [to];
    const cells = [];
    for (let k = G; k !== -1; k = prev[k]) cells.push({ x: -g.w / 2 + ((k % g.nx) + 0.5) * g.C, z: -g.d / 2 + (Math.floor(k / g.nx) + 0.5) * g.C });
    cells.reverse();
    cells.push(to);
    const pts = [];
    let cur = from;
    for (let k = 0; k < cells.length - 1; k++) {
      if (!this.navClear(g, cur, cells[k + 1])) { pts.push(cells[k]); cur = cells[k]; }
    }
    pts.push(to);
    return pts;
  }
  // 下一个要走向的点：能直线走到终点就直接走，否则沿缓存的路径
  navNext(e, x, z) {
    const g = this.navGrid(e.room);
    const to = { x, z };
    if (this.navClear(g, e.pos, to)) { e.nav = null; return to; }
    const key = `${e.room}|${Math.round(x * 3)},${Math.round(z * 3)}`;
    if (!e.nav || e.nav.key !== key) e.nav = { key, pts: this.navPath(e.room, e.pos, to), i: 0 };
    const P = e.nav.pts;
    while (e.nav.i < P.length - 1 && Math.hypot(P[e.nav.i].x - e.pos.x, P[e.nav.i].z - e.pos.z) < 0.06) e.nav.i++;
    // 后面的拐点已经能直接看到了就跳过去，路线更顺
    while (e.nav.i < P.length - 1 && this.navClear(g, e.pos, P[e.nav.i + 1])) e.nav.i++;
    const p = P[e.nav.i];
    return e.nav.i === P.length - 1 ? to : p;
  }

  *walk(e, x, z, speed = TUNING.humanSpeed) {
    e.hidden = false;
    // 舱外穿着宇航服走得慢
    if (e.suited) speed = Math.min(speed, 1.5);
    while (true) {
      e.anim = speed > 2.5 ? 'run' : 'walk';
      const dt = yield;
      if (this.stepToward(e, x, z, speed, dt) < 0.03) break;
    }
    e.anim = 'idle';
  }
  *wait(e, sec, anim) {
    let tt = 0;
    while (tt < sec) {
      if (anim) e.anim = anim;
      tt += yield;
    }
    e.anim = 'idle';
  }

  pickSpot(room, h, near) {
    const others = this.humans.filter((o) => o !== h && !o.dead && (o.room === room || o.destRoom === room));
    const ref = near || { x: 0, z: 0 };
    let best = null, bs = 1e9;
    for (const s of this.layout[room].spots) {
      if (others.some((o) => (o.room === room && dist(o.pos, s) < 0.9) || (o.destRoom === room && o.dest && dist(o.dest, s) < 0.9))) continue;
      const sc = dist(s, ref) + Math.random() * 1.6;
      if (sc < bs) { bs = sc; best = s; }
    }
    return best || { x: rand(-0.5, 0.5), z: rand(-0.5, 0.5) };
  }
  *walkToSpot(h, speed, near) {
    const s = this.pickSpot(h.room, h, near);
    h.dest = s;
    h.destRoom = h.room;
    yield* this.walk(h, s.x, s.z, speed);
  }

  transfer(e, next) {
    const from = e.room;
    e.nav = null;
    const door = this.doorBetween(from, next);
    e.prev = from;
    e.room = next;
    const a = this.anchor(next, from);
    e.pos = { x: a.x, z: a.z };
    if (door) door.pulse = 1.2;
    this.emit('enter', e, next, from);
  }

  // 找一个这个人能用的空工位：自己的专属工位优先；公共工位只在自己的舱段或被派去的舱段用
  freeStation(h, room) {
    const L = this.layout[room];
    const taken = (st) => this.humans.some((o) => o !== h && !o.dead && o.room === room && o.station === st);
    if (room !== h.home && room !== h.sentTo) return null;
    const own = L.stations.filter((st) => st.who?.includes(h.id) && !taken(st));
    if (own.length) return own[0];
    return L.stations.find((st) => !st.who && !taken(st)) || null;
  }

  // 搬货箱：从堆顶开始一只只抱到东南角；几个人一起搬时各拿各的。全部搬走返回 true
  *carryCrates(h) {
    const C = this.layout.exit.items.cargo;
    try {
      while (true) {
        const idx = this.crates.map((c, i) => (c.at === 'stack' ? i : -1)).filter((i) => i >= 0).pop();
        if (idx === undefined) break;
        yield* this.walk(h, C.pick.x, C.pick.z);
        h.face = C.pick.face;
        const c = this.crates[idx];
        if (c.at !== 'stack' || this.crates.some((o, j) => j > idx && o.at === 'stack')) continue;
        yield* this.wait(h, 0.8, 'work');
        if (c.at !== 'stack') continue;
        c.at = 'held'; c.by = h.id;
        h.carrying = true;
        if (!h.saidHeavy) { h.saidHeavy = true; this.say(h, t('line.heavy')); }
        yield* this.walk(h, C.drop.x, C.drop.z, 1.2);
        h.face = C.drop.face;
        yield* this.wait(h, 0.5, 'work');
        c.slot = this.crates.filter((o) => o.at === 'placed').length;
        c.at = 'placed'; c.by = null;
        h.carrying = false;
        this.emit('crateDown');
      }
    } finally {
      this.dropCrate(h);
    }
    if (this.crates.some((c) => c.at === 'stack' || c.at === 'held')) {
      // 别人还在搬最后一只：等他放下
      while (this.crates.some((c) => c.at === 'held')) yield* this.wait(h, 0.3, 'idle');
    }
    return !this.crates.some((c) => c.at === 'stack');
  }

  // 例行工作：在自己的工位上干活，不乱走；被派去跑腿、事情办完就回自己的岗位
  *busyWork(h) {
    const st = this.freeStation(h, h.room);
    if (!st) {
      h.station = null;
      h.task = t('task.standby');
      yield* this.wait(h, h.room === 'eva' || h.room === 'airlock' ? 2 : 7, 'idle');
      if (h.room === h.home || h.holdHere) return;
      this.say(h, t('line.backToPost', { room: ROOMS[h.home].name }));
      h.sentTo = null;
      yield* this.goRoom(h, h.home);
      return;
    }
    h.station = st;
    h.dest = st;
    h.destRoom = h.room;
    h.task = t(st.label);
    if (dist(h.pos, st) > 0.05) yield* this.walk(h, st.x, st.z, 1.6);
    h.face = st.face;
    while (true) {
      yield* this.wait(h, rand(5, 9), st.anim);
      yield* this.wait(h, rand(1.2, 2.5), 'idle');
    }
  }

  // 宇航服：只能在气闸舱穿脱
  *suitUp(h) {
    if (h.suited) return true;
    const p = this.layout.airlock.items.suit;
    h.task = t('task.suitUp');
    yield* this.walk(h, p.x, p.z);
    if (!h.saidSuit) { h.saidSuit = true; this.say(h, t('line.suiting')); }
    yield* this.wait(h, h.role === 'engineer' ? TUNING.suitTime * 0.7 : TUNING.suitTime, 'work');
    // 工程师穿宇航服时顺手接好气闸舱松掉的摄像头接线盒
    if (h.role === 'engineer' && this.faults.airlock === 'camera') {
      this.say(h, t('line.fixCamOnWay'));
      const sp = this.layout.airlock.faultSpot;
      yield* this.walk(h, sp.x, sp.z);
      h.face = sp.face;
      yield* this.wait(h, 3, 'work');
      if (this.faults.airlock === 'camera') {
        delete this.faults.airlock;
        this.emit('fault', 'airlock', 'camera');
        this.sys(t('sys.feedBack', { feeds: ['airlock', 'eva'].map((r) => `CAM-0${ROOMS[r].cam} ${ROOMS[r].name}`).join(t('list.sep')) }), 'good');
      }
      yield* this.walk(h, p.x, p.z);
    }
    h.suited = true;
    this.flags.suited = true;
    this.emit('suit', h, true);
    this.say(h, t('line.suited'));
    return true;
  }
  *suitOff(h) {
    if (!h.suited) return;
    const p = this.layout.airlock.items.suit;
    h.task = t('task.suitOff');
    yield* this.walk(h, p.x, p.z);
    yield* this.wait(h, TUNING.unsuitTime, 'work');
    h.suited = false;
    this.emit('suit', h, false);
  }

  *goRoom(h, target, speed = TUNING.humanSpeed) {
    if (h.room === target) { yield* this.walkToSpot(h, speed); return true; }
    let saidDetour = false, saidBlocked = false, waited = 0;
    while (h.room !== target) {
      const path = this.humanPath(h.room, target);
      if (!path) { this.say(h, t('line.noPath', { room: ROOMS[target].name })); return false; }
      const next = path[0];
      // 唯一的路被 S-07 堵着：原地等它离开
      if (this.monsterIn(next) && next !== target && !h.fleeing) {
        h.task = t('task.waitClear', { room: ROOMS[next].name });
        if (!saidBlocked) { saidBlocked = true; const n = ROOMS[next].name; this.after(1.5, () => this.say(h, t('line.blocked', { room: n }))); }
        yield* this.wait(h, 1, 'idle');
        if ((waited += 1) > 25) return false;
        continue;
      }
      if (!saidDetour && this.monsterActive() && !h.fleeing) {
        const direct = this.humanPath(h.room, target, false);
        if (direct && direct.join() !== path.join()) { saidDetour = true; const n = ROOMS[next].name; this.after(1.5, () => this.say(h, t('line.detour', { room: n }))); }
      }
      const door = this.doorBetween(h.room, next);
      if (h.room === 'airlock' && next === 'eva' && !h.suited) yield* this.suitUp(h);
      if (h.room === 'airlock' && next !== 'eva' && h.suited && !h.fleeing && !this.monsterIn('airlock')) yield* this.suitOff(h);
      const a = this.anchor(h.room, next);
      if (!h.fleeing) h.task = t('task.goTo', { room: ROOMS[target].name });
      h.dest = null; h.destRoom = null;
      yield* this.walk(h, a.x, a.z, speed);
      if (door.sealed) { this.say(h, t('line.sealedBlock')); return false; }
      // 走到门口时 S-07 刚好进了下一个舱段：重新规划
      if (this.monsterIn(next) && next !== target && !h.fleeing) continue;
      if (door.outer) {
        h.task = t(next === 'eva' ? 'task.depress' : 'task.repress');
        this.emit('cycle', door);
        yield* this.wait(h, TUNING.cycleTime, 'idle');
      }
      if (door.barricade > 0 && !door.broken) {
        h.task = t('task.unbarricade');
        yield* this.wait(h, h.role === 'engineer' ? 2 : 3.5, 'work');
        door.barricade = 0;
        this.emit('door', door);
      }
      if (door.locked && !door.broken) {
        h.task = t('task.unlocking');
        yield* this.wait(h, h.role === 'engineer' ? 0.7 : 1.4, 'work');
        door.locked = false;
        this.emit('door', door);
      }
      this.transfer(h, next);
      if (next === 'eva' && !h.saidEva) { h.saidEva = true; this.say(h, t('line.evaOut')); }
    }
    // 回到气闸舱就顺手脱掉宇航服
    if (h.room === 'airlock' && h.suited && !h.fleeing && !this.monsterIn('airlock')) yield* this.suitOff(h);
    yield* this.walkToSpot(h, speed);
    return true;
  }

  // ------------------------------------------------------------ 指令
  // ids：发出指令那一刻画面里的人（信号到达时他们可能已经走开，但仍通过个人耳机收到）
  applyCommand(roomId, parsed, ids = null) {
    this.commanded = true;
    this.stats.commands++;
    const present = (ids ? ids.map((id) => this.human(id)) : this.aliveIn(roomId)).filter((h) => h && !h.dead);
    if (present.length) this.flags.talked[roomId] = true;
    const byNpc = new Map();
    for (const o of parsed.orders || []) {
      const list = o.npc === 'all' ? present.map((p) => p.id) : [o.npc];
      for (const id of list) {
        if (!present.find((p) => p.id === id)) continue;
        if (!byNpc.has(id)) byNpc.set(id, []);
        byNpc.get(id).push({ action: o.action, target: o.target || 'none' });
      }
    }
    const replies = new Map();
    for (const r of parsed.replies || []) {
      if (!r || !r.text) continue;
      if (r.npc === 'all') present.forEach((p) => { if (!replies.has(p.id)) replies.set(p.id, r.text); });
      else replies.set(r.npc, r.text);
    }
    let anyone = false;
    const outs = [];
    // 听不出动作的闲聊 / 外语 / 乱码：没点名时只由一个人搭话，不然四个人一起“啊？”太吵
    const chatter = parsed.chat && !parsed.meta?.named && present.length > 1 ? pick(present) : null;
    for (const h of present) {
      if (chatter && h !== chatter && !replies.has(h.id)) continue;
      const orders = byNpc.get(h.id);
      let reply = replies.get(h.id);
      if (!orders || !orders.length) {
        if (reply) { outs.push([h, reply]); anyone = true; }
        continue;
      }
      anyone = true;
      const onlyRetreat = orders.every((o) => o.action === 'move' || o.action === 'hide' || o.action === 'status');
      if ((h.panicT > 0 || (h.fear >= 90 && this.monsterIn(h.room))) && !onlyRetreat) {
        outs.push([h, t('line.refuse')]);
        continue;
      }
      const plan = this.planOrders(h, orders);
      if (plan.problem) reply = plan.problem;
      else if (!reply && plan.statusOnly && parsed.chat) reply = this.chatLine(h, parsed.chat, parsed.said);
      else if (!reply || plan.statusOnly) reply = reply && plan.statusOnly ? reply : this.ackLine(h, plan.steps);
      if (plan.steps.some((s) => s.action !== 'status')) {
        const sent = [...orders].reverse().find((o) => (o.action === 'move' || o.action === 'attack') && ROOMS[o.target]);
        if (sent) h.sentTo = sent.target;
        else if (plan.steps.some((s) => s.action === 'move')) h.sentTo = null;
        h.holdHere = plan.steps.some((s) => ['hold', 'guard', 'hide'].includes(s.action));
        h.station = null;
        h.busy = false;
        h.idleT = 0;
        h.fleeing = false;
        h.braveAct = false;
        h.hidden = false;
        h.aboard = false;
        if (h.anim === 'crouch') h.anim = 'idle';
        this.setCo(h, this.runOrders(h, plan.steps));
      }
      outs.push([h, reply]);
    }
    if (!anyone && present.length) outs.push([present[0], t('line.sayAgain')]);
    outs.forEach(([h, text], i) => this.after(i * 0.65, () => this.say(h, text)));
  }

  planOrders(h, orders) {
    let room = h.room;
    const steps = [];
    let problem = null;
    let hasSed = h.items.has('sedative');
    const isRoom = (tg) => !!ROOMS[tg];
    for (const o of orders) {
      let tgt = o.target;
      switch (o.action) {
        case 'move': {
          if (tgt === 'safe' || tgt === 'away') tgt = this.safestRoom(room);
          if (tgt === 'antenna') tgt = 'eva';
          if (!isRoom(tgt)) { problem ??= t('prob.where'); break; }
          if (tgt === room) { steps.push({ action: 'reposition' }); break; }
          steps.push({ action: 'move', target: tgt });
          room = tgt;
          break;
        }
        case 'attack': {
          if (isRoom(tgt) && tgt !== room) { steps.push({ action: 'move', target: tgt }); room = tgt; }
          if (h.role !== 'guard') { problem ??= t(h.role === 'scientist' ? 'prob.noWeaponSci' : 'prob.noWeaponEng'); break; }
          if (h.ammo <= 0) problem ??= t('prob.noAmmo');
          steps.push({ action: 'guard' });
          break;
        }
        case 'hold': steps.push({ action: 'hold' }); break;
        case 'hide': steps.push({ action: 'hide' }); break;
        case 'lock': case 'unlock': case 'barricade': {
          let targets;
          if (tgt === 'all') targets = this.exits(room).map((e) => e.to);
          else if (isRoom(tgt)) targets = [tgt];
          else targets = [this.defaultDoorTarget(room)];
          for (const tt of targets) {
            const door = this.doorBetween(room, tt);
            if (!door) { problem ??= t('prob.noDoor', { room: ROOMS[room].name, to: ROOMS[tt]?.name ?? '?' }); continue; }
            if (door.outer) { problem ??= t('prob.outerDoor'); continue; }
            if (door.sealed) { problem ??= t('prob.sealedDoor'); continue; }
            if (door.broken && o.action !== 'unlock') { problem ??= t('prob.brokenDoor', { to: ROOMS[tt].name }); continue; }
            steps.push({ action: o.action, target: tt });
          }
          break;
        }
        case 'pickup': {
          if (!ITEMS[tgt]) tgt = h.role === 'guard' && h.ammo < TUNING.maxAmmo && !/sed/.test(tgt) ? 'ammo' : 'sedative';
          if (tgt === 'ammo' && h.role !== 'guard') { problem ??= t('prob.ammoNoGun'); break; }
          if (this.items[tgt].count <= 0) { problem ??= t(tgt === 'ammo' ? 'prob.ammoEmpty' : 'prob.sedEmpty'); break; }
          const ir = this.items[tgt].room;
          if (ir !== room) { steps.push({ action: 'move', target: ir }); room = ir; }
          steps.push({ action: 'pickup', target: tgt });
          if (tgt === 'sedative') hasSed = true;
          break;
        }
        case 'sedate': {
          if (!hasSed) {
            const left = this.items.sedative.count;
            problem ??= left > 0 ? t('prob.noSedLeft', { n: left }) : t('prob.noSed');
            break;
          }
          if (isRoom(tgt) && tgt !== room) { steps.push({ action: 'move', target: tgt }); room = tgt; }
          steps.push({ action: 'sedate' });
          break;
        }
        case 'seal': {
          if (h.role === 'guard') { problem ??= t('prob.sealAuth'); break; }
          if (room !== 'corridor') { steps.push({ action: 'move', target: 'corridor' }); room = 'corridor'; }
          steps.push({ action: 'seal' });
          break;
        }
        case 'vent': {
          if (h.role === 'guard') { problem ??= t('prob.ventAuth'); break; }
          if (room !== 'hall' && room !== 'eva') { steps.push({ action: 'move', target: 'hall' }); room = 'hall'; }
          steps.push({ action: 'vent' });
          break;
        }
        case 'suit': {
          if (room !== 'airlock' && room !== 'eva') { steps.push({ action: 'move', target: 'airlock' }); room = 'airlock'; }
          if (room === 'airlock') steps.push({ action: 'suit' });
          break;
        }
        case 'repair': {
          // 目标：antenna / 舱段 id / 故障类型（light、camera、cargo）/ none（就近找能修的）
          let where = null;
          if (tgt === 'antenna' || (tgt === 'eva' && !this.faults.eva)) where = 'antenna';
          else if (isRoom(tgt)) where = tgt;
          else if (FAULT_KIND[tgt]) where = this.faultRoom(tgt, room);
          else if (this.faults[room]) where = room;
          else {
            const mine = Object.keys(this.faults).filter((r) => FAULT_FIXER[this.faults[r]].includes(h.role));
            where = mine.sort((a, b) => this.graphDist(room, a) - this.graphDist(room, b))[0] || (this.antenna !== 'ok' ? 'antenna' : null);
          }
          if (where === 'antenna') {
            if (this.antenna === 'ok') { problem ??= t('prob.antennaOk'); break; }
            if (room !== 'eva') { steps.push({ action: 'move', target: 'eva' }); room = 'eva'; }
            steps.push({ action: 'repair' });
            break;
          }
          const f = where && this.faults[where];
          if (!f) { problem ??= t('prob.nothingToFix'); break; }
          if (!FAULT_FIXER[f].includes(h.role)) { problem ??= t('prob.fix.' + f); break; }
          if (where !== room) { steps.push({ action: 'move', target: where }); room = where; }
          steps.push({ action: 'fix', target: where });
          break;
        }
        case 'lure': {
          if (isRoom(tgt) && tgt !== room) { steps.push({ action: 'move', target: tgt }); room = tgt; }
          steps.push({ action: 'lure' });
          break;
        }
        case 'evac': {
          if (this.phase !== 'crisis') { problem ??= t('prob.noEvac'); break; }
          if (room !== 'eva') { steps.push({ action: 'move', target: 'eva' }); room = 'eva'; }
          steps.push({ action: 'board' });
          break;
        }
        case 'follow': {
          const L = this.humans.find((x) => x.id === tgt && !x.dead && x !== h);
          if (!L) { problem ??= t('prob.followWho'); break; }
          steps.push({ action: 'follow', target: tgt });
          break;
        }
        default: steps.push({ action: 'status' });
      }
    }
    const statusOnly = steps.every((s) => s.action === 'status');
    return { steps, problem, statusOnly };
  }

  ackLine(h, steps) {
    const parts = [];
    steps.forEach((s, i) => {
      // “去舱外 + 修天线”这类自带去处的动作，只说后一半
      if (s.action === 'move' && ['repair', 'fix', 'suit', 'seal', 'vent', 'board'].includes(steps[i + 1]?.action)) return;
      const room = ROOMS[s.target]?.name;
      switch (s.action) {
        case 'move': parts.push(t('ack.move', { room })); break;
        case 'reposition': parts.push(t('ack.reposition')); break;
        case 'guard': parts.push(t(h.id === 'chen' ? 'ack.guardChen' : 'ack.guard')); break;
        case 'hold': parts.push(t('ack.hold')); break;
        case 'hide': parts.push(t('ack.hide')); break;
        case 'lock': parts.push(t('ack.lock', { room })); break;
        case 'unlock': parts.push(t('ack.unlock', { room })); break;
        case 'barricade': parts.push(t('ack.barricade', { room })); break;
        case 'pickup': parts.push(t('ack.pickup', { item: ITEMS[s.target]?.name ?? '' })); break;
        case 'sedate': parts.push(t('ack.sedate')); break;
        case 'seal': parts.push(t('ack.seal')); break;
        case 'vent': parts.push(t('ack.vent')); break;
        case 'suit': parts.push(t('ack.suit')); break;
        case 'repair': parts.push(t('ack.repair')); break;
        case 'fix': parts.push(t('ack.fix.' + (this.faults[s.target] || 'power'))); break;
        case 'lure': parts.push(t('ack.lure')); break;
        case 'board': parts.push(t('ack.evac')); break;
        case 'follow': parts.push(t('ack.follow', { name: this.human(s.target)?.short })); break;
        case 'status': parts.push(null); break;
      }
    });
    if (!parts.length || parts.includes(null)) return this.statusLine(h);
    return t(`prefix.${h.id}`) + parts.join(t('ack.sep')) + t('ack.end');
  }

  // 按性格回应听不懂的话；危机中除了道谢 / 挨骂，一律是“别废话快下令”
  chatLine(h, kind, said = '') {
    if (this.phase === 'crisis' && this.monsterActive() && kind !== 'thanks' && kind !== 'insult') kind = 'busy';
    const q = said.length > 14 ? said.slice(0, 13) + '…' : said;
    return t(`chat.${kind}.${h.id}`, { q });
  }

  statusLine(h) {
    let s = t('status.base', { room: ROOMS[h.room].name, hp: t(h.hp > 80 ? 'status.hpOk' : h.hp > 45 ? 'status.hpHurt' : 'status.hpBad') });
    if (h.role === 'guard') s += t('status.ammo', { n: h.ammo });
    if (h.items.has('sedative')) s += t('status.sed');
    if (h.suited) s += t('status.suit');
    if (this.monsterIn(h.room)) s += t('status.monster');
    return s + t('ack.end');
  }

  *runOrders(h, steps) {
    for (const s of steps) {
      const ok = yield* this.exec(h, s);
      if (ok === false) break;
    }
  }

  *exec(h, s) {
    switch (s.action) {
      case 'move':
        return yield* this.goRoom(h, s.target);
      case 'reposition':
        h.task = t('task.reposition');
        yield* this.walkToSpot(h, TUNING.humanSpeed);
        return true;
      case 'guard':
        h.task = t('task.guard');
        return true;
      case 'hold':
        h.task = h.role === 'guard' && this.phase === 'crisis' ? t('task.guard') : t('task.standby');
        return true;
      case 'status':
        return true;
      case 'hide': {
        h.task = t('task.findCover');
        const hides = this.layout[h.room].hides;
        const spot = hides.length ? hides.reduce((a, b) => (dist(a, h.pos) < dist(b, h.pos) ? a : b)) : h.pos;
        yield* this.walk(h, spot.x, spot.z, TUNING.humanSpeed);
        h.hidden = true;
        h.anim = 'crouch';
        h.task = t('task.hiding');
        // 保持蹲伏直到新命令
        while (h.hidden) { h.anim = 'crouch'; yield; }
        return true;
      }
      case 'lock': case 'unlock': case 'barricade': {
        const door = this.doorBetween(h.room, s.target);
        if (!door) { this.say(h, t('prob.noDoor', { room: ROOMS[h.room].name, to: ROOMS[s.target].name })); return false; }
        const a = this.anchor(h.room, s.target);
        h.task = t(`task.${s.action}`);
        yield* this.walk(h, a.x, a.z);
        if (door.sealed) return false;
        if (s.action === 'unlock') {
          if (door.barricade > 0) { yield* this.wait(h, h.role === 'engineer' ? 2 : 3.5, 'work'); door.barricade = 0; }
          yield* this.wait(h, 1.0, 'work');
          door.locked = false;
          this.flags.unlocked = true;
          this.emit('door', door);
          yield* this.walkToSpot(h, TUNING.humanSpeed);
          return true;
        }
        if (door.broken) { this.say(h, t('line.doorBroken')); return false; }
        if (!door.locked) {
          yield* this.wait(h, h.role === 'engineer' ? 0.8 : 1.6, 'work');
          if (door.broken) return false;
          door.locked = true;
          this.flags.locked = true;
          this.emit('door', door);
          this.emit('lockSfx', h.room);
        }
        if (s.action === 'barricade' && door.barricade <= 0) {
          h.task = t('task.barricade');
          yield* this.wait(h, h.role === 'engineer' ? 2.5 : 5, 'work');
          if (door.broken) return false;
          door.barricade = TUNING.barricadeHp;
          this.flags.barricaded = true;
          this.emit('door', door);
          this.say(h, t('line.barricaded'));
        }
        // 从门口退开
        yield* this.walkToSpot(h, TUNING.humanSpeed);
        return true;
      }
      case 'pickup': {
        const item = this.items[s.target];
        const p = this.layout[h.room].items[s.target];
        if (!p) return false;
        h.task = t('task.pickup', { item: item.name });
        yield* this.walk(h, p.x, p.z);
        yield* this.wait(h, 1.4, 'work');
        if (item.count <= 0) { this.say(h, t('line.goneItem')); return false; }
        // 教学阶段只是熟悉流程，不消耗库存
        if (this.phase === 'crisis') item.count--;
        if (s.target === 'ammo') {
          h.ammo = TUNING.maxAmmo;
          this.flags.ammo = true;
          this.say(h, t('line.ammoFull'));
        } else {
          h.items.add('sedative');
          this.flags.sedative = true;
          this.say(h, t(h.id === 'li' ? 'line.sedLi' : 'line.sedGot'));
        }
        this.emit('item', s.target, item.count);
        return true;
      }
      case 'sedate': {
        h.task = t('task.ambush');
        const m = this.monster;
        while (!(this.monsterIn(h.room))) {
          if (!h.items.has('sedative')) return false;
          yield;
        }
        if (m.stunT > 0) { h.task = t('task.standby'); this.say(h, t('line.alreadyDown')); return true; }
        h.braveAct = true;
        let ok;
        if (h.role === 'guard') {
          h.task = t('task.dart');
          h.face = angleTo(h.pos, m.pos);
          yield* this.wait(h, 0.8, 'idle');
          ok = Math.random() < 0.85;
        } else {
          h.task = t('task.inject');
          let tt = 0;
          while (this.monsterIn(h.room) && dist(h.pos, m.pos) > 1.4 && tt < 6) {
            h.anim = 'run';
            const dt = yield;
            tt += dt;
            this.stepToward(h, m.pos.x, m.pos.z, 2.8, dt, 1.3);
          }
          if (!this.monsterIn(h.room)) { h.braveAct = false; return false; }
          yield* this.wait(h, 0.5, 'work');
          ok = Math.random() < 0.7;
        }
        h.braveAct = false;
        h.items.delete('sedative');
        if (ok && !m.dead) {
          this.stunMonster(h.id === 'li' ? 24 : 16);
          this.say(h, t(h.role === 'guard' ? 'line.dartHit' : 'line.injectHit'));
        } else {
          this.say(h, t('line.missed'));
        }
        return true;
      }
      case 'seal': {
        const door = this.doorBetween('corridor', 'lab');
        const a = this.anchor('corridor', 'lab');
        h.task = t('task.seal');
        yield* this.walk(h, a.x + 0.9, a.z);
        h.face = angleTo(h.pos, { x: a.x, z: a.z - 1 });
        yield* this.wait(h, h.role === 'engineer' ? 2 : 3, 'work');
        if (this.monster.room === 'lab' && this.monsterActive()) {
          door.sealed = true;
          door.locked = true;
          this.emit('door', door);
          this.emit('sealed');
          this.say(h, t('line.sealOk'));
          this.after(1.8, () => this.end('contain'));
          return true;
        }
        if (this.phase === 'routine' || this.monster.state === 'contained') this.say(h, t('line.sealIdle'));
        else this.say(h, t('line.sealMiss'));
        return false;
      }
      case 'vent': {
        const door = this.doorBetween('hall', 'airlock');
        if (h.room !== 'hall' && h.room !== 'eva') return false;
        const a = this.anchor(h.room, 'airlock');
        h.task = t('task.vent');
        yield* this.walk(h, a.x + 0.9, a.z);
        if (door.broken) { this.say(h, t('line.ventBroken')); return false; }
        if (this.aliveIn('airlock').length) { this.say(h, t('line.ventPeople')); return false; }
        if (!this.monsterIn('airlock')) { this.say(h, t(this.monsterActive() ? 'line.ventMiss' : 'line.ventIdle')); return false; }
        // 先关死内舱门，把它困在气闸里，再泄压
        door.locked = true;
        door.barricade = 0;
        this.emit('door', door);
        this.emit('lockSfx', 'hall');
        this.say(h, t('line.ventSealed'));
        yield* this.wait(h, h.role === 'engineer' ? 2 : 3, 'work');
        if (door.broken || !this.monsterIn('airlock')) { this.say(h, t('line.ventMiss')); return false; }
        const m = this.monster;
        m.state = 'vented';
        m.anim = 'run';
        this.emit('vent');
        this.sys(t('sys.vent'), 'good');
        this.say(h, t('line.ventOk'));
        this.after(2.5, () => this.end('vent'));
        return true;
      }
      case 'suit':
        return yield* this.suitUp(h);
      case 'board': {
        if (h.room !== 'eva') return false;
        const p = this.layout.eva.items.rocket;
        h.task = t('task.board');
        yield* this.walk(h, p.x, p.z);
        h.face = p.face;
        yield* this.wait(h, 1.5, 'work');
        h.aboard = true;
        h.hidden = true;
        h.task = t('task.aboard');
        this.say(h, t('line.boarded'));
        const alive = this.humans.filter((x) => !x.dead);
        this.sys(t('sys.boarded', { n: alive.filter((x) => x.aboard).length, total: alive.length }), 'info');
        return true;
      }
      case 'fix': {
        const f = this.faults[s.target];
        if (!f || h.room !== s.target) return true;
        const sp = this.layout[h.room].faultSpot || h.pos;
        h.task = t('task.fix.' + f);
        if (f === 'cargo') {
          if (!(yield* this.carryCrates(h))) return true;
        } else {
          yield* this.walk(h, sp.x, sp.z);
          if (sp.face != null) h.face = sp.face;
          const sec = { dark: 2, power: 5, camera: 6 }[f];
          yield* this.wait(h, sec, f === 'dark' ? 'inspect' : 'work');
        }
        if (this.faults[h.room] !== f) return true;
        delete this.faults[h.room];
        this.emit('fault', h.room, f);
        const rooms = h.room === 'airlock' ? ['airlock', 'eva'] : [h.room];
        this.sys(t('sys.feedBack', { feeds: rooms.map((r) => `CAM-0${ROOMS[r].cam} ${ROOMS[r].name}`).join(t('list.sep')) }), 'good');
        this.say(h, t('line.fixed.' + f));
        yield* this.walkToSpot(h, TUNING.humanSpeed);
        return true;
      }
      case 'repair': {
        if (h.room !== 'eva') return false;
        const p = this.layout.eva.items.antenna;
        h.task = t('task.repair');
        yield* this.walk(h, p.x, p.z);
        h.face = angleTo(h.pos, this.layout.eva.items.antennaBase);
        if (this.antenna === 'ok') { this.say(h, t('prob.antennaOk')); return true; }
        yield* this.wait(h, h.role === 'engineer' ? 6 : 12, 'work');
        this.antenna = 'ok';
        this.flags.antennaFixed = true;
        this.emit('antenna', 'ok');
        this.sys(t('sys.antennaFixed', { s: this.commDelay }), 'good');
        this.say(h, t('line.repaired'));
        return true;
      }
      case 'lure': {
        h.task = t('task.lure');
        for (let i = 0; i < 6; i++) {
          this.noise(h.room, 2, h.pos, 'lure');
          this.emit('lureSfx', h.room);
          yield* this.wait(h, 1, 'work');
        }
        return true;
      }
      case 'follow': {
        const L = this.human(s.target);
        const label = t('task.follow', { name: L.short });
        h.task = label;
        while (!L.dead) {
          if (L.room !== h.room) {
            yield* this.goRoom(h, L.room);
            h.task = label;
            continue;
          }
          const dt = yield;
          const d = dist(h.pos, L.pos);
          if (d > 1.5) { h.anim = 'walk'; this.stepToward(h, L.pos.x, L.pos.z, (h.suited ? 1.5 : TUNING.humanSpeed) + 0.2, dt, 1.2); }
          else h.anim = 'idle';
        }
        return true;
      }
    }
    return true;
  }

  // ------------------------------------------------------------ 实验体
  stunMonster(sec) {
    const m = this.monster;
    m.stunT = sec;
    m.state = 'stunned';
    m.anim = 'stunned';
    m.target = null;
    m.mode = null;
    this.emit('stunned');
    this.sys(t('sys.stunned', { s: sec }), 'good');
  }

  hurtMonster(dmg, src) {
    const m = this.monster;
    if (m.dead) return;
    m.hp -= dmg;
    m.lastHurt = this.t;
    this.emit('monsterHit', m, dmg);
    if (m.hp <= 0) {
      m.hp = 0;
      m.dead = true;
      m.state = 'dead';
      m.anim = 'dead';
      this.emit('monsterDeath');
      this.sys(t('sys.monsterDead'), 'good');
      this.after(2.2, () => this.end('kill'));
      return;
    }
    if (m.stunT > 0) return;
    if (['idle', 'travel', 'wander', 'bash', 'gate'].includes(m.state) && m.mode !== 'flee' && src.room === m.room && Math.random() < 0.6) {
      m.target = src;
      m.state = 'chase';
    }
  }

  monsterExits(room) { return this.adj[room].filter((e) => !e.door.sealed && !e.door.outer); }

  monsterFlee() {
    const m = this.monster;
    // 受伤后往远离对接舱的方向撤（倾向回到实验舱巢穴）
    const all = this.monsterExits(m.room);
    const opts = all.filter((e) => e.to !== 'exit');
    if (!all.length) return;
    if (!opts.length) opts.push(...all);
    let best = opts[0], bs = -1e9;
    for (const e of opts) {
      const s = -this.visibleHumans(e.to).length * 5 - (!e.door.broken && (e.door.locked || e.door.barricade > 0) ? 2.5 : 0) + this.graphDist(e.to, 'exit') * 1.2 + (e.to === 'lab' ? 1.8 : 0) + rand(0, 1.5);
      if (s > bs) { bs = s; best = e; }
    }
    m.mode = 'flee';
    m.next = best.to;
    m.goal = null;
    m.state = 'travel';
    m.target = null;
    m.fleeCd = 5;
    this.emit('roar', m.room, 'pain');
    const g = this.visibleHumans(m.room).find((h) => h.role === 'guard');
    if (g) this.say(g, t(g.id === 'wang' ? 'line.retreatWang' : 'line.retreatChen'));
  }

  monsterWander() {
    const m = this.monster;
    const s = pick(this.layout[m.room].spots) || { x: 0, z: 0 };
    m.wanderTo = s;
    m.state = 'wander';
  }

  monsterDecide() {
    const m = this.monster;
    let goal = null, rush = false;
    if (m.followRoom && this.t - m.followT < 5 && Math.random() < 0.75) { goal = m.followRoom; rush = true; }
    m.followRoom = null;
    if (!goal && m.goal && m.goal !== m.room && Math.random() < 0.8) { goal = m.goal; rush = m.rush; }
    if (!goal) {
      if (m.room === 'exit') { m.state = 'gate'; m.bashCd = 0.6; m.goal = 'exit'; return; }
      const smell = this.monsterExits(m.room).filter((e) => this.visibleHumans(e.to).length);
      if (smell.length && Math.random() < 0.45) { goal = pick(smell).to; rush = true; }
      else if (Math.random() < 0.65) goal = 'exit';
      else {
        const all = this.monsterExits(m.room);
        const opts = all.filter((e) => e.to !== m.prev);
        goal = pick(opts.length ? opts : all).to;
      }
    }
    if (goal === m.room) { this.monsterWander(); return; }
    const path = this.monsterPath(m.room, goal);
    if (!path || !path.length) { this.monsterWander(); return; }
    m.goal = goal;
    m.rush = rush;
    m.next = path[0];
    m.state = 'travel';
  }

  monsterHearNoise() {
    const m = this.monster;
    let best = null;
    for (const n of this.noises) {
      if (n.t <= m.lastNoise || n.kind === 'bash') continue;
      const d = this.graphDist(m.room, n.room);
      if (d > n.hops) continue;
      if (!best || n.t > best.t) best = n;
    }
    for (const n of this.noises) if (n.t > m.lastNoise) m.lastNoise = n.t;
    return best;
  }

  updateMonster(dt) {
    const m = this.monster;
    if (m.dead) return;
    m.swing = Math.max(0, m.swing - dt);
    if (m.state === 'vented') {
      // 被气流卷向外舱门
      const a = this.anchor('airlock', 'eva');
      this.stepToward(m, a.x, a.z, 6, dt);
      return;
    }
    if (m.state === 'contained') {
      m.anim = 'contained';
      const restless = this.phase === 'crisis' && this.ct > 2;
      m.bang = restless && Math.sin(this.t * 2.3) > 0.2 ? 1 : 0;
      if (m.bang && !m.wasBang) this.emit('tankBang');
      m.wasBang = m.bang;
      return;
    }
    if (m.stunT > 0) {
      m.stunT -= dt;
      m.anim = 'stunned';
      if (m.stunT <= 0) {
        m.stunT = 0;
        m.state = 'idle';
        m.linger = 0.6;
        this.emit('roar', m.room);
        this.sys(t('sys.wake'), 'alert');
      }
      return;
    }
    m.fleeCd = Math.max(0, m.fleeCd - dt);
    // 自愈
    if (this.t - m.lastHurt > 6) m.hp = Math.min(m.maxHp, m.hp + (m.state === 'rest' ? 1.6 : 0.5) * dt);

    const vis = this.visibleHumans(m.room);
    // 搜出躲藏者
    if (!vis.length) {
      for (const h of this.aliveIn(m.room)) {
        if (h.hidden && Math.random() < 0.08 * dt) {
          h.hidden = false;
          if (h.anim === 'crouch') h.anim = 'idle';
          h.fear = Math.max(h.fear, 70);
          this.say(h, t('line.found'));
        }
      }
    }

    // 低血量撤退
    if (m.mode !== 'flee' && m.state !== 'rest' && m.hp < m.maxHp * 0.42 && m.fleeCd <= 0) this.monsterFlee();

    // 听到动静
    // 撞门撞到一半也会被别处的声音引走
    if (['idle', 'travel', 'wander', 'gate', 'bash'].includes(m.state) && m.mode !== 'flee' && !vis.length) {
      const n = this.monsterHearNoise();
      if (n) {
        let ok = false;
        if (n.room === m.room) { m.wanderTo = n.pos; m.state = 'wander'; m.investigateT = this.investigateTime(m.room); ok = true; }
        else {
          const path = this.monsterPath(m.room, n.room);
          if (path && path.length) { m.goal = n.room; m.rush = true; m.next = path[0]; m.state = 'travel'; m.investigate = { room: n.room, pos: n.pos }; ok = true; }
        }
        if (ok && (n.kind === 'broadcast' || n.kind === 'lure')) {
          n.heard = true;
          if (this.t - (this.calloutT.lured || 0) > 5) { this.calloutT.lured = this.t; this.sys(t('sys.lured', { room: ROOMS[n.room].name }), 'good'); }
        }
      }
    }

    // 发现人员
    if (vis.length && m.mode !== 'flee' && ['idle', 'travel', 'wander', 'bash', 'gate'].includes(m.state)) {
      m.target = vis.reduce((a, b) => (dist(a.pos, m.pos) < dist(b.pos, m.pos) ? a : b));
      m.state = 'chase';
      if (this.t - (this.calloutT.roar || 0) > 4) { this.calloutT.roar = this.t; this.emit('roar', m.room); }
    }

    switch (m.state) {
      case 'idle':
        m.anim = 'sniff';
        m.linger -= dt;
        if (m.linger <= 0) this.monsterDecide();
        break;
      case 'wander': {
        m.anim = 'walk';
        const d = this.stepToward(m, m.wanderTo.x, m.wanderTo.z, TUNING.monsterWalk, dt);
        if (d < 0.05) { m.state = 'idle'; m.linger = m.investigateT > 0 ? m.investigateT : rand(1.5, 3.2); m.investigateT = 0; m.goal = null; }
        break;
      }
      case 'travel': {
        const a = this.anchor(m.room, m.next);
        const flee = m.mode === 'flee';
        const spd = flee ? TUNING.monsterFlee : m.rush ? TUNING.monsterRush : TUNING.monsterWalk;
        m.anim = spd > 1.6 ? 'run' : 'walk';
        const d = this.stepToward(m, a.x, a.z, spd, dt);
        if (d < 0.05) {
          const door = this.doorBetween(m.room, m.next);
          if (door.sealed || door.outer) { m.state = 'idle'; m.linger = 1; m.mode = null; break; }
          if (!door.broken && (door.locked || door.barricade > 0)) {
            m.state = 'bash';
            m.bashCd = 0.3;
            const other = this.aliveIn(m.next);
            if (other.length && this.t - (this.calloutT.bash || 0) > 8) {
              this.calloutT.bash = this.t;
              this.after(0.6, () => this.say(other[0], t('line.bashing')));
            }
            break;
          }
          this.monsterPass(m.next);
        }
        break;
      }
      case 'bash': {
        const door = this.doorBetween(m.room, m.next);
        m.anim = 'bash';
        if (door.broken || (!door.locked && door.barricade <= 0)) { m.state = 'travel'; break; }
        m.bashCd -= dt;
        if (m.bashCd <= 0) {
          m.bashCd = 0.9;
          const dmg = TUNING.doorDmg;
          if (door.barricade > 0) door.barricade = Math.max(0, door.barricade - dmg);
          else door.hp -= dmg;
          this.emit('bash', door, m.room);
          this.noise(m.room, 1, m.pos, 'bash');
          if (door.hp <= 0) {
            door.broken = true;
            door.locked = false;
            door.barricade = 0;
            this.emit('doorBroken', door);
            this.sys(t('sys.doorBroken', { a: ROOMS[door.a].name, b: ROOMS[door.b].name }), 'alert');
          }
        }
        break;
      }
      case 'chase': {
        const tg = m.target;
        if (!tg || tg.dead || tg.room !== m.room || tg.hidden) {
          if (tg && !tg.dead && tg.room !== m.room) { m.followRoom = tg.room; m.followT = this.t; }
          m.target = null; m.state = 'idle'; m.linger = 0.6;
          break;
        }
        m.anim = 'run';
        const d = this.stepToward(m, tg.pos.x, tg.pos.z, TUNING.monsterRush, dt, 1.05);
        if (d <= 1.1) { m.state = 'attack'; m.atkCd = 0.6; }
        break;
      }
      case 'attack': {
        const tg = m.target;
        if (!tg || tg.dead || tg.room !== m.room || tg.hidden) { m.state = 'idle'; m.linger = 0.5; m.target = null; break; }
        m.face = angleTo(m.pos, tg.pos);
        m.anim = 'attack';
        if (dist(m.pos, tg.pos) > 1.7) { m.state = 'chase'; break; }
        m.atkCd -= dt;
        if (m.atkCd <= 0) {
          m.atkCd = 1.8;
          m.swing = 0.45;
          this.emit('swipe', m.room);
          this.hurtHuman(tg, tg.role === 'guard' ? 16 : 22);
        }
        break;
      }
      case 'rest': {
        m.anim = 'sniff';
        if (vis.length) {
          if (m.hp > m.maxHp * 0.45 || m.fleeCd > 0) { m.target = vis[0]; m.state = 'chase'; }
          else this.monsterFlee();
          break;
        }
        if (m.hp >= m.maxHp * 0.65) { m.state = 'idle'; m.linger = 0.5; this.emit('roar', m.room); }
        break;
      }
      case 'gate': {
        const g = this.layout.exit.gate;
        const d = this.stepToward(m, g.x, g.z, TUNING.monsterWalk, dt);
        if (d < 0.05) {
          m.face = 0;
          m.anim = 'bash';
          m.bashCd -= dt;
          if (m.bashCd <= 0) {
            m.bashCd = 0.9;
            this.gate.hp -= TUNING.gateDmg;
            this.emit('gateBash');
            this.noise('exit', 1, m.pos, 'bash');
            if (!this.gate.warned && this.gate.hp < this.gate.max * 0.5) {
              this.gate.warned = true;
              this.sys(t('sys.gateHalf'), 'alert');
            }
            if (this.gate.hp <= 0) { this.gate.hp = 0; this.emit('gateBroken'); this.after(1.5, () => this.end('escape')); m.state = 'escaped'; }
          }
        } else m.anim = 'walk';
        break;
      }
    }
  }

  // 被声音引到某个舱段后搜寻多久（秒）：实验舱是它的老窝，会在收容舱边徘徊更久
  investigateTime(room) { return room === 'lab' ? 14 : 8; }

  monsterPass(next) {
    const m = this.monster;
    this.transfer(m, next);
    m.enteredAt = this.t;
    if (m.mode === 'flee') { m.mode = null; m.state = 'rest'; }
    else { m.state = 'idle'; m.linger = m.rush ? rand(0.4, 1.0) : rand(1.4, 3.0); }
    // 循着声音来的：走到声源处搜寻一阵，不会马上离开
    if (m.investigate && m.investigate.room === next && m.state === 'idle') {
      m.wanderTo = m.investigate.pos;
      m.state = 'wander';
      m.investigateT = this.investigateTime(next);
      m.goal = null;
    }
    m.investigate = null;
    if (next === 'exit') this.sys(t('sys.atDock'), 'alert');
    if (next === 'airlock') this.sys(t('sys.inAirlock'), 'hint');
    if (next === 'lab') this.sys(t('sys.inLab'), 'hint');
    const vis = this.visibleHumans(next);
    if (vis.length) {
      const who = vis.find((h) => h.role === 'guard') || vis[0];
      this.say(who, t(`enter.${who.id}`));
    }
  }

  // ------------------------------------------------------------ 给解析器的上下文
  contextFor(roomId) {
    const m = this.monster;
    let mDesc;
    if (m.dead) mDesc = t('ctx.mDead');
    else if (m.state === 'vented') mDesc = t('ctx.mVented');
    else if (m.state === 'contained') mDesc = t(this.phase === 'routine' ? 'ctx.mCalm' : 'ctx.mContained');
    else mDesc = `${ROOMS[m.room].name}(${m.room})${m.stunT > 0 ? t('ctx.mStunned') : ''}${m.room === roomId ? t('ctx.mHere') : ''}`;
    return {
      room: roomId,
      roomName: ROOMS[roomId].name,
      doors: this.adj[roomId].map((e) => ({ to: e.to, name: ROOMS[e.to].name, side: this.doorSide(e.door, roomId), sideName: t('side.' + this.doorSide(e.door, roomId)), state: this.doorState(e.door) })),
      people: this.aliveIn(roomId).map((h) => ({
        id: h.id, name: h.name, short: h.short, role: h.role, roleName: h.roleName, gender: h.gender,
        hp: Math.round(h.hp), ammo: h.ammo, items: [...h.items].map((k) => ITEMS[k].name), suited: h.suited,
        task: h.task, fear: Math.round(h.fear), persona: h.persona,
      })),
      elsewhere: this.humans.filter((h) => !h.dead && h.room !== roomId).map((h) => `${h.short}@${ROOMS[h.room].name}`),
      monster: mDesc,
      monsterRoom: m.room,
      antenna: this.antenna,
      fault: this.faults[roomId] || null,
      phase: this.phase,
    };
  }
}

