/* ============================================================================
   SFX Brew · 自然语言编曲指令集编译器（纯本地规则引擎，零延迟/零 API 成本）
   ----------------------------------------------------------------------------
   将任意中英文自然语言描述（场景、情绪、拍号、速度、乐器、高潮/短版）
   编译为 band.js 可直接执行的完整编曲参数。
   ==========================================================================*/
'use strict';

/* 英文关键词按“整词”匹配：rain 不再命中 ai，epic 不再命中 ep，bossa 不再命中 boss。
   中文没有词边界，照旧按子串匹配。写法和普通正则一样用 | 分隔；
   纯 ASCII 的分支两侧加字母数字边界（允许复数 s），含中文的分支原样保留。 */
function kw(src) {
  const alts = src.split('|').map(a => /^[\x00-\x7f]+$/.test(a) ? '(?<![a-z0-9])(?:' + a + ')s?(?![a-z0-9])' : a);
  return new RegExp(alts.join('|'), 'i');
}

const SCENE_RULES = [
  { re: kw('vlog|cozy|cafe|coffee|探店|日常|治愈|生活|咖啡|读书|温馨|轻松'), preset: 'vlogChill' },
  { re: kw('tech|review|unboxing|科技|评测|测评|开箱|ai|产品|宣传|发布会|极客'), preset: 'techReview' },
  { re: kw('funny|meme|comedy|搞笑|沙雕|幽默|反转|萌宠|整活|喜剧|滑稽'), preset: 'funnyMeme' },
  { re: kw('suspense|mystery|detective|horror|stealth|悬疑|推理|案件|恐怖|解密|侦探|压抑|紧张|潜行'), preset: 'suspenseTalk' },
  { re: kw('puzzle|match-?3|farming|三消|种田|牧场|农场|休闲|小游戏|合成|消消乐|可爱'), preset: 'casualPuzzle' },
  { re: kw('gacha|lobby|抽卡|大厅|商城|备战|二次元|开箱|扭蛋'), preset: 'gachaLobby' },
  { re: kw('guochao|国潮|国风电音|新中式'), preset: 'guochao' },
  { re: kw('wuxia|xianxia|kung\\s*fu|martial\\s*arts?|sword|武侠|仙侠|江湖|古风|修仙|剑'), preset: 'wuxiaHero' },
  { re: kw('赛博|cyber|cyberpunk|neon|mecha|机甲|霓虹|夜之城'), preset: 'cyberpunk' },
  { re: kw('synthwave|retrowave|80s|蒸汽波|复古电音|80年代'), preset: 'synthwave' },
  { re: kw('lofi|lo-fi|study|学习|自习|助眠|发呆'), preset: 'lofi' },
  { re: kw('tavern|medieval|bard|酒馆|中世纪|吟游|奇幻城镇|村庄'), preset: 'tavern' },
  { re: kw('jrpg|rpg|adventure|overworld|冒险|城镇'), preset: 'jrpg' },
  { re: kw('dungeon|boss|地牢|地下城|史诗战斗'), preset: 'dungeon' },
  { re: kw('爵士|jazz|bossa|bossa\\s*nova|beach|seaside|巴萨|海边|沙滩'), preset: 'bossanova' },
  { re: kw('rain|rainy|noir|雨夜|黑白电影'), preset: 'noir' },
  { re: kw('space|cosmic|galaxy|太空|宇宙|星空|漂浮'), preset: 'ambientSpace' },
  { re: kw('tropical|island|summer|热带|海岛|夏日|阳光'), preset: 'tropical' }
];

const INST_MAP = [
  [kw('电钢|electric\\s*piano|rhodes|ep'), 'epiano', 'melody'],
  [kw('钢琴|piano'), 'piano', 'melody'],
  [kw('古筝|筝|koto'), 'koto', 'melody'],
  [kw('木吉他|尼龙吉他|古典吉他|nylon'), 'nylon', 'accomp'],
  [kw('民谣吉他|钢弦|steel'), 'steel', 'accomp'],
  [kw('电吉他|过载|失真|rock\\s*guitar'), 'overdriveGuitar', 'melody'],
  [kw('爵士吉他|jazz\\s*guitar'), 'jazzGuitar', 'accomp'],
  [kw('萨克斯|sax'), 'altoSax', 'melody'],
  [kw('长笛|竹笛|笛子|flute'), 'flute', 'melody'],
  [kw('单簧管|黑管|clarinet'), 'clarinet', 'melody'],
  [kw('双簧管|oboe'), 'oboe', 'melody'],
  [kw('小提琴|violin'), 'violin', 'melody'],
  [kw('大提琴|cello'), 'cello', 'bass'],
  [kw('小号|trumpet'), 'trumpet', 'melody'],
  [kw('圆号|horn'), 'horn', 'counter'],
  [kw('手风琴|accordion'), 'accordion', 'melody'],
  [kw('竖琴|harp'), 'harp', 'accomp'],
  [kw('马林巴|木琴|marimba'), 'marimba', 'melody'],
  [kw('颤音琴|vibraphone'), 'vibraphone', 'melody'],
  [kw('钢片琴|八音盒|celesta|music\\s*box'), 'celesta', 'melody'],
  [kw('卡林巴|拇指琴|kalimba'), 'kalimba', 'counter'],
  [kw('拨弦|pizzicato'), 'pizzicato', 'accomp'],
  [kw('弦乐|strings'), 'strings', 'pad'],
  [kw('管风琴|风琴|organ'), 'organ', 'accomp'],
  [kw('合成主音|saw|lead'), 'sawLead', 'melody'],
  [kw('铺底|pad|氛围垫'), 'warmPad', 'pad'],
  [kw('合唱|choir'), 'choirPad', 'pad'],
  [kw('原声贝斯|立式贝斯|acoustic\\s*bass'), 'acousticBass', 'bass'],
  [kw('slap|打弦贝斯'), 'slapBass', 'bass'],
  [kw('合成贝斯|synth\\s*bass'), 'synthBass', 'bass'],
  [kw('808'), 'kit808', 'drums'],
  [kw('电子鼓|electronic'), 'electronicKit', 'drums'],
  [kw('重鼓|战鼓|大鼓|taiko'), 'powerKit', 'drums']
];

