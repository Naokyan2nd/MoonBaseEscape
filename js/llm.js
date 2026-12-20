// 指令解析：WebLLM（浏览器内本地模型）/ 本机 OpenAI 兼容服务（Ollama、LM Studio…）/ 关键词后备
import { ruleParse } from './parser.js';
import { ROOM_ORDER, ROOM_ALIASES, NPC_ALIASES } from './config.js';
import { LANG, t } from './i18n.js';

const WEBLLM_URL = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.85/+esm';

export const MODELS = [
  { key: 'Qwen2.5-1.5B-Instruct', label: t('model.q15') },
  { key: 'Qwen2.5-3B-Instruct', label: t('model.q3') },
  { key: 'Qwen3-1.7B', label: t('model.q3_17'), qwen3: true },
  { key: 'Qwen3-4B', label: t('model.q3_4'), qwen3: true },
  { key: 'Qwen2.5-0.5B-Instruct', label: t('model.q05') },
];

const ACTIONS = ['move', 'attack', 'hold', 'hide', 'lock', 'unlock', 'barricade', 'pickup', 'sedate', 'seal', 'vent', 'suit', 'repair', 'lure', 'follow', 'evac', 'status'];
const TARGETS = [...ROOM_ORDER, 'sedative', 'ammo', 'antenna', 'light', 'camera', 'cargo', 'wang', 'chen', 'li', 'zhao', 'all', 'none'];

const ACTION_SYNONYMS = {
  go: 'move', goto: 'move', walk: 'move', run: 'move', retreat: 'move', flee: 'move', 前往: 'move', 移动: 'move',
  shoot: 'attack', fire: 'attack', guard: 'attack', defend: 'attack', fight: 'attack', 攻击: 'attack', 防守: 'attack',
  wait: 'hold', stay: 'hold', stop: 'hold', idle: 'hold', 待命: 'hold',
  close: 'lock', 锁门: 'lock', open: 'unlock', block: 'barricade', reinforce: 'barricade', take: 'pickup', get: 'pickup', grab: 'pickup',
  tranquilize: 'sedate', inject: 'sedate', contain: 'seal', noise: 'lure', report: 'status', answer: 'status', reply: 'status', none: 'status',
  fix: 'repair', eva: 'repair', spacesuit: 'suit', depressurize: 'vent', space: 'vent', evacuate: 'evac', board: 'evac', launch: 'evac', rocket: 'evac', escape: 'evac',
};


