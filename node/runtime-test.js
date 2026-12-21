/* SFX Brew · runtime/sfxbrew-music.js 自测：时间量化、强度分层，用假的 AudioContext 检查切曲排程 */
'use strict';

const assert = require('assert');
const M = require('../runtime/sfxbrew-music.js');

/* 网格：从 start 起每 step 秒一格，取 now 之后最近的一格 */
assert.strictEqual(M.nextGrid(0.3, 0, 1), 1);
assert.strictEqual(M.nextGrid(1.0, 0, 1), 1, 'exactly on the line stays');
assert.strictEqual(M.nextGrid(0.999, 0, 1), 1);
assert.strictEqual(M.nextGrid(-2, 0, 1), 0, 'never before start');
const cue = { tempo: 120, meter: 4, startedAt: 10, loopStart: 0, loopEnd: 16 };   // beat 0.5 s, bar 2 s
assert.strictEqual(M.quantize(10.1, cue, 'beat'), 10.5);
assert.strictEqual(M.quantize(10.1, cue, 'bar'), 12);
assert.strictEqual(M.quantize(10.1, cue, 'loop'), 26);
assert.strictEqual(M.quantize(10.1, cue, 'now'), 10.1);
assert.strictEqual(M.quantize(10.1, null, 'bar'), 10.1, 'nothing playing: start now');

/* 强度：0 层一直在；其他层从自己的阈值起 0.15 内淡入 */
assert.strictEqual(M.layerGain({ intensity: 0 }, 0), 1);
assert.strictEqual(M.layerGain({ intensity: 0.45 }, 0.3), 0);
assert.strictEqual(M.layerGain({ intensity: 0.45 }, 0.6), 1);
assert.ok(Math.abs(M.layerGain({ intensity: 0.45, volume: 0.5 }, 0.525) - 0.25) < 1e-9);

/* 假 AudioContext：记录 start / 自动化，不出声 */
function fakeCtx() {
  const log = [];
  const param = v => ({ value: v, cancelScheduledValues() {}, setValueAtTime(x, t) { log.push(['set', x, t]); }, linearRampToValueAtTime(x, t) { log.push(['ramp', x, t]); } });
  const node = () => ({ gain: param(1), connect() {}, disconnect() {} });
  return {
    log, state: 'running', currentTime: 0, destination: {}, onstatechange: null,
    createGain: node,
    createBufferSource() { const s = { connect() {}, start(at, off) { log.push(['start', s.buffer.name, at, off]); }, stop(at) { log.push(['stop', s.buffer.name, at]); } }; return s; },
    resume() { return Promise.resolve(); }
  };
}
(async () => {
  const ctx = fakeCtx();
  const m = M.create({ context: ctx, autoUnlock: false });
  const buf = name => ({ name, duration: 16 });
  /* load() 接受清单对象；把解码换成假的 */
  global.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  ctx.decodeAudioData = (ab, res) => res(buf('x'));
  const man = { tempo: 120, meter: 4, seconds: 16, loop: { start: 0, end: 16 }, layers: [{ name: 'pad', file: 'pad.wav', intensity: 0 }, { name: 'drums', file: 'drums.wav', intensity: 0.45 }] };
  await m.load('town', man, { base: 'http://x/' });
  await m.load('battle', Object.assign({}, man, { tempo: 150 }), { base: 'http://x/' });
  assert.deepStrictEqual(m.cues.sort(), ['battle', 'town']);
  m.play('town', { intensity: 0.2 });
  const starts = ctx.log.filter(e => e[0] === 'start');
  assert.strictEqual(starts.length, 2, 'every layer starts');
  assert.ok(starts.every(s => s[2] === starts[0][2]), 'layers start sample-locked');
  assert.strictEqual(m.playing, 'town');
  ctx.currentTime = 3.1;                       // town started at 0.05: bars at 2.05, 4.05 ...
  m.play('battle', { at: 'bar', fade: 1 });
  const bstarts = ctx.log.filter(e => e[0] === 'start').slice(2);
  assert.ok(Math.abs(bstarts[0][2] - 4.05) < 1e-9, 'switch lands on the next bar line, got ' + bstarts[0][2]);
  assert.ok(ctx.log.some(e => e[0] === 'stop' && Math.abs(e[2] - 5.1) < 1e-9), 'old cue stops after the crossfade');
  assert.strictEqual(m.playing, 'battle');
  m.setIntensity(1);
  assert.strictEqual(m.intensity, 1);
  m.stop();
  assert.strictEqual(m.playing, null);
  /* 音频还锁着时：play 先记下，解锁后再开始 */
  const ctx2 = fakeCtx(); ctx2.state = 'suspended'; ctx2.decodeAudioData = ctx.decodeAudioData;
  const m2 = M.create({ context: ctx2, autoUnlock: false });
  await m2.load('town', man, { base: 'http://x/' });
  m2.play('town');
  assert.strictEqual(ctx2.log.filter(e => e[0] === 'start').length, 0, 'nothing starts while locked');
  ctx2.state = 'running'; m2.unlock();
  assert.strictEqual(ctx2.log.filter(e => e[0] === 'start').length, 2, 'starts on unlock');
  console.log('runtime-test ok');
})().catch(e => { console.error(e); process.exit(1); });
