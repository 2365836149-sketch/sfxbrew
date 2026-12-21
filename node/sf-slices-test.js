/* SFX Brew · 官网 /sf/ 乐器切片自测：切片合并后渲染，必须和整包 MS Basic.sf3 逐采样相同。
   本机还没下载过音色库（~/.sfxbrew/soundfonts/MS Basic.sf3）时跳过。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { SoundBankLoader, BasicSoundBank } = require('spessasynth_core');
const core = require('./sf2-core.js');
const band = require('./band.js');

const FULL = process.env.SFXBREW_SF2 || path.join(os.homedir(), '.sfxbrew', 'soundfonts', 'MS Basic.sf3');
const SF = path.join(__dirname, '..', 'sf');
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

/* 循环折回：长度之后的部分加回开头；WAV 带 smpl 循环点 */
{
  const [a] = core.foldTail([Float32Array.from([1, 2, 3, 4, 0.5, 0.25])], 4);
  assert.deepStrictEqual(Array.from(a), [1.5, 2.25, 3, 4]);
  const w = new Uint8Array(core.encodeWav([new Float32Array(10), new Float32Array(10)], 44100, true));
  assert.strictEqual(new TextDecoder().decode(w.subarray(44 + 40, 48 + 40)), 'smpl');
}

(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(SF, 'manifest.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(manifest.instruments).sort(), Object.keys(core.ALIASES).sort(), 'one slice per alias');
  Object.values(manifest.instruments).forEach(i => {
    assert.ok(fs.statSync(path.join(SF, i.file)).size === i.bytes, i.file + ' size matches manifest');
    if (i.bytes > 2e6) assert.ok(i.lite, i.file + ' over 2 MB has a light version');
    if (i.lite) assert.ok(fs.statSync(path.join(SF, i.lite.file)).size === i.lite.bytes && i.lite.bytes < i.bytes * 0.6, i.lite.file + ' is much smaller');
  });
  assert.ok(fs.existsSync(path.join(SF, 'LICENSE.md')), 'MS Basic license notice is shipped');
  if (!fs.existsSync(FULL)) { console.log('sf-slices-test: manifest ok; skipped render compare (no ' + FULL + ')'); return; }
  await BasicSoundBank.ready;
  const full = SoundBankLoader.fromArrayBuffer(ab(fs.readFileSync(FULL)));
  for (const style of ['wuxiaHero', 'synthwave', 'noir']) {
    const plan = await band.composeBand(style, { seed: 5, structure: ['A'] });
    const names = [...new Set(plan.tracks.map(t => t.instrument))];
    const merged = BasicSoundBank.mergeSoundBanks(...names.map(n => SoundBankLoader.fromArrayBuffer(ab(fs.readFileSync(path.join(SF, n + '.sf3')))))) ;
    const o = { duration: plan.duration, tailSeconds: 0.05 };
    const a = await core.renderSinglePass(plan.tracks, o, full), b = await core.renderSinglePass(plan.tracks, o, merged);
    for (let c = 0; c < 2; c++) for (let i = 0; i < a.channels[c].length; i++) if (a.channels[c][i] !== b.channels[c][i]) assert.fail(style + ': slices differ from the full SoundFont at sample ' + i);
  }
  console.log('sf-slices-test: ' + Object.keys(manifest.instruments).length + ' slices, renders identical to the full SoundFont');
})().catch(e => { console.error(e); process.exit(1); });