// 每种语言一套系统提示词 + 示例；字段名和枚举值保持英文
const PROMPTS = {
  zh: {
    system: `你是月面静海基地上的空间站“静海站”的通讯解析器。玩家是地面控制中心的通讯员，通过有延迟的无线电给站内某个舱段的宇航员下命令。
你要把玩家的话拆成每个人要做的动作，并替被点名的人各写一句口语回复（中文）。

动作 action 与目标 target：
move 去某舱段（target=舱段id）
attack 安全员去某舱段守住、开枪（target=舱段id；原地守用 none）
hold 原地待命（none）
hide 躲起来（none）
lock 锁舱门（target=这扇门通往的舱段id；all=所有门）
unlock 打开舱门（target 同上）
barricade 锁门并加固封死（target 同上）
pickup 拿东西（sedative=镇静剂；ammo=弹药）
sedate 用镇静剂对付 S-07（target=去哪个舱段埋伏，或 none）
seal 启动隔离闸门，把 S-07 关回生物实验舱（只有 li 和 zhao 能做）
vent 关闭气闸内舱门并排空气闸，把气闸里的 S-07 抛进太空（只有 li 和 zhao 能做）
suit 去气闸舱穿宇航服（none）
evac 穿宇航服出舱，登上月面发射台的上升器撤离（none；全员撤离用 npc=all）
repair 修理/排除故障：出舱修通讯天线（antenna）；某舱段的照明、断路器、摄像头线路、挡住镜头的货箱（target=该舱段id；不知道在哪就用 light / camera / cargo）
lure 制造噪音把 S-07 引过来（target=去哪个舱段引，或 none）
follow 跟着某人（target=人员id）
status 只说话、回答问题，不行动（none）

舱段id：lab=生物实验舱 corridor=主通道 storage=补给舱 security=指挥舱 hall=节点舱 exit=对接舱 airlock=气闸舱 eva=月面（舱外、发射台）

要求：
1. 每条 order 先在 quote 里原样抄写玩家对应的那一小段话，再填 npc、action、target。
2. 只能给“本舱段人员”下命令。玩家没点名，就是给所有人（npc=all）。
3. 玩家只是提问或聊天，就只用 status，并在回复里回答。
4. 不要编造玩家没说的动作。
5. 回复是角色本人说的话：口语，12 字以内，符合性格和性别（男性角色用男性口吻），称玩家为“地面”。
6. 玩家说外语、胡言乱语、骂人、开玩笑或闲聊时：用 status，不要假装听懂；角色照自己的性格回应（困惑、吐槽、追问、催促都行），回复始终用中文。只输出 JSON。`,
    labels: { room: '舱段', doors: '舱门', people: '本舱段人员', monster: 'S-07 位置', says: '玩家说', hp: '生命', ammo: '弹药', carry: '携带', suit: '穿着宇航服', afraid: '非常害怕', sep: '；', q: ['「', '」'], m: '（男）', f: '（女）' },
    shots: [
      {
        user: `舱段：指挥舱(security)
舱门：W→补给舱(storage)[开着]；S→节点舱(hall)[开着]
本舱段人员：
- wang 老王 指令长（男）｜生命100 弹药18｜老兵，话少果断
- chen 小陈 安全员（男）｜生命100 弹药18｜新人，紧张结巴
- li 李博士 首席科学家（女）｜生命100｜冷静理性
- zhao 赵工 系统工程师（男）｜生命100｜务实，爱抱怨
S-07 位置：主通道(corridor)
玩家说：「老王小陈去节点舱守着，李博士去拿镇静剂」`,
        assistant: { orders: [
          { quote: '老王小陈去节点舱守着', npc: 'wang', action: 'attack', target: 'hall' },
          { quote: '老王小陈去节点舱守着', npc: 'chen', action: 'attack', target: 'hall' },
          { quote: '李博士去拿镇静剂', npc: 'li', action: 'pickup', target: 'sedative' },
        ], replies: [{ npc: 'wang', text: '收到，地面。小陈跟我走！' }, { npc: 'chen', text: '是、是！' }, { npc: 'li', text: '我这就去补给舱。' }] },
      },
      {
        user: `舱段：节点舱(hall)
舱门：W→主通道(corridor)[开着]；N→指挥舱(security)[开着]；S→对接舱(exit)[开着]
本舱段人员：
- zhao 赵工 系统工程师（男）｜生命100｜务实，爱抱怨
S-07 位置：主通道(corridor)
玩家说：「把通往主通道的门加固，然后躲起来」`,
        assistant: { orders: [
          { quote: '把通往主通道的门加固', npc: 'zhao', action: 'barricade', target: 'corridor' },
          { quote: '然后躲起来', npc: 'zhao', action: 'hide', target: 'none' },
        ], replies: [{ npc: 'zhao', text: '交给我，马上封死！' }] },
      },
      {
        user: `舱段：指挥舱(security)
舱门：W→补给舱(storage)[开着]；S→节点舱(hall)[已上锁]
本舱段人员：
- wang 老王 指令长（男）｜生命100 弹药18｜老兵，话少果断
- li 李博士 首席科学家（女）｜生命100｜冷静理性
S-07 位置：节点舱(hall)
玩家说：「它到底怕什么？」`,
        assistant: { orders: [{ quote: '它到底怕什么', npc: 'all', action: 'status', target: 'none' }], replies: [{ npc: 'li', text: '镇静剂能放倒它。' }] },
      },
      {
        user: `舱段：节点舱(hall)
舱门：W→主通道(corridor)[开着]；N→指挥舱(security)[开着]；S→对接舱(exit)[开着]；E→气闸舱(airlock)[开着]
本舱段人员：
- zhao 赵工 系统工程师（男）｜生命90｜务实，爱抱怨
- chen 小陈 安全员（男）｜生命70 弹药9｜新人，紧张结巴
S-07 位置：气闸舱(airlock)
玩家说：「赵工马上排空气闸！小陈掩护他」`,
        assistant: { orders: [
          { quote: '赵工马上排空气闸', npc: 'zhao', action: 'vent', target: 'none' },
          { quote: '小陈掩护他', npc: 'chen', action: 'attack', target: 'none' },
        ], replies: [{ npc: 'zhao', text: '内舱门关闭，开始排气！' }, { npc: 'chen', text: '我、我掩护你！' }] },
      },
      {
        user: `舱段：指挥舱(security)
舱门：W→补给舱(storage)[开着]；S→节点舱(hall)[开着]
本舱段人员：
- zhao 赵工 系统工程师（男）｜生命100｜务实，爱抱怨
- wang 老王 指令长（男）｜生命100 弹药18｜老兵，话少果断
S-07 位置：生物实验舱(lab)
玩家说：「赵工出舱修天线，老王跟着他」`,
        assistant: { orders: [
          { quote: '赵工出舱修天线', npc: 'zhao', action: 'repair', target: 'antenna' },
          { quote: '老王跟着他', npc: 'wang', action: 'follow', target: 'zhao' },
        ], replies: [{ npc: 'zhao', text: '行，我去气闸穿宇航服。' }, { npc: 'wang', text: '收到，我跟着。' }] },
      },
    ],
  },
  en: {
    system: `You are the comms parser for "Tranquility Station", a space station on the lunar surface in the Sea of Tranquility. The player is the duty comms officer at ground control, giving orders over a delayed radio link to the astronauts in one module of the station.
Split the player's message into actions for each person, and write a one-line spoken reply (in English) for each person addressed.

action and target:
move  go to a module (target=module id)
attack  security officer goes to a module to hold it and shoot (target=module id; none = hold here)
hold  stand by here (none)
hide  take cover (none)
lock  lock a hatch (target=module the hatch leads to; all=every hatch)
unlock  open a hatch (target as above)
barricade  lock and reinforce a hatch (target as above)
pickup  pick something up (sedative or ammo)
sedate  use a sedative on S-07 (target=module to ambush in, or none)
seal  drop the isolation bulkhead to trap S-07 back in the bio lab (only li and zhao can)
vent  close the inner airlock hatch and vent the airlock, blowing S-07 into space if it is in there (only li and zhao can)
suit  go to the airlock and put on a spacesuit (none)
evac  suit up, go out and board the ascent vehicle on the launch pad to evacuate (none; npc=all for everyone)
repair  fix a fault: the comms antenna via EVA (antenna); a module's lights, breaker, camera wiring, or a crate blocking its camera (target=that module id; if unsure use light / camera / cargo)
lure  make noise to draw S-07 (target=module, or none)
follow  follow someone (target=crew id)
status  just talk or answer, no action (none)

Module ids: lab=Bio Lab corridor=Main Corridor storage=Supply Module security=Command Module hall=Node exit=Docking Port airlock=Airlock eva=Lunar surface (outside, launch pad)

Rules:
1. For every order, first copy the player's exact words into quote, then fill npc, action, target.
2. Only crew in this module can be ordered. If nobody is named, the order is for everyone (npc=all).
3. If the player only asks a question or chats, use status only and answer in the reply.
4. Never invent actions the player did not say.
5. Replies are what the character says: casual, under 8 words, in character and true to their gender, calling the player "Ground".
6. If the player speaks another language, types gibberish, insults, jokes or chats: use status, never pretend to understand, and let each character react in their own personality (confused, grumbling, asking again, urging) — always reply in English. Output JSON only.`,
    labels: { room: 'Module', doors: 'Hatches', people: 'Crew here', monster: 'S-07 location', says: 'Player says', hp: 'HP', ammo: 'ammo', carry: 'carrying', suit: 'in spacesuit', afraid: 'terrified', sep: '; ', q: ['"', '"'], m: ' (male)', f: ' (female)' },
    shots: [
      {
        user: `Module: Command Module(security)
Hatches: W→Supply Module(storage)[open]; S→Node(hall)[open]
Crew here:
- wang Harlan Commander (male)｜HP100 ammo18｜veteran, terse and decisive
- chen Reed Security Officer (male)｜HP100 ammo18｜rookie, nervous, stammers
- li Dr. Ward Chief Scientist (female)｜HP100｜calm and rational
- zhao Moreno Systems Engineer (male)｜HP100｜practical, grumbles a lot
S-07 location: Main Corridor(corridor)
Player says: "Harlan and Reed hold the node, Dr. Ward grab a sedative"`,
        assistant: { orders: [
          { quote: 'Harlan and Reed hold the node', npc: 'wang', action: 'attack', target: 'hall' },
          { quote: 'Harlan and Reed hold the node', npc: 'chen', action: 'attack', target: 'hall' },
          { quote: 'Dr. Ward grab a sedative', npc: 'li', action: 'pickup', target: 'sedative' },
        ], replies: [{ npc: 'wang', text: 'Copy, Ground. Reed, with me.' }, { npc: 'chen', text: 'Y-yes sir!' }, { npc: 'li', text: 'Heading to Supply now.' }] },
      },
      {
        user: `Module: Node(hall)
Hatches: W→Main Corridor(corridor)[open]; N→Command Module(security)[open]; S→Docking Port(exit)[open]
Crew here:
- zhao Moreno Systems Engineer (male)｜HP100｜practical, grumbles a lot
S-07 location: Main Corridor(corridor)
Player says: "reinforce the hatch to the corridor, then hide"`,
        assistant: { orders: [
          { quote: 'reinforce the hatch to the corridor', npc: 'zhao', action: 'barricade', target: 'corridor' },
          { quote: 'then hide', npc: 'zhao', action: 'hide', target: 'none' },
        ], replies: [{ npc: 'zhao', text: 'On it. Sealing it tight.' }] },
      },
      {
        user: `Module: Command Module(security)
Hatches: W→Supply Module(storage)[open]; S→Node(hall)[locked]
Crew here:
- wang Harlan Commander (male)｜HP100 ammo18｜veteran, terse and decisive
- li Dr. Ward Chief Scientist (female)｜HP100｜calm and rational
S-07 location: Node(hall)
Player says: "what is it afraid of?"`,
        assistant: { orders: [{ quote: 'what is it afraid of', npc: 'all', action: 'status', target: 'none' }], replies: [{ npc: 'li', text: 'Sedatives. One clean hit puts it down.' }] },
      },
      {
        user: `Module: Node(hall)
Hatches: W→Main Corridor(corridor)[open]; N→Command Module(security)[open]; S→Docking Port(exit)[open]; E→Airlock(airlock)[open]
Crew here:
- zhao Moreno Systems Engineer (male)｜HP90｜practical, grumbles a lot
- chen Reed Security Officer (male)｜HP70 ammo9｜rookie, nervous, stammers
S-07 location: Airlock(airlock)
Player says: "Moreno vent the airlock now! Reed cover him"`,
        assistant: { orders: [
          { quote: 'Moreno vent the airlock now', npc: 'zhao', action: 'vent', target: 'none' },
          { quote: 'Reed cover him', npc: 'chen', action: 'attack', target: 'none' },
        ], replies: [{ npc: 'zhao', text: 'Inner hatch closing. Venting!' }, { npc: 'chen', text: 'C-covering you!' }] },
      },
      {
        user: `Module: Command Module(security)
Hatches: W→Supply Module(storage)[open]; S→Node(hall)[open]
Crew here:
- zhao Moreno Systems Engineer (male)｜HP100｜practical, grumbles a lot
- wang Harlan Commander (male)｜HP100 ammo18｜veteran, terse and decisive
S-07 location: Bio Lab(lab)
Player says: "Moreno go EVA and fix the antenna, Harlan go with him"`,
        assistant: { orders: [
          { quote: 'Moreno go EVA and fix the antenna', npc: 'zhao', action: 'repair', target: 'antenna' },
          { quote: 'Harlan go with him', npc: 'wang', action: 'follow', target: 'zhao' },
        ], replies: [{ npc: 'zhao', text: 'Fine, suiting up in the airlock.' }, { npc: 'wang', text: 'Copy. Right behind you.' }] },
      },
    ],
  },
  ja: {
    system: `あなたは月面・静かの海に建つステーション「静海（せいかい）」の通信解析器です。プレイヤーは地上管制センターの交信担当で、遅延のある無線でステーション内のあるモジュールにいる宇宙飛行士に指示を出します。
プレイヤーの発言を各人の行動に分解し、名前を呼ばれた人それぞれに一言の返答（日本語）を書いてください。

action と target：
move  モジュールへ移動（target=モジュールid）
attack  保安要員がモジュールを守り射撃（target=モジュールid／その場なら none）
hold  その場で待機（none）
hide  隠れる（none）
lock  ハッチをロック（target=そのハッチの先のモジュールid／all=全ハッチ）
unlock  ハッチを開ける（target 同上）
barricade  ロックして補強する（target 同上）
pickup  物を取る（sedative=鎮静剤／ammo=弾薬）
sedate  鎮静剤で S-07 を眠らせる（target=待ち伏せるモジュール、または none）
seal  隔離隔壁を下ろし S-07 を生物実験モジュールに閉じ込める（li と zhao のみ）
vent  エアロック内側ハッチを閉じて排気し、中の S-07 を宇宙へ放り出す（li と zhao のみ）
suit  エアロックで宇宙服を着る（none）
evac  宇宙服を着て外に出て、月面の発射台にある上昇機に乗り込み脱出する（none。全員なら npc=all）
repair  故障を直す：船外活動で通信アンテナ（antenna）、あるモジュールの照明・ブレーカー・カメラ配線・カメラを塞ぐ貨物箱（target=そのモジュールid、分からなければ light / camera / cargo）
lure  音を立てて S-07 をおびき寄せる（target=モジュール、または none）
follow  誰かについて行く（target=クルーid）
status  話す・答えるだけで行動しない（none）

モジュールid：lab=生物実験モジュール corridor=メイン通路 storage=補給モジュール security=司令モジュール hall=ノード exit=ドッキングポート airlock=エアロック eva=月面（船外・発射台）

ルール：
1. 各 order では、まず quote にプレイヤーの該当部分をそのまま写し、次に npc・action・target を入れる。
2. 命令できるのは「このモジュールのクルー」だけ。名指しがなければ全員（npc=all）。
3. 質問や雑談だけなら status のみを使い、返答で答える。
4. プレイヤーが言っていない行動を作らない。
5. 返答はそのキャラ本人のセリフ：口語、16字以内、性格どおり。男性キャラは男性の口調（「わ」「のよ」などの女性語尾は使わない）、女性キャラは女性の口調。プレイヤーを「地上」と呼ぶ。
6. プレイヤーが外国語・意味不明な文字列・悪口・冗談・雑談を言ったら：status にし、分かったふりはしない。キャラは自分の性格どおりに反応する（戸惑う、ぼやく、聞き返す、急かす）。返答は必ず日本語。JSON のみ出力。`,
    labels: { room: 'モジュール', doors: 'ハッチ', people: 'このモジュールのクルー', monster: 'S-07 の位置', says: 'プレイヤーの発言', hp: '体力', ammo: '弾薬', carry: '所持', suit: '宇宙服着用', afraid: 'ひどく怯えている', sep: '；', q: ['「', '」'], m: '（男性）', f: '（女性）' },
    shots: [
      {
        user: `モジュール：司令モジュール(security)
ハッチ：W→補給モジュール(storage)[開放]；S→ノード(hall)[開放]
このモジュールのクルー：
- wang 黒田隊長 指令長（男性）｜体力100 弾薬18｜ベテラン、寡黙で決断が早い
- chen 森 保安要員（男性）｜体力100 弾薬18｜新人、緊張してどもる
- li 椎名博士 主任科学者（女性）｜体力100｜冷静で理性的
- zhao 大崎 システムエンジニア（男性）｜体力100｜実務的、文句が多い
S-07 の位置：メイン通路(corridor)
プレイヤーの発言：「黒田と森はノードを守れ、椎名博士は鎮静剤を取ってきて」`,
        assistant: { orders: [
          { quote: '黒田と森はノードを守れ', npc: 'wang', action: 'attack', target: 'hall' },
          { quote: '黒田と森はノードを守れ', npc: 'chen', action: 'attack', target: 'hall' },
          { quote: '椎名博士は鎮静剤を取ってきて', npc: 'li', action: 'pickup', target: 'sedative' },
        ], replies: [{ npc: 'wang', text: '了解、地上。森、ついて来い。' }, { npc: 'chen', text: 'は、はい！' }, { npc: 'li', text: '補給へ向かうわ。' }] },
      },
      {
        user: `モジュール：ノード(hall)
ハッチ：W→メイン通路(corridor)[開放]；N→司令モジュール(security)[開放]；S→ドッキングポート(exit)[開放]
このモジュールのクルー：
- zhao 大崎 システムエンジニア（男性）｜体力100｜実務的、文句が多い
S-07 の位置：メイン通路(corridor)
プレイヤーの発言：「通路側のハッチを補強して、それから隠れて」`,
        assistant: { orders: [
          { quote: '通路側のハッチを補強して', npc: 'zhao', action: 'barricade', target: 'corridor' },
          { quote: 'それから隠れて', npc: 'zhao', action: 'hide', target: 'none' },
        ], replies: [{ npc: 'zhao', text: '任せろ、がっちり塞ぐ！' }] },
      },
      {
        user: `モジュール：司令モジュール(security)
ハッチ：W→補給モジュール(storage)[開放]；S→ノード(hall)[ロック中]
このモジュールのクルー：
- wang 黒田隊長 指令長（男性）｜体力100 弾薬18｜ベテラン、寡黙で決断が早い
- li 椎名博士 主任科学者（女性）｜体力100｜冷静で理性的
S-07 の位置：ノード(hall)
プレイヤーの発言：「あれの弱点は何？」`,
        assistant: { orders: [{ quote: 'あれの弱点は何', npc: 'all', action: 'status', target: 'none' }], replies: [{ npc: 'li', text: '鎮静剤で倒れるわ。' }] },
      },
      {
        user: `モジュール：ノード(hall)
ハッチ：W→メイン通路(corridor)[開放]；N→司令モジュール(security)[開放]；S→ドッキングポート(exit)[開放]；E→エアロック(airlock)[開放]
このモジュールのクルー：
- zhao 大崎 システムエンジニア（男性）｜体力90｜実務的、文句が多い
- chen 森 保安要員（男性）｜体力70 弾薬9｜新人、緊張してどもる
S-07 の位置：エアロック(airlock)
プレイヤーの発言：「大崎、今すぐエアロックを排気しろ！森は援護」`,
        assistant: { orders: [
          { quote: '大崎、今すぐエアロックを排気しろ', npc: 'zhao', action: 'vent', target: 'none' },
          { quote: '森は援護', npc: 'chen', action: 'attack', target: 'none' },
        ], replies: [{ npc: 'zhao', text: '内側ハッチ閉鎖、排気開始！' }, { npc: 'chen', text: 'え、援護します！' }] },
      },
      {
        user: `モジュール：司令モジュール(security)
ハッチ：W→補給モジュール(storage)[開放]；S→ノード(hall)[開放]
このモジュールのクルー：
- zhao 大崎 システムエンジニア（男性）｜体力100｜実務的、文句が多い
- wang 黒田隊長 指令長（男性）｜体力100 弾薬18｜ベテラン、寡黙で決断が早い
S-07 の位置：生物実験モジュール(lab)
プレイヤーの発言：「大崎は船外に出てアンテナを直して、黒田はついて行って」`,
        assistant: { orders: [
          { quote: '大崎は船外に出てアンテナを直して', npc: 'zhao', action: 'repair', target: 'antenna' },
          { quote: '黒田はついて行って', npc: 'wang', action: 'follow', target: 'zhao' },
        ], replies: [{ npc: 'zhao', text: 'エアロックで着込む。' }, { npc: 'wang', text: '了解、同行する。' }] },
      },
    ],
  },
};
const P = PROMPTS[LANG] || PROMPTS.zh;
const SYSTEM_PROMPT = P.system;
const SHOTS = P.shots.map((s) => ({ user: s.user, assistant: JSON.stringify(s.assistant) }));

