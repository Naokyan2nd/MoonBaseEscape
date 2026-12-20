// 关键词指令解析（LLM 未就绪或失败时的后备方案）——中文 / English / 日本語 同时识别
import { ROOM_ALIASES, NPC_ALIASES } from './config.js';
import { LANG } from './i18n.js';

const ALL_WORDS = /所有人|大家|全体|全员|你们(?![俩两几])|各位|都给我|一起|\beveryone\b|\beverybody\b|\ball of you\b|\byou all\b|\bteam\b|\bcrew\b|\bguys\b|全員|みんな|皆さん|皆|各員/;
const GUARD_WORDS = /警卫|保安|安全员|[拿带有]枪的|你们俩|你们两个|两个安全员|\bguards?\b|\bsecurity\b|\bofficers\b|保安要員|警備|保安/;
const STAFF_WORDS = /研究员|科学家|工作人员|技术人员|非战斗|\bscientists?\b|\bnon-combat|\bcivilians?\b|科学者|研究員|技術者/;
const OTHER_WORDS = /其他人|其余的?人|剩下的人|别的人|其他的人|其他几个|\bothers\b|\bthe rest\b|\beveryone else\b|他の人|ほかの人|残りの|その他/;

// 按出现顺序识别的动作模式（越靠前优先级越高）
const ACTIONS = [
  // 全员坐发射台的上升器撤离（要在“撤离/逃”这类泛称之前识别）
  { action: 'evac', re: /(坐|乘|上|登上?|进)[^，,。]{0,3}(火箭|上升器|飞船|船)|(火箭|上升器)[^，,。]{0,6}(撤|走|逃|离开|发射|起飞)|发射(火箭|上升器)|全员撤离|弃站|撤离(空间站|基地|月球|这里)|\b(board|take|get (in|on|into)|ride|launch|fly)\b[^,.]{0,14}\b(rocket|ascent|lander|vehicle|ship)\b|\brocket\b|\babandon (the )?(station|base)\b|\bevacuate (the )?(station|base|everyone)\b|ロケット|上昇機|脱出/ },
  { action: 'vent', re: /排空|排气|泄压气闸|抽空气闸|把它?(吹|抛|扔|弹)出去|吹到太空|\bvent\b|\bvent(ing)? the airlock|\bspace (it|him)\b|\bblow (it|him) out|\bflush (it|the airlock)|排気|減圧して|宇宙に放り出|吹き飛ば|放出/ },
  // 修理 / 处理故障：天线、照明、断路器、摄像头、挡镜头的货箱
  { action: 'repair', re: /开灯|灯[^，,。]{0,3}(打开|开|亮)|(打开|开)[^，,。]{0,4}的?灯|打开(照明|灯)|把灯(打开|开|调亮)|调亮|恢复(照明|供电|电力)|复位|断路器|(挪|搬|移|推)开|货箱|箱子|重物|搬(?![^，,。]{0,4}(弹|镇静|麻醉|药|针))|\bheavy\b|\bhaul\b|\bcarry\b|運んで|重い|摄像头|天线|修|维修|\brepair\b|\bfix\b|\bantenna\b|\bdish\b|\brealign\b|\bturn on the lights?\b|\blights? on\b|\blights?\b|\breset\b|\bbreaker\b|\bmove the (crate|container|cargo|boxes?)\b|\bcrates?\b|\bclear the (camera|view|crate)\b|\bcamera\b|電気をつけ|照明をつけ|明かりをつけ|ライトをつけ|照明|ブレーカー|箱をどけ|どけて|カメラ|アンテナ|修理|修復|直して|直せ/ },
  { action: 'suit', re: /穿(上)?(宇航服|太空服|航天服)|宇航服|太空服|\bsuit up\b|\bspacesuit\b|\bspace suit\b|\bput on (a |the |your )?suit|宇宙服/ },
  { action: 'seal', re: /隔离闸|启动闸门|落下闸门|放下闸门|关闭闸门|封闭(实验|培养)|封锁(实验|培养)|收容它|重新收容|关回去|关起来|关回|关进(实验|培养)|\bseal\b|\bbulkhead\b|\bcontain (it|him)\b|\brecontain\b|\block (it|him) (up|in)\b|隔離|閉じ込め|再収容|封鎖して/ },
  { action: 'pickup', target: 'ammo', re: /(拿|取|领|补充|装填|换|搬)[^，,。]{0,4}(弹药|子弹|弹匣|弹夹)|补弹|装弹|补给弹药|\b(get|grab|take|fetch|pick up|collect|restock|refill|reload)\b[^,.]{0,20}\b(ammo|ammunition|magazines?|rounds|bullets)\b|\breload\b|\bresupply\b|弾薬|補充|リロード|弾を/ },
  { action: 'pickup', target: 'sedative', re: /(拿|取|领|带上|找|搬|去取)[^，,。]{0,4}(镇静|麻醉|镇定|针剂|药)|\b(get|grab|take|fetch|pick up|collect|bring)\b[^,.]{0,20}\b(sedatives?|tranq\w*|darts?|syringes?|drugs?)\b|鎮静剤を(取|持)|麻酔を(取|持)|鎮静剤/ },
  { action: 'sedate', re: /麻醉|镇静|打针|注射|镇定|放倒|\bsedate\b|\btranq\w*\b|\binject\b|\bdart (it|him)\b|\bknock (it|him) out\b|注射|鎮静|麻酔|眠らせ/ },
  { action: 'ambush', re: /埋伏|伏击|守株待兔|等它(过来|靠近|进来)|\bambush\b|\blie in wait\b|\bwait for it\b|待ち伏せ/ },
  { action: 'unlock', re: /开门|解锁|开锁|打开|把门打开|撤掉路障|拆[^，,。]{0,3}(路障|封板)|\bunlock\b|\bopen\b|\bunseal\b|\bremove the (barricade|plates?)\b|開けて|開けろ|開錠|解錠|ロック解除|ドアを開/ },
  { action: 'barricade', re: /堵|路障|加固|顶住|封死|封板|障碍|挡住门|\bbarricade\b|\breinforce\b|\bbrace\b|\bblock (the|that|this) (door|hatch)|\bweld\b|補強|バリケード|塞いで|塞げ|ふさ/ },
  { action: 'lock', re: /锁|关门|关上|关闭[^，,。]{0,6}门|封锁|把门关|\block\b|\bclose\b|\bshut\b|ロック|施錠|鍵を|閉めて|閉めろ|閉じて/ },
  { action: 'hide', re: /躲|藏|隐蔽|别出声|趴下|找掩护|掩体|\bhide\b|\btake cover\b|\bstay quiet\b|\bget down\b|隠れ|身を隠|伏せ/ },
  { action: 'lure', re: /引(过|到|开|走|诱|它)|吸引|噪音|动静|敲|喊叫|诱饵|大声|\blure\b|\bdistract\b|\bmake (some )?noise\b|\bbait\b|\battract\b|おびき寄せ|誘い出|音を立て|気を引/ },
  { action: 'follow', re: /跟着|跟随|跟上|跟紧|陪着|\bfollow\b|\bescort\b|\bstay with\b|\bgo with\b|ついて|付いて|同行|護衛/ },
  { action: 'attack', re: /开火|射击|开枪|攻击|打它|干掉|消灭|击毙|杀了|火力|压制|拦住|阻止|守住|守着|防守|警戒|把守|堵截|拦截|迎击|打死|掩护|\bshoot\b|\bfire\b|\battack\b|\bkill\b|\bguard\b|\bdefend\b|\bhold the\b|\bcover\b|\bprotect\b|\bstop it\b|\bengage\b|撃て|撃って|射撃|攻撃|迎撃|守れ|守って|防衛|警戒|援護|倒せ|仕留め/ },
  { action: 'hold', re: /待命|原地|别动|停下|停止|站住|等着|留在|不要动|待在|\bstay\b|\bhold\b|\bwait\b|\bstop\b|\bstand by\b|\bfreeze\b|待機|その場|動くな|止まれ|待って|待て/ },
  { action: 'status', re: /报告|情况|状态|怎么样|在哪|还好吗|听到|收到吗|伤势|多少子弹|\breport\b|\bstatus\b|\bhow are\b|\bwhere are\b|\bcopy\b|\bdo you read\b|\bcomms? check\b|報告|状況|状態|大丈夫|聞こえ|どこに/ },
  { action: 'move', target: 'safe', re: /撤退|快跑|快逃|逃|离开这|躲开|撤离|\bretreat\b|\brun\b|\bflee\b|\bget out\b|\bevacuate\b|\bfall back\b|逃げ|退避|撤退|離れろ/ },
  { action: 'move', re: /去|到|前往|撤到|回到|进入|赶往|跑到|过去|移动|转移|集合|进去|出发|回|出舱|\bgo\b|\bhead\b|\bmove\b|\bproceed\b|\breturn\b|\bcome back\b|\bget (to|back)\b|\benter\b|\bgo out\b|\brelocate\b|\bbring it to\b|\btake it to\b|\bdeliver it to\b|行って|行け|向かえ|向かって|移動|戻って|戻れ|入って|集合|出て|へ(?!の)|に行/ },
];

