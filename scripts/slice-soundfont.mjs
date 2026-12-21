#!/usr/bin/env node
/* ============================================================================
   SFX Brew · 把 MS Basic.sf3 按乐器切成小 sf3，给官网 /music/ 按需加载
   ----------------------------------------------------------------------------
   node scripts/slice-soundfont.mjs [path/to/MS Basic.sf3]
   默认读 ~/.sfxbrew/soundfonts/MS Basic.sf3（npx sfxbrew music 第一次运行会下载它）。
   输出 sf/<别名>.sf3（node/sf2-core.js 的 ALIASES 里每个乐器一个）+ sf/manifest.json。
   采样保持原样（sf3 里本来就是 Ogg 压缩数据，只是拷过去），所以网页渲染和 Node 用整包渲染一模一样。
   超过 2 MB 的乐器（弦乐、钢琴、拨奏、温暖铺底）另出一份 sf/lite/<别名>.sf3 轻量版给手机：
   少一半到三分之二的采样点（相邻键位借用、移调），弦乐去掉起音层。声音略有不同，所以只在网页上可选，命令行永远用完整版。
   换了音色库版本（node/sf2.js 的 SF2_COMMIT）之后重跑一次，再提交 sf/。
   ==========================================================================*/
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { SoundBankLoader, BasicSoundBank } from 'spessasynth_core';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require('../node/sf2-core.js');
const src = process.argv[2] || path.join(os.homedir(), '.sfxbrew', 'soundfonts', 'MS Basic.sf3');
const OUT = path.join(ROOT, 'sf');

/* 乐器在网页上的中英文名和分类 */
const GROUPS = {
  keys: ['piano', 'brightPiano', 'epiano', 'fmEpiano', 'harpsichord', 'organ', 'accordion'],
  mallets: ['celesta', 'glockenspiel', 'musicBox', 'vibraphone', 'marimba', 'xylophone', 'tubularBells', 'dulcimer', 'kalimba'],
  guitars: ['nylon', 'steel', 'jazzGuitar', 'cleanGuitar', 'overdriveGuitar', 'distortionGuitar', 'banjo', 'sitar', 'shamisen', 'koto', 'harp'],
  bass: ['acousticBass', 'fingerBass', 'slapBass', 'synthBass', 'contrabass'],
  strings: ['violin', 'viola', 'cello', 'fiddle', 'pizzicato', 'strings', 'slowStrings', 'synthStrings'],
  winds: ['flute', 'panFlute', 'shakuhachi', 'ocarina', 'clarinet', 'oboe', 'altoSax', 'tenorSax', 'bagpipe', 'shanai'],
  brass: ['trumpet', 'trombone', 'tuba', 'horn', 'brass'],
  synth: ['squareLead', 'sawLead', 'newAgePad', 'warmPad', 'polysynth', 'choirPad', 'choir'],
  drums: ['standardKit', 'roomKit', 'powerKit', 'electronicKit', 'kit808', 'timpani', 'taiko', 'melodicTom', 'synthDrum']
};

/* 轻量版：按键位隔 step 组删采样，保留的组把键位范围扩过去；dropLayers 匹配到的预设层整层删掉 */
function makeLite(bank, { step, dropLayers }) {
  const p = bank.presets[0];
  if (dropLayers) for (let i = p.zones.length - 1; i >= 0; i--) if (dropLayers.test(p.zones[i].instrument.name)) p.deleteZone(i);
  new Set(p.zones.map(z => z.instrument)).forEach(inst => {
    const byVel = {};
    inst.zones.forEach(z => { const k = z.velRange.min + ':' + z.velRange.max; (byVel[k] = byVel[k] || []).push(z); });
    Object.values(byVel).forEach(zs => {
      /* 同一键位常有左右声道两个 zone：按键位分组，整组保留或整组删 */
      const slots = {};
      zs.forEach(z => { const k = z.keyRange.min + ':' + z.keyRange.max; (slots[k] = slots[k] || []).push(z); });
      const order = Object.values(slots).sort((a, b) => a[0].keyRange.min - b[0].keyRange.min);
      if (order.length < 6) return;
      const keep = order.filter((_, i) => i % step === 0), drop = order.filter((_, i) => i % step !== 0);
      const lastMax = order[order.length - 1][0].keyRange.max;
      keep.forEach((g, i) => { const nx = keep[i + 1]; g.forEach(z => { z.keyRange.max = nx ? nx[0].keyRange.min - 1 : Math.max(z.keyRange.max, lastMax); }); });
      drop.flat().forEach(z => { const idx = inst.zones.indexOf(z); if (idx >= 0) inst.deleteZone(idx, true); });
    });
  });
  bank.removeUnusedElements();
  bank.flush();
}
const LITE_OVER = 2e6;

await BasicSoundBank.ready;
const buf = fs.readFileSync(src);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const bank = SoundBankLoader.fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
/* 只清掉生成物，LICENSE.md（MS Basic 的版权声明，手动从 MuseScore 仓库拷来）留着 */
fs.mkdirSync(OUT, { recursive: true });
fs.readdirSync(OUT).filter(f => f !== 'LICENSE.md').forEach(f => fs.rmSync(path.join(OUT, f), { recursive: true, force: true }));
/* 写进切片的日期固定成源文件的，重跑脚本时文件逐字节不变 */
const FIXED_DATE = new Date('2020-05-13T00:00:00Z')   // MS Basic v0.2;

const group = {};
Object.entries(GROUPS).forEach(([g, list]) => list.forEach(k => { group[k] = g; }));
const manifest = { source: 'MuseScore MS Basic.sf3 (MIT)', sha256: sha, license: 'LICENSE.md', instruments: {} };
let total = 0;
for (const [alias, inst] of Object.entries(core.ALIASES)) {
  if (!group[alias]) throw new Error('add ' + alias + ' to GROUPS');
  const preset = core.findPreset(bank, inst);
  if (!preset) throw new Error('no preset for ' + alias);
  const nb = new BasicSoundBank();
  nb.soundBankInfo.name = 'SFX Brew slice: ' + alias;
  nb.soundBankInfo.creationDate = FIXED_DATE;
  nb.clonePreset(preset);
  nb.flush();
  const bytes = Buffer.from(nb.writeSF2({ writeDefaultModulators: true, writeExtendedLimits: true }));
  const file = alias + '.sf3';
  fs.writeFileSync(path.join(OUT, file), bytes);
  total += bytes.length;
  manifest.instruments[alias] = { file, bytes: bytes.length, preset: preset.name, program: inst.program, drums: !!inst.drums, group: group[alias] };
  if (bytes.length > LITE_OVER) {
    const lb = new BasicSoundBank();
    lb.soundBankInfo.name = 'SFX Brew light slice: ' + alias;
    lb.soundBankInfo.creationDate = FIXED_DATE;
    lb.clonePreset(preset);
    lb.flush();
    const strings = /String|Pizz/i.test(preset.name);
    makeLite(lb, strings ? { step: 3, dropLayers: /Att\d/i } : { step: 2 });
    const lbytes = Buffer.from(lb.writeSF2({ writeDefaultModulators: true, writeExtendedLimits: true }));
    fs.mkdirSync(path.join(OUT, 'lite'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'lite', file), lbytes);
    manifest.instruments[alias].lite = { file: 'lite/' + file, bytes: lbytes.length };
  }
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log('wrote ' + Object.keys(manifest.instruments).length + ' slices, ' + (total / 1e6).toFixed(1) + ' MB to sf/');