function buildUserMessage(ctx, text) {
  const L = P.labels;
  const doors = ctx.doors.map((d) => `${d.side}→${d.name}(${d.to})[${d.state}]`).join(L.sep);
  const people = ctx.people.map((p) => {
    let s = `- ${p.id} ${p.short} ${p.roleName}${p.gender ? L[p.gender] : ''}｜${L.hp}${p.hp}`;
    if (p.role === 'guard') s += ` ${L.ammo}${p.ammo}`;
    if (p.items.length) s += ` ${L.carry}${p.items.join('/')}`;
    if (p.suited) s += ` ${L.suit}`;
    if (p.fear > 60) s += ` ${L.afraid}`;
    return `${s}｜${p.persona}`;
  }).join('\n');
  const c = LANG === 'en' ? ': ' : '：';
  return `${L.room}${c}${ctx.roomName}(${ctx.room})
${L.doors}${c}${doors}
${L.people}${c}
${people}
${L.monster}${c}${ctx.monster}
${L.says}${c}${L.q[0]}${text}${L.q[1]}`;
}

function schemaFor(ids) {
  const npc = { type: 'string', enum: [...ids, 'all'] };
  return {
    type: 'object',
    properties: {
      orders: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            quote: { type: 'string' },
            npc,
            action: { type: 'string', enum: ACTIONS },
            target: { type: 'string', enum: TARGETS },
          },
          required: ['quote', 'npc', 'action', 'target'],
        },
      },
      replies: {
        type: 'array',
        items: { type: 'object', properties: { npc, text: { type: 'string' } }, required: ['npc', 'text'] },
      },
    },
    required: ['orders', 'replies'],
  };
}