const isWordChar = (c) => !!c && /[a-z0-9]/i.test(c);

// 修什么：说到天线就是天线；说了舱段就去那个舱段；否则按故障类型（照明 / 摄像头 / 货箱）
function repairTarget(body, room) {
  if (/天线|\bantenna\b|\bdish\b|アンテナ/.test(body)) return 'antenna';
  if (room) return room.id;
  if (/灯|照明|断路器|供电|\blights?\b|\bbreaker\b|\bpower\b|電気|明かり|ライト|ブレーカー/.test(body)) return 'light';
  if (/摄像头|镜头|\bcamera\b|カメラ/.test(body)) return 'camera';
  if (/货箱|箱子|重物|搬|\bcrates?\b|\bcargo\b|\bcontainer\b|\bbox(es)?\b|\bheavy\b|\bhaul\b|\bcarry\b|箱|運んで|重い/.test(body)) return 'cargo';
  return 'none';
}

function findAll(text, aliasMap) {
  const hits = [];
  for (const [id, aliases] of Object.entries(aliasMap)) {
    for (const a of aliases) {
      const ascii = /^[\x20-\x7e]+$/.test(a);
      let i = text.indexOf(a);
      while (i >= 0) {
        // 英文别名要求单词边界（避免 li 命中 lights）
        if (!ascii || (!isWordChar(text[i - 1]) && !isWordChar(text[i + a.length]))) hits.push({ id, i, len: a.length });
        i = text.indexOf(a, i + a.length);
      }
    }
  }
  // 去掉被更长别名覆盖的短匹配
  hits.sort((a, b) => a.i - b.i || b.len - a.len);
  const out = [];
  let end = -1;
  for (const h of hits) { if (h.i >= end) { out.push(h); end = h.i + h.len; } }
  return out;
}

