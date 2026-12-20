// 例行值班：一开始一切正常。宇航员们陆续向地面报告今天要做的事，玩家安排他们去做；
// 大家各忙各的时候，生物实验舱出了问题——危机就从这里开始。没有单独的教学关。
import { t } from './i18n.js';
import { TUNING } from './config.js';

// 值班事项：after = 前置事项（完成后才会有人提起），delay = 提起前的间隔
// ask：[延迟秒, 'sys' | 人员 id, 文本 key, 日志级别]；done：完成条件；reply：完成时谁说什么
const DUTIES = [
  {
    // 指令长在指挥舱请求通讯检查：教玩家切摄像头、对画面里的人说话
    id: 'comms', delay: 0.5,
    ask: [[0, 'sys', 'shift.s1', 'good'], [1.5, 'sys', 'shift.s2'], [3, 'wang', 'duty.comms.ask'], [6, 'sys', 'shift.roles']],
    done: (w) => w.flags.talked.security,
    reply: ['wang', 'duty.comms.done'],
  },
  // 通讯检查之后，四个人各自报告一件事，可以同时派出去，大家各忙各的
  {
    // 实验舱的灯是李博士为 S-07 调暗的，只有她能调回来
    id: 'lights', after: 'comms', delay: 2,
    ask: [[0, 'li', 'duty.lights.ask'], [3.5, 'sys', 'shift.faults']],
    done: (w) => !w.faults.lab,
  },
  {
    // 对接舱镜头被货箱挡住：安全员去搬
    id: 'cargo', after: 'comms', delay: 4,
    ask: [[0, 'chen', 'duty.cargo.ask'], [3, 'sys', 'shift.follow']],
    done: (w) => !w.faults.exit,
  },
  {
    // 指挥舱舱门密封测试：老王就在指挥舱，教锁门 / 加固 / 开门
    id: 'hatch', after: 'comms', delay: 6, reset: ['locked', 'barricaded', 'unlocked'],
    ask: [[0, 'wang', 'duty.hatch.ask'], [3.5, 'sys', 'shift.hatch']],
    done: (w) => w.flags.locked && w.flags.barricaded && w.flags.unlocked,
    reply: ['wang', 'duty.hatch.done'],
  },
  {
    // 天线偏移，工程师出舱：教宇航服 / 气闸 / 舱外；路过气闸舱时顺手接好那里的摄像头
    id: 'antenna', after: 'comms', delay: 8, reset: ['antennaFixed'],
    start: (w) => w.damageAntenna('drift'),
    ask: [[1.5, 'zhao', 'duty.antenna.ask'], [5, 'sys', 'shift.eva']],
    done: (w) => w.flags.antennaFixed && !w.humans.some((h) => !h.dead && (h.room === 'eva' || h.suited)),
    reply: ['zhao', 'duty.antenna.done'],
  },
];

const SHIFT_LIMIT = 120; // 不管做没做完，值班开始 2 分钟后事故一定会发生

export class Shift {
  constructor(world) {
    this.w = world;
    this.st = Object.fromEntries(DUTIES.map((d) => [d.id, { shown: false, done: false, since: 0, hinted: false, queued: false }]));
    this.incident = false;
    this.queue(DUTIES[0]);
  }

  play(lines) {
    const w = this.w;
    for (const [d, who, key, lv] of lines || []) {
      w.after(d, () => {
        if (this.incident && who === 'sys' && lv !== 'alert') return;
        if (who === 'sys') w.sys(t(key), lv || 'info');
        else w.say(w.human(who), t(key));
      });
    }
  }

  queue(d) {
    const s = this.st[d.id];
    s.queued = true;
    this.w.after(d.delay, () => {
      if (this.incident) return;
      for (const k of d.reset || []) this.w.flags[k] = false;
      d.start?.(this.w);
      s.shown = true;
      s.since = this.w.t;
      this.play(d.ask);
      this.w.emit('objectives');
    });
  }

  get total() { return DUTIES.length; }
  get doneCount() { return DUTIES.filter((d) => this.st[d.id].done).length; }

  update() {
    const w = this.w;
    if (this.incident) return;
    let changed = false;
    for (const d of DUTIES) {
      const s = this.st[d.id];
      if (!s.queued && (!d.after || this.st[d.after].done)) this.queue(d);
      if (!s.shown || s.done) continue;
      if (d.done(w)) {
        s.done = true;
        changed = true;
        w.sys(t('shift.logged', { item: t(`duty.${d.id}.text`) }), 'good');
        d.onDone?.(w);
        if (d.reply) this.play([[1.2, ...d.reply]]);
      } else if (!s.hinted && w.t - s.since > 45) {
        s.hinted = true;
        w.sys(t('shift.hint', { ex: t(`duty.${d.id}.ex`) }), 'hint');
      }
    }
    if (changed) w.emit('objectives');
    if (this.doneCount === this.total || w.t > SHIFT_LIMIT) this.startIncident(this.doneCount === this.total ? 4 : 0);
  }

  // 生物实验舱出事：李博士（或者别人）先发现读数异常，然后全站警报
  startIncident(delay) {
    const w = this.w;
    this.incident = true;
    w.after(delay, () => {
      const li = w.human('li');
      if (this.doneCount === this.total) w.sys(t('shift.allDone'), 'good');
      w.after(2.5, () => w.say(li, t(li.room === 'lab' ? 'incident.liLab' : 'incident.liAway')));
      w.after(6, () => w.startCrisis());
    });
    w.emit('objectives');
  }
}

// 右侧面板内容
export function objectivesView(w) {
  const S = w.shift;
  if (w.phase === 'routine' && S) {
    const lines = DUTIES.filter((d) => S.st[d.id].shown).map((d) => ({ text: t(`duty.${d.id}.text`), done: S.st[d.id].done }));
    const cur = DUTIES.find((d) => S.st[d.id].shown && !S.st[d.id].done);
    return {
      title: t('obj.shift', { done: S.doneCount, total: S.total }),
      lines: lines.length ? lines : [{ text: t('shift.standby'), done: false }],
      example: cur && !S.incident ? t(`duty.${cur.id}.ex`) : null,
    };
  }
  const m = w.monster;
  const lines = [];
  if (m.state === 'contained' && !m.dead) lines.push({ text: t('obj.prepare'), done: false, main: true });
  lines.push({ text: t('obj.hold'), done: w.result === 'rescue', main: true });
  lines.push({ text: t('obj.seal'), done: w.result === 'contain' });
  lines.push({ text: t('obj.vent'), done: w.result === 'vent' });
  lines.push({ text: t('obj.kill'), done: w.result === 'kill' });
  const fuel = w.rocket.fuel;
  lines.push({ text: fuel < 1 ? t('obj.launchFuel', { p: Math.floor(fuel * 100) }) : t('obj.launch'), done: w.result === 'launch' });
  if (w.antenna !== 'ok') lines.push({ text: t('obj.antenna', { s: TUNING.commDelay[w.antenna] }), done: false, warn: true });
  return { title: t('obj.crisis'), lines };
}