// 用关键词解析结果校验 LLM：玩家明确说出的动作，LLM 漏掉或说反时以关键词为准
const ITEM_ROOM = { sedative: 'storage', ammo: 'security' };
function impliedRoom(o) {
  if (['move', 'attack', 'lure', 'sedate'].includes(o.action) && ROOM_ORDER.includes(o.target)) return o.target;
  if (o.action === 'pickup') return ITEM_ROOM[o.target];
  if (o.action === 'seal') return 'corridor';
  if (o.action === 'repair') return o.target === 'antenna' ? 'eva' : ROOM_ORDER.includes(o.target) ? o.target : null;
  if (o.action === 'suit') return 'airlock';
  if (o.action === 'evac') return 'eva';
  return null;
}
function covers(llmList, r) {
  if (r.action === 'move' && llmList.some((l) => impliedRoom(l) === r.target)) return true;
  if (r.action === 'move' && r.target === 'safe') return llmList.some((l) => l.action === 'move');
  return llmList.some((l) => {
    if (l.action !== r.action && !(r.action === 'attack' && l.action === 'hold')) return false;
    if (r.action === 'repair') return true;
    return r.target === 'none' || l.target === 'none' || l.target === r.target || r.target === 'all';
  });
}
export function crossCheck(llm, rules, text, ctx) {
  const ids = ctx.people.map((p) => p.id);
  const byNpc = (orders) => {
    const m = new Map(ids.map((id) => [id, []]));
    for (const o of orders) for (const id of o.npc === 'all' ? ids : [o.npc]) m.get(id)?.push({ ...o, npc: id });
    return m;
  };
  const L = byNpc(llm.orders), R = byNpc(rules.orders);
  const ruleActive = rules.orders.some((o) => o.action !== 'status');
  const meta = rules.meta || { mentioned: ids, defaulted: true };
  const orders = [];
  const fixed = new Set();
  for (const id of ids) {
    let lo = L.get(id);
    const ro = R.get(id).filter((o) => o.action !== 'status');
    // 纯提问：不让模型擅自行动
    if (!ruleActive) {
      if (lo.some((o) => o.action !== 'status')) fixed.add(id);
      lo = lo.length ? [{ npc: id, action: 'status', target: 'none' }] : [];
    }
    // 玩家明确点了名：没被点名的人不动
    if (!meta.mentioned.includes(id) && lo.some((o) => o.action !== 'status')) {
      lo = [];
      fixed.add(id);
    }
    if (ro.length && !ro.every((r) => covers(lo, r))) {
      lo = ro;
      fixed.add(id);
    }
    orders.push(...lo);
  }
  // 被纠正的人用引擎生成的确认语；复读人设描述的回复也丢掉
  const parrot = (r) => ctx.people.some((p) => p.persona && r.text.includes(p.persona.slice(0, 6)));
  const replies = llm.replies.filter((r) => !parrot(r) && (r.npc === 'all' || !fixed.has(r.npc) || !R.get(r.npc)?.some((o) => o.action !== 'status')));
  return { orders, replies, corrected: fixed.size };
}