function maskRanges(text, hits) {
  const a = text.split('');
  for (const h of hits) for (let k = h.i; k < h.i + h.len; k++) a[k] = '□';
  return a.join('');
}

const SIDE_RES = [
  [/([东南西北])(?:边|侧|面)?的?(?:那扇|那道)?(?:舱)?门/, { 东: 'E', 南: 'S', 西: 'W', 北: 'N' }],
  [/\b(north|south|east|west)(?:ern)? (?:door|hatch)/, { north: 'N', south: 'S', east: 'E', west: 'W' }],
  [/(北|南|東|西)(?:側)?の?(?:ドア|ハッチ|扉)/, { 東: 'E', 南: 'S', 西: 'W', 北: 'N' }],
];
const ALL_DOORS = /都|所有|全部|每|\ball (the )?(doors|hatches)\b|\bevery (door|hatch)\b|全ての|すべての|全部/;

function sideOf(clause) {
  for (const [re, map] of SIDE_RES) { const m = re.exec(clause); if (m) return map[m[1]]; }
  return null;
}

function parseClause(clause, people, others, doors = []) {
  const npcHits = findAll(clause, NPC_ALIASES);
  const rooms = findAll(clause, ROOM_ALIASES);
  // 屏蔽人名与舱段名，避免“补给舱”之类的词被误判成动作
  const body = maskRanges(clause, [...npcHits, ...rooms]);
  const found = [];
  const used = [];
  for (const A of ACTIONS) {
    const m = A.re.exec(body);
    if (!m) continue;
    if (used.some(([s, e]) => m.index < e && m.index + m[0].length > s)) continue;
    used.push([m.index, m.index + m[0].length]);
    found.push({ action: A.action, target: A.target, i: m.index });
  }
  found.sort((a, b) => a.i - b.i);
  // 坐上升器撤离本身就包含“出舱去发射台”，同一句里的撤离 / 移动都并进去
  if (found.some((f) => f.action === 'evac')) for (let k = found.length - 1; k >= 0; k--) if (found[k].action === 'move') found.splice(k, 1);
  // 修天线 / 排气 已经包含了“去哪儿”，不再额外生成移动
  if (found.some((f) => f.action === 'repair' || f.action === 'vent' || f.action === 'suit')) {
    for (let k = found.length - 1; k >= 0; k--) if (found[k].action === 'move' && rooms.every((r) => r.id === 'eva' || r.id === 'airlock' || r.id === 'corridor')) found.splice(k, 1);
  }
  const firstAct = found.length ? found[0].i : clause.length;
  // 主语：动作之前出现的人名 / 群体称呼
  const subj = new Set();
  for (const h of npcHits) if (h.i < firstAct && people.find((p) => p.id === h.id)) subj.add(h.id);
  const head = clause.slice(0, firstAct);
  if (GUARD_WORDS.test(head)) people.filter((p) => p.role === 'guard').forEach((p) => subj.add(p.id));
  if (STAFF_WORDS.test(head)) people.filter((p) => p.role !== 'guard').forEach((p) => subj.add(p.id));
  if (ALL_WORDS.test(clause)) people.forEach((p) => subj.add(p.id));
  if (OTHER_WORDS.test(head)) others.forEach((id) => subj.add(id));

  // 中英文房间一般在动词后面，日语在动词前面：先找后面的，没有就用最近的前一个
  const roomNear = (i) => rooms.find((r) => r.i >= i) || [...rooms].reverse().find((r) => r.i < i);
  const repairRoom = found.some((f) => f.action === 'repair') && rooms.length ? roomNear(found.find((f) => f.action === 'repair').i)?.id : null;
  const acts = [];
  for (const f of found) {
    let target = f.target || 'none';
    if (!f.target && ['move', 'attack', 'lock', 'unlock', 'barricade', 'lure', 'sedate', 'ambush'].includes(f.action)) {
      const r = roomNear(f.i);
      if (r) target = r.id;
    }
    if (f.action === 'follow') {
      const n = npcHits.find((h) => h.i > f.i) || npcHits.find((h) => h.i < f.i && !subj.has(h.id));
      target = n ? n.id : 'none';
    }
    if (f.action === 'repair') target = repairTarget(body, roomNear(f.i));
    if (['lock', 'unlock', 'barricade'].includes(f.action)) {
      const side = sideOf(clause);
      const d = side && doors.find((x) => x.side === side);
      if (d && target === 'none') target = d.to;
      if (ALL_DOORS.test(body)) target = 'all';
    }
    if (f.action === 'move' && target === 'none') continue;
    if (f.action === 'move' && repairRoom && target === repairRoom) continue;
    acts.push({ action: f.action, target });
  }
  if (!acts.length && rooms.length && !npcHits.length) acts.push({ action: 'move', target: rooms[0].id });
  else if (!acts.length && rooms.length && npcHits.some((h) => h.i < rooms[0].i)) acts.push({ action: 'move', target: rooms[0].id });
  // “去X…锁门/守着”：后续动作在 X 里进行
  const mv = acts.find((r) => r.action === 'move');
  for (const r of acts) {
    if (!mv || r === mv || r.target !== mv.target) continue;
    if (['lock', 'barricade', 'unlock', 'attack', 'lure', 'sedate', 'ambush'].includes(r.action)) r.target = 'none';
  }
  return { subj: [...subj], acts };
}

