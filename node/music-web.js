/* ============================================================================
   SFX Brew · 官网 /music/ 的渲染 Worker（源码；scripts/build-music-web.mjs 打包成 /musicworker.js）
   ----------------------------------------------------------------------------
   和 npx sfxbrew music 用的是同一份 prompt.js → band.js（编曲）→ sf2-core.js（SoundFont 渲染），
   区别只在音色库从哪来：这里按需下载 /sf/<乐器>.sf3 小切片，合并成一个音色库。
   切片里的采样和 MS Basic.sf3 完全相同，所以同一句提示词 + 同 seed，网页和命令行渲染出一样的声音。

   消息协议（主线程 → Worker）：
     { id, type: 'render', req: { style, prompt, seed, tempo, meter, instruments, groove, scale, stems, structure, hookOnly, lite } }
     { id, type: 'preview', instrument, lite }   试听一个乐器（短乐句）
   lite = true：大乐器用 /sf/lite/ 轻量版（手机省流量），声音和命令行略有不同。
   Worker → 主线程：
     { id, type: 'progress', stage: 'compose'|'load'|'render'|'stems', done, total }
     { id, type: 'done', wav, stems?, tracks, seconds, seed, bars, tempo, meter, style }   （wav/stems 是 ArrayBuffer，转移所有权）
     { id, type: 'error', message }
   ==========================================================================*/
'use strict';

const { SoundBankLoader, BasicSoundBank } = require('spessasynth_core');
const prompt = require('./prompt.js');
const band = require('./band.js');
const core = require('./sf2-core.js');
const { musicManifest } = require('./music-manifest.js');

const BASE = (self.location && new URL('/sf/', self.location.href).href) || '/sf/';
const sliceCache = new Map();   // file -> Promise<BasicSoundBank>
let manifestP = null;

function manifest() {
  if (!manifestP) manifestP = fetch(BASE + 'manifest.json').then(r => { if (!r.ok) throw new Error('manifest HTTP ' + r.status); return r.json(); });
  return manifestP;
}

/* 下载一个切片，流式汇报字节进度 */
/* 轻量版（lite）只有大乐器才有，其余用完整切片 */
const pick = (info, lite) => lite && info.lite ? info.lite : info;
async function fetchSlice(alias, lite, onBytes) {
  const m = await manifest();
  const info = m.instruments[alias];
  if (!info) throw new Error('Unknown instrument "' + alias + '"');
  const file = pick(info, lite).file;
  if (!sliceCache.has(file)) {
    sliceCache.set(file, (async () => {
      const res = await fetch(BASE + file);
      if (!res.ok) throw new Error(file + ' HTTP ' + res.status);
      let buf;
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader(), parts = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value); got += value.length;
          onBytes(alias, got);
        }
        buf = new Uint8Array(got);
        let o = 0;
        parts.forEach(p => { buf.set(p, o); o += p.length; });
      } else {
        buf = new Uint8Array(await res.arrayBuffer());
        onBytes(alias, buf.length);
      }
      await BasicSoundBank.ready;
      return SoundBankLoader.fromArrayBuffer(buf.buffer);
    })().catch(e => { sliceCache.delete(file); throw e; }));
  }
  return sliceCache.get(file);
}

/* 曲子用到的乐器（null = 关掉的声部）都下载好，合并成一个音色库 */
async function bankFor(aliases, post, lite) {
  const m = await manifest();
  const list = [...new Set(aliases.filter(a => a && typeof a === 'string'))];
  const unknown = list.filter(a => !m.instruments[a]);
  if (unknown.length) throw new Error('Unknown instrument: ' + unknown.join(', '));
  const size = a => pick(m.instruments[a], lite).bytes;
  const total = list.reduce((s, a) => s + size(a), 0), got = {};
  const tick = () => post({ type: 'progress', stage: 'load', done: Object.values(got).reduce((s, n) => s + n, 0), total });
  list.forEach(a => { if (sliceCache.has(pick(m.instruments[a], lite).file)) got[a] = size(a); });
  tick();
  const banks = await Promise.all(list.map(a => fetchSlice(a, lite, (al, n) => { got[al] = n; tick(); })));
  return BasicSoundBank.mergeSoundBanks(...banks);
}

