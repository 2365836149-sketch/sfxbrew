#!/usr/bin/env node
/* ============================================================================
   SFX Brew · 把 MS Basic.sf3 按乐器切成小 sf3，给官网 /music/ 按需加载
   ----------------------------------------------------------------------------
   node scripts/slice-soundfont.mjs [path/to/MS Basic.sf3]
   默认读 ~/.sfxbrew/soundfonts/MS Basic.sf3（npx sfxbrew music 第一次运行会下载它）。
   输出 sf/<别名>.sf3（node/sf2-core.js 的 ALIASES 里每个乐器一个）+ sf/manifest.json。
   采样保持原样（sf3 里本来就是 Ogg 压缩数据，只是拷过去），所以网页渲染和 Node 用整包渲染一模一样。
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

const buf = fs.readFileSync(src);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const bank = SoundBankLoader.fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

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
  nb.clonePreset(preset);
  nb.flush();
  const bytes = Buffer.from(nb.writeSF2({ writeDefaultModulators: true, writeExtendedLimits: true }));
  const file = alias + '.sf3';
  fs.writeFileSync(path.join(OUT, file), bytes);
  total += bytes.length;
  manifest.instruments[alias] = { file, bytes: bytes.length, preset: preset.name, program: inst.program, drums: !!inst.drums, group: group[alias] };
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log('wrote ' + Object.keys(manifest.instruments).length + ' slices, ' + (total / 1e6).toFixed(1) + ' MB to sf/');