const SPLIT = /[，,。；;！!？?\n、]|然后|接着|之后|随后|\bthen\b|\band then\b|\bafter that\b|\band\b(?=\s+(?:dr\.?\s|doctor\b|harlan\b|reed\b|ward\b|moreno\b|jack\b|tommy\b|elaine\b|sal\b|commander\b|engineer\b|the rest\b|others\b|everyone\b))|それから|そして|その後|次に|あと(?=で)/;

// 听不出任何动作时，判断玩家说的是哪一类话，好让宇航员按自己的性格回应
const CHAT = [
  ['insult', /傻|笨|蠢|废物|滚|闭嘴|垃圾|妈的|他妈|白痴|\bidiot\b|\bstupid\b|\bshut up\b|\bdumb\b|\bmoron\b|f+u+c+k|\bshit\b|\bdamn\b|バカ|ばか|アホ|うるさい|黙れ|クソ/],
  ['thanks', /谢|辛苦|干得好|做得好|厉害|真棒|好样的|\bthanks?\b|\bthank you\b|\bgood job\b|\bwell done\b|\bnice\b|\bgreat\b|ありがと|お疲れ|よくやった|すごい|さすが/],
  ['joke', /哈哈|呵呵|嘿嘿|笑话|讲个|唱[首个]?歌|段子|\blol\b|\blmao\b|\bhaha\b|\bjoke\b|\bsing\b|ジョーク|冗談|歌って|ｗｗ|\bw{3,}\b/],
  ['self', /你是谁|叫什么|几岁|多大|结婚|喜欢|女朋友|男朋友|想家|吃了吗|吃饭|你家|\bwho are you\b|\byour name\b|\bhow old\b|\bdo you like\b|\bhungry\b|\bhome\b|\bmarried\b|誰|名前|何歳|好き|お腹|家族|結婚/],
  ['greet', /你好|您好|嗨|哈喽|早上好|晚上好|在吗|喂|\bhello\b|\bhi\b|\bhey\b|\byo\b|\bgood (morning|evening|afternoon)\b|こんにちは|こんばんは|おはよう|もしもし|やあ/],
];
// 和当前游戏语言不一样的话（宇航员只会用游戏语言交流）
function isForeign(s) {
  if (/[\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\u0590-\u05ff\u0900-\u097f]/.test(s)) return true;
  const kana = /[\u3040-\u30ff]/.test(s), han = /[\u4e00-\u9fff]/.test(s);
  const latin = (s.match(/[a-z]/gi) || []).length, accent = /[à-öø-ÿœßñç¿¡]/i.test(s);
  // asdfghjkl 这种几乎没有元音的是乱敲键盘，不算外语
  if (latin >= 5 && (s.match(/[aeiouy]/gi) || []).length / latin < 0.2) return false;
  if (LANG === 'zh') return kana || (!han && (latin >= 2 || accent));
  if (LANG === 'ja') return !kana && (latin >= 2 || accent || (han && s.replace(/\s/g, '').length >= 4));
  return han || kana || accent;
}
export function chatKind(raw) {
  const s = raw.toLowerCase();
  for (const [k, re] of CHAT) if (re.test(s)) return k;
  return isForeign(raw) ? 'foreign' : 'nonsense';
}

