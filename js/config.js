// 空间站布局、人员与数值配置
// 舱段坐标：每个舱段以自身中心为原点，x 向东，z 向南（平面图中 y 向下），单位：米
import { t } from './i18n.js';

export const ROOM_ORDER = ['lab', 'corridor', 'storage', 'security', 'hall', 'exit', 'airlock', 'eva'];

const R = (id, cam, en, w, d, h, camPos, camLook, map, extra = {}) => ({ id, cam, name: t('room.' + id), en, w, d, h, camPos, camLook, map, ...extra });

export const ROOMS = {
  lab: R('lab', 1, 'BIO LAB', 10, 8, 3.2, [4.65, 2.95, -3.65], [-1.6, 0.3, 1.6], [0, 0]),
  corridor: R('corridor', 2, 'MAIN CORRIDOR', 18, 4, 3.0, [-8.6, 2.75, 1.65], [4, 0.5, -1.1], [0, 9]),
  storage: R('storage', 3, 'SUPPLY MODULE', 7, 7, 3.0, [-3.15, 2.75, -3.15], [1.2, 0.2, 1.3], [11, 0]),
  security: R('security', 4, 'COMMAND MODULE', 8, 7, 3.0, [3.65, 2.75, -3.15], [-1.3, 0.2, 1.3], [19, 0]),
  hall: R('hall', 5, 'CENTRAL NODE', 10, 9, 3.6, [4.65, 3.35, -4.15], [-1.5, 0.2, 1.6], [19, 8]),
  exit: R('exit', 6, 'DOCKING PORT', 8, 7, 3.4, [-3.65, 3.15, -3.15], [0.7, 0.9, 2.3], [20, 18]),
  airlock: R('airlock', 7, 'AIRLOCK', 6, 5, 3.0, [-2.65, 2.75, -2.15], [1.0, 0.3, 1.1], [30, 10]),
  eva: R('eva', 8, 'SURFACE / PAD', 10, 6, 6, [4.6, 4.0, -1.8], [-3.0, 0.6, 2.4], [30, 16], { exterior: true }),
};

// 舱门：at[room] = [墙面(N/S/E/W), 沿墙偏移]；outer = 气闸外舱门（只有穿宇航服的人能通过，S-07 过不去）
// 布局：节点舱是枢纽（像国际空间站的 Unity 节点），连着指挥舱、对接舱和气闸舱；
// 实验舱在最西端、只通主通道（隔离闸门所在）。主通道 ↔ 节点舱 之外，还有 补给舱 → 指挥舱 这条北侧环线，
// 船员可以绕开 S-07 所在的舱段。
export const DOORS = [
  { id: 'lab-corridor', a: 'lab', b: 'corridor', at: { lab: ['S', 0], corridor: ['N', -4] } },
  { id: 'corridor-storage', a: 'corridor', b: 'storage', at: { corridor: ['N', 5.5], storage: ['S', 0] } },
  { id: 'corridor-hall', a: 'corridor', b: 'hall', at: { corridor: ['E', 0], hall: ['W', -1.5] } },
  { id: 'storage-security', a: 'storage', b: 'security', at: { storage: ['E', 0], security: ['W', 0] } },
  { id: 'security-hall', a: 'security', b: 'hall', at: { security: ['S', 0], hall: ['N', -1] } },
  { id: 'hall-exit', a: 'hall', b: 'exit', at: { hall: ['S', 0], exit: ['N', 0] } },
  { id: 'hall-airlock', a: 'hall', b: 'airlock', at: { hall: ['E', 0], airlock: ['W', 0] } },
  { id: 'airlock-eva', a: 'airlock', b: 'eva', at: { airlock: ['S', 0], eva: ['N', -2] }, outer: true },
];

// gender：决定语音播报用男声还是女声（老王、小陈、赵工是男性，李博士是女性）
// home：每个人自己的岗位所在舱段（指令长在指挥舱、安全员在节点舱值守、科学家在实验舱、工程师在补给舱的工作台）
export const NPCS = [
  {
    id: 'wang', home: 'security', role: 'guard', gender: 'm', brave: 0.5, voicePitch: 0.85, color: '#7fb0ff',
    style: { top: 0x1d2a44, pants: 0x161c2a, helmet: 0x0d1118, hair: 0x222222 },
  },
  {
    id: 'chen', home: 'hall', role: 'guard', gender: 'm', brave: 1.3, voicePitch: 1.1, color: '#8ee6ff',
    style: { top: 0x34507a, pants: 0x1c2433, cap: 0x203048, hair: 0x111111 },
  },
  {
    id: 'li', home: 'lab', role: 'scientist', gender: 'f', brave: 0.95, voicePitch: 1.1, color: '#ffffff',
    style: { top: 0xe8e8e2, pants: 0x3a3a44, hair: 0x15100c, coat: true },
  },
  {
    id: 'zhao', home: 'storage', role: 'engineer', gender: 'm', brave: 0.8, voicePitch: 0.95, color: '#ffb347',
    style: { top: 0x5a5e66, vest: 0xff7a1a, pants: 0x2b3340, hardhat: 0xf2c200, hair: 0x2a2018 },
  },
];