function compilePrompt(promptText) {
  const text = String(promptText || '').trim();
  const out = { instruments: {} };

  // 1. 匹配场景预设作为起点
  for (const r of SCENE_RULES) {
    if (r.re.test(text)) { out.preset = r.preset; break; }
  }

  // 2. 拍号识别
  if (kw('3\\s*[\\/拍]|三拍|华尔兹|圆舞曲|waltz').test(text)) {
    out.meter = 3;
    out.groove = 'waltz';
  } else if (kw('4\\s*[\\/拍]|四拍').test(text)) {
    out.meter = 4;
  }

  // 3. 速度 BPM 识别
  const bpmMatch = text.match(/(\d{2,3})\s*bpm/i);
  if (bpmMatch) {
    out.tempo = Math.max(40, Math.min(200, Number(bpmMatch[1])));
  } else if (kw('极快|狂飙|激烈|高燃|燃|急促').test(text)) {
    out.tempo = 136;
  } else if (kw('快一点|轻快|欢快|动感|活力').test(text)) {
    out.tempo = 116;
  } else if (kw('慢一点|舒缓|抒情|安静|助眠|极慢').test(text)) {
    out.tempo = 74;
  }

  // 4. 律动与调式识别
  if (kw('bossa|巴萨').test(text)) out.groove = 'bossa';
  else if (kw('trap|808').test(text)) out.groove = 'trap';
  else if (kw('boom\\s*bap|hip\\s*-?hop|说唱').test(text)) out.groove = 'boombap';
  else if (kw('舞曲|动次打次|4\\/4电音|four\\s*on\\s*the\\s*floor|fouronfloor').test(text)) out.groove = 'fourOnFloor';
  else if (kw('进行曲|行军').test(text)) out.groove = 'march';
  else if (kw('空灵|氛围|无律动').test(text)) out.groove = 'ambient';

  if (kw('五声|国风|中国风|古风|东方').test(text)) out.scale = 'penta';
  else if (kw('布鲁斯|蓝调|blues').test(text)) out.scale = 'blues';
  else if (kw('悲伤|忧郁|凄凉|小调').test(text)) out.scale = 'minor';
  else if (kw('治愈|温馨|温暖|阳光|明亮|大调').test(text)) { out.scale = 'penta'; out.chordMood = 'warm'; }
  else if (kw('欢快').test(text)) out.scale = 'major';

  // 5. 乐器自由提取（支持多主奏自动分配 melody + counter）
  let melAssigned = false;
  for (const [re, instId, role] of INST_MAP) {
    if (!re.test(text)) continue;
    if (role === 'melody') {
      if (!melAssigned) { out.instruments.melody = instId; melAssigned = true; }
      else if (!out.instruments.counter) out.instruments.counter = instId;
    } else {
      out.instruments[role] = instId;
    }
  }
  if (kw('不要鼓|无鼓|去掉鼓|no\\s*drums|drumless').test(text)) {
    out.instruments.drums = null;
  }
  if (kw('不要贝斯|无贝斯|no\\s*bass').test(text)) {
    out.instruments.bass = null;
  }

  // 6. 动态曲线识别
  if (kw('平稳|平缓|均匀|steady|flat').test(text)) out.arc = 'steady';
  else if (kw('渐强|递进|铺垫|build').test(text)) out.arc = 'build';
  else if (kw('波浪|起伏|wave').test(text)) out.arc = 'wave';
  else if (kw('drop|炸裂|直接进').test(text)) out.arc = 'drop';

  // 7. 短版 / 直接进高潮识别（短视频刚需）
  if (kw('高潮|副歌|hook|短视频|15\\s*秒|20\\s*秒|30\\s*秒|直接开始').test(text)) {
    out.structure = ['B', 'C'];
    out.hookOnly = true;
  }

  if (!Object.keys(out.instruments).length) delete out.instruments;
  return out;
}

/** 把 opt.prompt 编译结果并进参数：显式参数优先，乐器按角色合并；没给 mood 时用提示词匹配到的风格。
    CLI、MCP 和官网 /music/ 都走这一个函数，保证同一句话 + 同 seed 得到同一首曲子。 */
function applyPrompt(mood, opt) {
  opt = opt || {};
  if (!opt.prompt) return { mood, opt };
  const compiled = compilePrompt(opt.prompt);
  const mergedInst = Object.assign({}, compiled.instruments || {}, opt.instruments || {});
  const merged = Object.assign({}, compiled, opt, Object.keys(mergedInst).length ? { instruments: mergedInst } : {});
  delete merged.preset;
  return { mood: mood || compiled.preset, opt: merged };
}

module.exports = { compilePrompt, applyPrompt, SCENE_RULES };