// 指令里点名了谁：被点名的人不在当前画面里，也能通过个人耳机收到（单字别名太容易误中，不算）
export function namedCrew(rawText) {
  return [...new Set(findAll(rawText.toLowerCase(), NPC_ALIASES).filter((h) => h.len > 1).map((h) => h.id))];
}

export function ruleParse(rawText, ctx) {
  const text = rawText.toLowerCase();
  const people = ctx.people;
  const clauses = text.split(SPLIT).map((s) => (s || '').trim()).filter(Boolean);
  // 先找出被点名的人，供“其他人”使用
  const named = new Set();
  for (const c of clauses) parseClause(c, people, [], ctx.doors).subj.forEach((id) => named.add(id));
  const others = people.map((p) => p.id).filter((id) => !named.has(id));
  const orders = [];
  const mentioned = new Set();
  let last = null;
  let pending = [];
  let defaulted = false;
  const ROLE_PREF = {
    lock: ['engineer', 'scientist', 'guard'], unlock: ['engineer', 'scientist', 'guard'], barricade: ['engineer', 'guard', 'scientist'],
    seal: ['engineer', 'scientist'], vent: ['engineer', 'scientist'], repair: ['engineer', 'scientist', 'guard'], suit: ['engineer', 'scientist', 'guard'],
    lure: ['guard', 'engineer', 'scientist'], sedative: ['scientist', 'engineer', 'guard'], ammo: ['guard'],
  };
  const pickOne = (a) => {
    const pref = ROLE_PREF[a.action === 'pickup' ? a.target : a.action];
    if (!pref) return null;
    for (const r of pref) { const p = people.find((x) => x.role === r); if (p) return p.id; }
    return null;
  };
  for (const c of clauses) {
    const parsed = parseClause(c, people, others, ctx.doors);
    let found = parsed.subj;
    const acts = parsed.acts;
    // 只有称呼、没有动作的分句（“老王，……” / "Wang, ..."）：主语留给下一句
    if (!acts.length) { if (found.length) pending = [...new Set([...pending, ...found])]; continue; }
    if (pending.length) { found = [...new Set([...pending, ...found])]; pending = []; }
    const implicit = !found.length && !last;
    if (implicit) defaulted = true;
    const subj = found.length ? found : (last || people.map((p) => p.id));
    if (!implicit) subj.forEach((id) => mentioned.add(id));
    last = found.length ? subj : last;
    for (const a of acts) {
      // 没点名的单人任务（锁门、拿东西、修天线…）只派给最合适的一个人
      const one = implicit && people.length > 1 ? pickOne(a) : null;
      if (one) mentioned.add(one);
      for (const id of one ? [one] : subj) {
        let { action, target } = a;
        if (action === 'ambush') {
          const p = people.find((x) => x.id === id);
          const hasSed = p.items.length > 0 || orders.some((o) => o.npc === id && o.action === 'pickup' && o.target === 'sedative');
          action = hasSed ? 'sedate' : p.role === 'guard' ? 'attack' : 'hide';
        }
        // “跟着他” / "go with him"：跟随前面刚下过命令的那个人
        if (action === 'follow' && target === 'none') {
          const po = [...orders].reverse().find((o) => o.npc !== id);
          if (po) target = po.npc;
        }
        // “锁上…然后再打开”：没说哪扇门就沿用上一句的那扇
        if (['lock', 'unlock', 'barricade'].includes(action) && target === 'none') {
          const pd = [...orders].reverse().find((o) => o.npc === id && ['lock', 'unlock', 'barricade'].includes(o.action) && o.target !== 'none');
          if (pd) target = pd.target;
        }
        const prev = [...orders].reverse().find((o) => o.npc === id);
        if (prev && prev.action === action && (prev.target === target || target === 'none')) continue;
        orders.push({ npc: id, action, target });
      }
    }
    if (implicit && !acts.some((a) => pickOne(a))) people.forEach((p) => mentioned.add(p.id));
  }
  let chat = null;
  if (!orders.length) {
    chat = chatKind(rawText);
    const tg = pending.length ? pending : last && last.length ? last : people.map((p) => p.id);
    tg.forEach((id) => { orders.push({ npc: id, action: 'status', target: 'none' }); mentioned.add(id); });
  }
  return { orders, replies: [], chat, meta: { mentioned: [...mentioned], defaulted, named: named.size > 0 || pending.length > 0 } };
}