function extractJSON(raw) {
  if (!raw) return null;
  let s = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(s); } catch { /* 继续尝试截取 */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
  return null;
}

function resolveNpc(v, ids) {
  if (!v) return null;
  const s = String(v).trim();
  const low = s.toLowerCase();
  if (ids.includes(low) || low === 'all') return low;
  if (/所有|大家|全体|all|everyone|全員|みんな/.test(s)) return 'all';
  for (const [id, al] of Object.entries(NPC_ALIASES)) if (al.some((a) => a.length > 1 && low.includes(a))) return id;
  return null;
}
function resolveTarget(v) {
  if (v == null) return 'none';
  const s = String(v).trim();
  const low = s.toLowerCase();
  if (TARGETS.includes(low)) return low;
  for (const [id, al] of Object.entries(ROOM_ALIASES)) if (al.some((a) => a.length >= 2 && low.includes(a))) return id;
  if (/镇静|麻醉|sedat|tranq|鎮静/.test(s)) return 'sedative';
  if (/弹|ammo|弾/.test(s)) return 'ammo';
  if (/天线|antenna|dish|アンテナ/.test(s)) return 'antenna';
  if (/灯|照明|light|breaker|電気|ライト|ブレーカー/.test(s)) return 'light';
  if (/摄像|camera|カメラ/.test(s)) return 'camera';
  if (/货箱|箱|crate|cargo|box/.test(s)) return 'cargo';
  for (const [id, al] of Object.entries(NPC_ALIASES)) if (al.some((a) => a.length > 1 && low.includes(a))) return id;
  if (/所有|全部|all/.test(s)) return 'all';
  if (/safe|安全/.test(s)) return 'safe';
  return 'none';
}