async function render(req, post) {
  let mood = req.style || null;
  let opt = {
    seed: req.seed, prompt: req.prompt || undefined, tempo: req.tempo || undefined, meter: req.meter || undefined,
    groove: req.groove || undefined, scale: req.scale || undefined, instruments: req.instruments || undefined,
    structure: req.structure || undefined, hookOnly: req.hookOnly || undefined
  };
  if (opt.prompt) ({ mood, opt } = prompt.applyPrompt(mood, opt));
  if (mood && mood !== 'random' && !band.STYLES[mood]) throw new Error('Unknown style "' + mood + '"');
  post({ type: 'progress', stage: 'compose', done: 0, total: 1 });
  const plan = await band.composeBand(mood || 'vlogChill', opt);
  const bank = await bankFor(plan.tracks.map(t => t.instrument), post, !!req.lite);
  post({ type: 'progress', stage: 'render', done: 0, total: 1 });
  const r = await core.renderTracksWithBank(plan.tracks, {
    duration: plan.duration, tailSeconds: 0.05, loop: true, level: -18, stems: !!req.stems, sampleRate: 44100,
    onStem: (i, n) => post({ type: 'progress', stage: 'stems', done: i, total: n })
  }, bank);
  return {
    wav: r.wav, seconds: r.seconds, seed: plan.seed, bars: plan.bars, tempo: Math.round(60 / plan.beat), meter: plan.meter, beat: plan.beat,
    style: mood || 'vlogChill', opt: { tempo: opt.tempo, meter: opt.meter, groove: opt.groove, scale: opt.scale, instruments: opt.instruments },
    tracks: plan.tracks.map(t => ({ name: t.name, instrument: t.instrument, notes: t.notes })),
    stems: r.stems ? r.stems.map(s => ({ name: s.name, instrument: s.instrument, wav: s.wav })) : null,
    /* 分轨 ZIP 里的 sfxbrew-music.json；文件名和 musicpage.js 打包时一致：<声部>-<乐器>.wav */
    manifest: r.stems ? musicManifest({ style: mood || 'vlogChill', seed: plan.seed, beat: plan.beat, meter: plan.meter, bars: plan.bars, seconds: r.seconds, prompt: req.prompt },
      r.stems.map(s => ({ name: s.name, instrument: s.instrument, file: s.name + '-' + s.instrument + '.wav' })), 'mix.wav') : null
  };
}

/* 试听：一个乐器弹一小段上行琶音（鼓组弹一小节节奏） */
async function preview(alias, lite) {
  const m = await manifest(), info = m.instruments[alias];
  if (!info) throw new Error('Unknown instrument "' + alias + '"');
  const bank = await bankFor([alias], () => {}, lite);
  const b = 0.22;
  const notes = info.drums
    ? [36, 42, 38, 42, 36, 36, 38, 46].map((midi, i) => ({ time: i * b, dur: b, midi, vel: 0.8 }))
    : (info.group === 'bass' ? [36, 43, 48, 43, 36] : [60, 64, 67, 72, 67, 64, 60]).map((midi, i, a) => ({ time: i * b, dur: i === a.length - 1 ? 1.2 : b * 0.95, midi, vel: 0.8 }));
  const r = await core.renderTracksWithBank([{ name: alias, instrument: alias, notes, reverb: 0.25 }], { tailSeconds: 1.2, sampleRate: 44100 }, bank);
  return { wav: r.wav, seconds: r.seconds };
}

self.onmessage = async e => {
  const { id, type } = e.data || {};
  const post = (msg, transfer) => self.postMessage(Object.assign({ id }, msg), transfer || []);
  try {
    if (type === 'render') {
      const r = await render(e.data.req || {}, post);
      post(Object.assign({ type: 'done' }, r), [r.wav].concat(r.stems ? r.stems.map(s => s.wav) : []));
    } else if (type === 'preview') {
      const r = await preview(e.data.instrument, !!e.data.lite);
      post({ type: 'done', wav: r.wav, seconds: r.seconds }, [r.wav]);
    } else if (type === 'styles') {
      const styles = {};
      Object.entries(band.STYLES).forEach(([k, s]) => { styles[k] = { desc: s.desc, tempo: s.tempo, instruments: s.instruments }; });
      post({ type: 'done', styles });
    }
  } catch (err) {
    post({ type: 'error', message: String(err && err.message || err) });
  }
};
