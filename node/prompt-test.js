/* SFX Brew · 提示词编译和配乐路由自测（不渲染音频，几毫秒跑完） */
'use strict';

const assert = require('assert');
const { compilePrompt } = require('./prompt.js');
const lib = require('./lib.js');

/* 英文关键词按整词匹配，不再被别的单词里的子串误触发 */
assert.notStrictEqual(compilePrompt('rain at night').preset, 'techReview', 'rain must not match "ai"');
assert.strictEqual(compilePrompt('rain at night').preset, 'noir');
assert.ok(!(compilePrompt('epic orchestral battle').instruments || {}).melody, 'epic must not match "ep" (epiano)');
assert.strictEqual(compilePrompt('bossa nova by the beach').preset, 'bossanova', 'bossa must not match "boss"');
assert.strictEqual(compilePrompt('final boss fight').preset, 'dungeon');
assert.ok(!compilePrompt('dreamy synthwave').arc, 'synthwave must not match "wave" arc');
assert.ok(!(compilePrompt('a sharp thorn, organic and pleaded').instruments), 'sharp/thorn/organic/pleaded are not harp/horn/organ/lead');
assert.ok(!compilePrompt('a building on flatland').arc, 'building/flatland are not build/flat arcs');
assert.strictEqual(compilePrompt('techno beat').preset, undefined, 'techno is not tech');

/* 整词仍然命中，含复数和大小写 */
assert.strictEqual(compilePrompt('AI product launch').preset, 'techReview');
assert.strictEqual(compilePrompt('cyberpunk city').preset, 'cyberpunk');
assert.strictEqual(compilePrompt('EP and Pianos').instruments.melody, 'epiano');
assert.strictEqual(compilePrompt('EP and Pianos').instruments.counter, 'piano');
assert.strictEqual(compilePrompt('jazz with horns, no drums').instruments.counter, 'horn');
assert.strictEqual(compilePrompt('jazz with horns, no drums').instruments.drums, null);
assert.strictEqual(compilePrompt('slow build').arc, 'build');
assert.strictEqual(compilePrompt('hip hop 90 bpm').groove, 'boombap');
assert.strictEqual(compilePrompt('hip hop 90 bpm').tempo, 90);
assert.strictEqual(compilePrompt('wuxia sword duel').preset, 'wuxiaHero');

/* 中文没有词边界，照旧按子串匹配；中英混写也能命中 */
assert.strictEqual(compilePrompt('B站AI产品评测，直接高潮30秒').preset, 'techReview');
assert.strictEqual(compilePrompt('B站AI产品评测，直接高潮30秒').hookOnly, true);
assert.strictEqual(compilePrompt('学习用lofi，不要鼓').preset, 'lofi');
assert.strictEqual(compilePrompt('治愈系Vlog，三拍子，钢琴和木吉他').meter, 3);
assert.deepStrictEqual(compilePrompt('治愈系Vlog，三拍子，钢琴和木吉他').instruments, { melody: 'piano', accomp: 'nylon' });

/* 路由：老的合成器风格不会再被送进 band 变成 lofi */
assert.strictEqual(lib.musicEngine('calm', {}), 'synth');
assert.strictEqual(lib.musicEngine('calm', { tempo: 90, meter: 3 }), 'synth', 'tempo/meter stay on the synth engine');
assert.strictEqual(lib.musicEngine('epic', { seed: 4, volume: 0.5 }), 'synth');
assert.throws(() => lib.musicEngine('calm', { stems: true }), /synth engine.*stems/);
assert.throws(() => lib.musicEngine('battle', { instruments: { melody: 'koto' } }), /instruments/);
assert.throws(() => lib.musicEngine('fantasy', { prompt: 'epic' }), /prompt/);
assert.strictEqual(lib.musicEngine('calm', { tracks: [] }), 'band', 'custom tracks always go to the band engine');
assert.strictEqual(lib.musicEngine('lofi', {}), 'band');
assert.strictEqual(lib.musicEngine('random', {}), 'band');
assert.strictEqual(lib.musicEngine(undefined, { groove: 'waltz' }), 'band');
assert.strictEqual(lib.musicEngine('wuxiaHero', { stems: true, tempo: 120 }), 'band');
assert.rejects(lib.renderMusic('calm', { stems: true }), /synth engine/).then(() => console.log('prompt-test ok'));

/* applyPrompt：CLI、MCP 和网页共用；显式参数优先，乐器按声部合并 */
const ap = require('./prompt.js').applyPrompt;
assert.deepStrictEqual(ap(undefined, { prompt: 'wuxia, flute', instruments: { drums: null }, seed: 3 }),
  { mood: 'wuxiaHero', opt: { prompt: 'wuxia, flute', instruments: { melody: 'flute', drums: null }, seed: 3 } });
assert.strictEqual(ap('lofi', { prompt: 'wuxia' }).mood, 'lofi', 'an explicit style wins over the prompt');
assert.strictEqual(ap('lofi', { prompt: '120 bpm', tempo: 90 }).opt.tempo, 90, 'explicit tempo wins');