// 对话框一次只放得下一句短口播，模型写长了就截到句读处
function clipReply(text) {
  const cap = LANG === 'en' ? 42 : LANG === 'ja' ? 16 : 12;
  const chars = [...String(text).trim()];
  if (chars.length <= cap) return chars.join('');
  let cut = chars.slice(0, cap).join('');
  if (LANG === 'en') {
    const sp = cut.lastIndexOf(' ');
    if (sp > 16) cut = cut.slice(0, sp);
  }
  return cut.replace(/[，。！？、；：,.!?;:\s]+$/u, '');
}

export function normalizeParsed(obj, ctx) {
  const ids = ctx.people.map((p) => p.id);
  const orders = [];
  for (const o of Array.isArray(obj?.orders) ? obj.orders : []) {
    const npc = resolveNpc(o?.npc, ids);
    let action = String(o?.action || '').trim().toLowerCase();
    action = ACTIONS.includes(action) ? action : ACTION_SYNONYMS[action];
    if (!npc || !action) continue;
    orders.push({ npc, action, target: resolveTarget(o.target) });
  }
  const replies = [];
  for (const r of Array.isArray(obj?.replies) ? obj.replies : []) {
    const npc = resolveNpc(r?.npc, ids);
    if (npc && r.text) replies.push({ npc, text: clipReply(String(r.text)) });
  }
  return { orders, replies };
}