// 开局时的画面故障（例行值班才有）：熄灯 / 断电 / 镜头被货箱挡住 / 摄像头线路断开
// 每种故障只有特定职责的人能处理；舱外摄像头和气闸舱共用一个接线盒
export const START_FAULTS = { lab: 'dark', exit: 'cargo', airlock: 'camera' };
export const FAULT_FIXER = { dark: ['scientist'], power: ['engineer'], cargo: ['guard'], camera: ['engineer'] };
export const FAULT_KIND = { light: ['dark', 'power'], camera: ['camera'], cargo: ['cargo'] };

export const ITEMS = {
  sedative: { name: t('item.sedative'), room: 'storage', count: 2 },
  ammo: { name: t('item.ammo'), room: 'security', count: 2 },
};

// 别名不分界面语言，三种语言都能识别（英文别名一律小写，匹配时按单词边界）
export const ROOM_ALIASES = {
  lab: ['生物实验舱', '实验舱', '培养室', '实验室', '收容舱', '培养舱', 'bio lab', 'biolab', 'lab', 'laboratory', '生物実験モジュール', '実験モジュール', '実験室', 'ラボ', '研究室'],
  corridor: ['主通道', '通道', '走廊', '过道', '主走廊', 'main corridor', 'corridor', 'hallway', 'passage', 'メイン通路', '通路', '廊下'],
  storage: ['补给舱', '补给', '储藏室', '仓库', '储物舱', '物资舱', 'supply module', 'supply', 'supplies', 'storage', 'store room', '補給モジュール', '補給庫', '補給', '倉庫'],
  security: ['指挥舱', '指挥室', '控制舱', '安保室', '驾驶舱', 'command module', 'command', 'bridge', 'control room', '司令モジュール', '司令室', '指令室', '司令部', 'ブリッジ'],
  hall: ['节点舱', '中央节点', '节点', '中央大厅', '大厅', 'central node', 'node', 'hub', 'hall', '中央ノード', 'ノード', 'ハブ'],
  exit: ['对接舱', '对接口', '对接舱口', '返回舱', '对接', 'docking port', 'docking bay', 'dock', 'capsule', 'ドッキングポート', 'ドッキング', 'ドック', '帰還カプセル', 'カプセル'],
  airlock: ['气闸舱', '气闸', '气密舱', '过渡舱', 'airlock', 'air lock', 'エアロック'],
  eva: ['舱外', '月面', '外面', '发射台', '外部', 'outside', 'exterior', 'surface', 'launch pad', 'the pad', 'outer hull', '船外', '月面上', '発射台', '外部'],
};

export const NPC_ALIASES = {
  wang: ['王建国', '王队长', '指令长', '王队', '老王', '队长', '王', 'jack harlan', 'commander harlan', 'harlan', 'commander', 'captain', 'jack', '黒田隊長', '黒田', 'くろだ', '隊長', '指令長', 'リーダー'],
  chen: ['陈宇', '小陈', '陈', 'tommy reed', 'officer reed', 'reed', 'tommy', '森拓海', '森くん', '森', 'もり'],
  li: ['李文静', '李博士', '博士', '李', 'elaine ward', 'dr. ward', 'dr ward', 'ward', 'elaine', 'doctor', '椎名博士', '椎名', 'しいな'],
  zhao: ['赵磊', '赵工', '工程师', '老赵', '赵', 'sal moreno', 'moreno', 'sal', 'engineer', '大崎さん', '大崎', 'おおさき', 'エンジニア', '技師'],
};

export const TUNING = {
  rescueTime: 180,       // 危机开始后，救援着陆器抵达（秒）：1 分钟准备 + 破舱后坚守 2 分钟
  rocketReady: 140,      // 危机开始后，发射台上的上升器燃料加注完成（秒）：比救援早 40 秒
  breakoutTime: 60,      // 危机开始后，实验体破舱（准备时间 1 分钟）
  commDelay: { ok: 2.5, drift: 4.5, damaged: 7 }, // 地面 ↔ 空间站 上行延迟（秒）
  antennaHitTime: 110,   // 危机开始后，微流星体撞击天线
  doorHp: 90,
  barricadeHp: 140,
  gateHp: 160,
  gateDmg: 4.5,
  doorDmg: 6,
  monsterHp: 140,
  monsterWalk: 1.05,
  monsterRush: 1.9,
  monsterFlee: 2.4,
  humanSpeed: 2.2,
  humanFlee: 3.0,
  maxAmmo: 18,
  fireInterval: 0.7,
  hitChance: 0.75,
  suitTime: 5,           // 穿宇航服（工程师更快）
  unsuitTime: 4,
  cycleTime: 2,          // 气闸泄压 / 复压
};