export class Interpreter {
  constructor() {
    this.backend = 'rules';
    this.state = 'ready';
    this.text = t('pill.rules');
    this.progress = 0;
    this.engine = null;
    this.model = null;
    this.endpoint = '';
    this.apiModel = '';
    this.listeners = new Set();
    this.loading = null;
  }
  onChange(fn) { this.listeners.add(fn); fn(this); }
  set(state, text, progress = this.progress) {
    this.state = state; this.text = text; this.progress = progress;
    this.listeners.forEach((fn) => fn(this));
  }
  get ready() { return this.state === 'ready' && this.backend !== 'rules'; }

  useRules() {
    this.backend = 'rules';
    this.set('ready', t('pill.rules'), 1);
  }

  async loadWebLLM(modelKey, onProgress) {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        if (!navigator.gpu) throw new Error(t(window.isSecureContext ? 'llm.noWebGPU' : 'title.insecure', { url: `http://localhost:${location.port || 80}/` }));
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error(t('llm.noAdapter'));
        const f16 = adapter.features.has('shader-f16');
        const info = MODELS.find((m) => m.key === modelKey) || MODELS[0];
        const modelId = `${info.key}-${f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`;
        this.set('loading', t('llm.loadingLib'), 0);
        const webllm = await import(WEBLLM_URL);
        const initProgressCallback = (r) => {
          const p = r.progress ?? 0;
          this.set('loading', r.text || t('llm.loading'), p);
          onProgress?.(p, r.text);
        };
        if (this.engine) { try { await this.engine.unload(); } catch { /* ignore */ } this.engine = null; }
        if (this.worker) { this.worker.terminate(); this.worker = null; }
        let engine = null;
        try {
          const worker = (this.worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' }));
          const failed = new Promise((_, rej) => worker.addEventListener('error', (e) => rej(new Error(e.message || 'worker failed')), { once: true }));
          engine = await Promise.race([webllm.CreateWebWorkerMLCEngine(worker, modelId, { initProgressCallback }), failed]);
        } catch (e) {
          console.warn('[LLM] Worker 引擎失败，改用主线程：', e);
          engine = await webllm.CreateMLCEngine(modelId, { initProgressCallback });
        }
        this.engine = engine;
        this.model = info;
        this.modelId = modelId;
        this.backend = 'webllm';
        this.set('warming', t('llm.warming'), 1);
        try {
          await this.engine.chat.completions.create({
            messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: 'test' }],
            max_tokens: 4, temperature: 0,
            ...(info.qwen3 ? { extra_body: { enable_thinking: false } } : {}),
          });
        } catch (e) { console.warn('[LLM] 预热失败', e); }
        this.set('ready', `${info.key.replace('-Instruct', '')} · ${t('llm.local')}`, 1);
      } catch (e) {
        console.error(e);
        this.backend = 'rules';
        this.set('error', t('llm.loadFail', { e: e.message || e }), 0);
        throw e;
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  async useOpenAI(endpoint, model) {
    this.endpoint = endpoint.replace(/\/+$/, '');
    this.apiModel = model;
    this.backend = 'openai';
    this.set('loading', t('llm.connecting'), 0.5);
    try {
      const r = await fetch(`${this.endpoint}/models`, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.set('ready', `${model} · ${t('llm.server')}`, 1);
    } catch (e) {
      this.backend = 'rules';
      this.set('error', t('llm.connectFail', { url: this.endpoint, e: e.message }), 0);
      throw e;
    }
  }

  async interpret(ctx, text) {
    const t0 = performance.now();
    if (this.backend === 'rules' || this.state !== 'ready') {
      return { ...ruleParse(text, ctx), source: 'rules', ms: performance.now() - t0 };
    }
    const ids = ctx.people.map((p) => p.id);
    const schema = schemaFor(ids);
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
    for (const s of SHOTS) messages.push({ role: 'user', content: s.user }, { role: 'assistant', content: s.assistant });
    messages.push({ role: 'user', content: buildUserMessage(ctx, text) });
    try {
      const raw = await withTimeout(this.backend === 'webllm' ? this.callWebLLM(messages, schema) : this.callOpenAI(messages, schema), 25000, () => {
        try { this.engine?.interruptGenerate?.(); } catch { /* ignore */ }
      });
      const parsed = normalizeParsed(extractJSON(raw), ctx);
      if (!parsed.orders.length && !parsed.replies.length) throw new Error('unparseable model output: ' + String(raw).slice(0, 120));
      const rules = ruleParse(text, ctx);
      const checked = crossCheck(parsed, rules, text, ctx);
      return { ...checked, chat: rules.chat, meta: rules.meta, llmOrders: parsed.orders, source: 'llm', raw, ms: performance.now() - t0 };
    } catch (e) {
      console.warn('[LLM] 解析失败，改用关键词：', e);
      return { ...ruleParse(text, ctx), source: 'rules', error: String(e.message || e), ms: performance.now() - t0 };
    }
  }

  async callWebLLM(messages, schema) {
    const req = {
      messages,
      temperature: 0.2,
      top_p: 0.9,
      max_tokens: 480,
      response_format: { type: 'json_object', schema: JSON.stringify(schema) },
    };
    if (this.model?.qwen3) req.extra_body = { enable_thinking: false };
    const res = await this.engine.chat.completions.create(req);
    return res.choices?.[0]?.message?.content || '';
  }

  async callOpenAI(messages, schema) {
    const url = `${this.endpoint}/chat/completions`;
    const base = { model: this.apiModel, messages, temperature: 0.3, max_tokens: 400, stream: false };
    const formats = [
      { type: 'json_schema', json_schema: { name: 'orders', schema, strict: true } },
      { type: 'json_object' },
      null,
    ];
    let lastErr;
    for (const f of formats) {
      const body = f ? { ...base, response_format: f } : base;
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) {
        const j = await r.json();
        return j.choices?.[0]?.message?.content || '';
      }
      lastErr = new Error(`HTTP ${r.status}`);
      if (r.status !== 400 && r.status !== 422) break;
    }
    throw lastErr;
  }
}

function withTimeout(p, ms, onTimeout) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => { onTimeout?.(); reject(new Error('timeout')); }, ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
  });
}
