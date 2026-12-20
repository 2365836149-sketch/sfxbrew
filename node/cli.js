#!/usr/bin/env node
/* SFX Brew · 命令行：npx sfxbrew coin --out sfx/coin.wav */
'use strict';

/* `sfxbrew mcp` 启动 MCP 服务器（MCP Registry 用 npx sfxbrew mcp 启动；sfxbrew-mcp 也一样） */
if (process.argv[2] === 'mcp') { require('./mcp.js'); return; }

const fs = require('fs');
const path = require('path');
const lib = require('./lib.js');

const HELP = `sfxbrew — procedural game sound effects, rendered locally

Usage:
  sfxbrew list [--json]                  list presets
  sfxbrew <preset> [options]             generate sound(s) from a preset
  sfxbrew render <patch.json> --out f.wav  render a custom patch
  sfxbrew pack <preset> [--out dir]      game-engine pack: WAV variations + Godot .tres,
                                         Unity script, web JS, README (add --loop for loops)
  sfxbrew music list                     list music moods and stingers
  sfxbrew music <mood> [options]         compose and render a seamless music loop (stereo WAV)
  sfxbrew music --prompt "<text>"        describe the music in English or Chinese (SoundFont band)
  sfxbrew stinger <name> [--out f.wav]   render a short musical stinger (victory, guilt ...)
  sfxbrew process <files|folders...>     clean up ANY audio for a game: loudness, trim, slice,
                                         loop, rename, convert, audio sprite (see below)
  sfxbrew analyze <files|folders...>     loudness (LUFS), peak, length, silence at start/end
  sfxbrew vfx list                       list 2D effects and colour palettes
  sfxbrew vfx <effect|file.json> [opts]  2D effect as sprite sheet + frames + Godot/Phaser/Pixi/
                                         GameMaker files, optionally with the matching sound;
                                         a .json file is your own effect built from layers
  sfxbrew vfx layers [--json]            the layer types and their parameters
  sfxbrew mcp                            run the MCP server (stdio)

Options:
  --out <file.wav>     output file (default: ./<preset>.wav)
  --count <n>          generate n variants: <name>-01.wav, <name>-02.wav ...
  --seed <n>           reproducible result (printed after every run)
  --mutate <0-1>       small random tweak on top of the seeded result
  --loop <seconds>     seamless loop of about this length (ambience: rain, wind, campfire,
                       stream, caveDrip, thunder, chime, drum, monsterGrowl). WAV carries a loop point
  --js <file.js>       also write a drop-in JavaScript file that plays the sound(s)
  --json               machine-readable output (paths, seeds, patches)

Music options (sfxbrew music):
  --prompt "<text>"    e.g. "wuxia sword duel, koto and flute" or "治愈系，钢琴，不要鼓"
  --tempo <bpm>        40-200 (every mood);  --meter 3|4
  --instruments <list> SoundFont styles only: melody=koto,counter=flute,drums=none
  --groove <name>      boombap, fourOnFloor, waltz, march, trap, bossa, ambient
  --scale <name>       major, minor, penta, pentaMinor, dorian, phrygian, blues, harmonicMinor, miyako
  --stems <dir>        also write one WAV per track (SoundFont styles)

Process options (wav/mp3/ogg/flac in; WAV out needs nothing, MP3/OGG out need ffmpeg):
  --out <dir>          output folder (default ./processed); inputs are never overwritten
  --lufs <n>           make every clip this loud (integrated LUFS; about -20 for one-shot SFX)
  --limit              peak limiter (max 6 dB) so loud targets are reached; else gain stops at --peak
  --peak <dB>          peak ceiling, default -1 dBFS
  --trim               cut silence at start and end (keeps 5 ms before, 50 ms after)
  --slice              split each file at silences into separate clips
  --threshold <dB>     what counts as silence, default -50 dBFS (--min-silence 0.15 s)
  --fade-in/--fade-out <ms>   short fades against clicks
  --loop               mark as loop (WAV smpl chunk); --loop-crossfade <ms> also makes it seamless
  --mono | --stereo    channel count;  --rate <hz> default 44100;  --bits 16|24
  --name <base>        rename outputs to base-01, base-02 ...
  --format wav|mp3|ogg output format (default wav)
  --sprite <name>      join all clips into one <name>.wav + <name>.json (Howler.js sprite map)
  --recursive          look into sub-folders;  --overwrite  replace existing outputs

Effect options:
  --style hd|pixel     smooth glow (128 px) or pixel art (48 px, 5 colours)
  --size <px>          frame size;  --frames <n>  frame count;  --speed <x>  1.5 = faster
  --palette <name>     fire, ice, thunder, dark, holy, poison, blood, jade, or 4 colours
                       "#ffffff,#bff4ff,#4fd2ff,#1a5cff" (core, light, mid, dark)
  --variants <n>       several variations (different particles) in one pack
  --mutate <0-1>       with --variants: also tweak the layer parameters of each variation
  --scale <n>          pixel style: enlarge n times with hard edges
  --sound [preset]     add the matching sound (same name, or the preset you give)

Examples:
  npx sfxbrew coin --out assets/sfx/coin.wav
  npx sfxbrew swordQi --count 5 --out assets/sfx/sword.wav
  npx sfxbrew hit --seed 42 --js src/sfx.js
  npx sfxbrew rain --loop 30 --out assets/sfx/rain-loop.wav
  npx sfxbrew pack swordQi --count 8 --out assets/sfx
  npx sfxbrew pack campfire --loop 20 --out assets/sfx
  npx sfxbrew music medieval --count 3 --out music/town.wav   # three different town pieces
  npx sfxbrew music --prompt "jrpg overworld, flute and harp" --seed 7 --stems music/stems
  npx sfxbrew stinger guiltChild --out music/guilt-child.wav
  npx sfxbrew process raw/footsteps.wav --slice --trim --lufs -20 --limit --name step --out assets/sfx
  npx sfxbrew process downloads/ --lufs -18 --limit --format ogg --out assets/sfx
  npx sfxbrew process ui/ --trim --lufs -18 --sprite ui --out web/audio
  npx sfxbrew analyze assets/sfx
  npx sfxbrew vfx swordQi --sound --out assets/fx
  npx sfxbrew vfx hit --style pixel --palette ice --variants 3 --scale 2 --out assets/fx
`;

const BOOL = new Set(['json', 'help', 'trim', 'slice', 'limit', 'mono', 'stereo', 'recursive', 'overwrite']);

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2), next = argv[i + 1];
      if (BOOL.has(k) || next == null || next.startsWith('--')) o[k] = true; else { o[k] = next; i++; }
    } else o._.push(a);
  }
  return o;
}

/* sfxbrew music 的参数 -> lib.renderMusic 的 opt（和 MCP generate_music 同名同义） */
function musicOpts(o) {
  const str = k => typeof o[k] === 'string' ? o[k] : undefined;
  const opt = { prompt: str('prompt'), groove: str('groove'), scale: str('scale'), volume: o.volume != null ? parseFloat(o.volume) : null };
  if (str('tempo')) opt.tempo = Math.max(40, Math.min(200, parseFloat(o.tempo)));
  if (str('meter')) opt.meter = parseInt(o.meter, 10) === 3 ? 3 : 4;
  if (str('instruments')) {
    opt.instruments = {};
    o.instruments.split(',').forEach(kv => { const [k, v] = kv.split('=').map(x => x.trim()); if (k) opt.instruments[k] = !v || v === 'none' || v === 'null' ? null : v; });
  }
  if (o.stems) opt.stems = true;
  return opt;
}

async function main() {
  const o = args(process.argv.slice(2));
  const cmd = o._[0];
  if (!cmd || o.help || cmd === 'help') { process.stdout.write(HELP); return; }

  if (cmd === 'list') {
    const list = lib.listPresets();
    if (o.json) { console.log(JSON.stringify(list, null, 2)); return; }
    for (const g of ['east', 'general']) {
      console.log(g === 'east' ? '\nEastern' : '\nGeneral');
      list.filter(p => p.group === g).forEach(p => console.log('  ' + p.id.padEnd(13) + (p.loopable ? '[loop] ' : '') + p.description));
    }
    return;
  }

  if (cmd === 'process' || cmd === 'analyze') {
    const proc = require('./process.js');
    const inputs = o._.slice(1);
    if (!inputs.length) throw new Error(cmd + ' needs files or folders, e.g. sfxbrew ' + cmd + ' raw/');
    const num = (k, d) => o[k] != null && o[k] !== true ? parseFloat(o[k]) : d;
    if (cmd === 'analyze') {
      const r = await proc.analyzeAudio(inputs, { recursive: o.recursive, threshold: num('threshold', -50) });
      if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
      const f = v => v == null ? '-inf' : String(v);
      console.log('LUFS'.padStart(7) + 'peak'.padStart(7) + '  length  silence start/end  file');
      r.forEach(x => console.log(f(x.lufs).padStart(7) + f(x.peakDb).padStart(7) + (x.seconds.toFixed(2) + ' s').padStart(8) + ('  ' + x.leadingSilence.toFixed(2) + ' / ' + x.trailingSilence.toFixed(2) + ' s').padEnd(19) + '  ' + path.relative('.', x.file) + (x.channels > 1 ? '  (' + x.channels + ' ch, ' + x.sampleRate + ' Hz)' : '  (' + x.sampleRate + ' Hz)') + (x.clippedSamples ? '  CLIPPED x' + x.clippedSamples : '')));
      return;
    }
    const r = await proc.processAudio(inputs, {
      outDir: o.out || 'processed', lufs: num('lufs', null), peak: num('peak', -1), limit: o.limit,
      trim: o.trim, slice: o.slice, threshold: num('threshold', -50), minSilence: num('min-silence', 0.15),
      fadeIn: num('fade-in', 0), fadeOut: num('fade-out', 0), loop: !!o.loop || o['loop-crossfade'] != null, loopCrossfade: num('loop-crossfade', 0),
      channels: o.mono ? 1 : o.stereo ? 2 : null, rate: num('rate', 44100), bits: num('bits', 16),
      name: o.name || null, format: o.format || 'wav', sprite: o.sprite || null, recursive: o.recursive, overwrite: o.overwrite
    });
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
    const f = v => v == null ? '-inf' : String(v);
    r.files.forEach(x => {
      if (x.skipped) { console.log('skipped ' + path.relative('.', x.source) + ': ' + x.skipped); return; }
      console.log((x.file ? path.relative('.', x.file) : (x.id + ' @ ' + x.start + ' s')) + '  ' + f(x.before.lufs) + ' → ' + f(x.after.lufs) + ' LUFS, peak ' + f(x.after.peakDb) + ' dB, ' + x.after.seconds + ' s' + (x.notes.length ? '  (' + x.notes.join('; ') + ')' : ''));
    });
    if (r.sprite) console.log('sprite: ' + path.relative('.', r.sprite.audio) + ' + ' + path.relative('.', r.sprite.json) + ' (' + r.sprite.clips + ' clips, ' + r.sprite.seconds + ' s)');
    return;
  }

  if (cmd === 'vfx') {
    const V = require('../vfx.js');
    const name = o._[1] || (cmd === 'music' && o.prompt ? null : undefined);
    if (name === undefined || name === 'list') {
      console.log('\nEffects (sfxbrew vfx <effect>)');
      V.LIST.forEach(k => console.log('  ' + k.padEnd(13) + V.EFFECTS[k].label + '  (' + V.EFFECTS[k].patch.frames + ' frames' + (V.EFFECTS[k].patch.loop ? ', loop' : '') + ')'));
      console.log('\nYour own effect: sfxbrew vfx my-effect.json   (layers: sfxbrew vfx layers)');
      console.log('\nPalettes (--palette)\n  ' + Object.keys(V.THEMES).join(', '));
      return;
    }
    if (name === 'layers') {
      const d = V.describe();
      if (o.json) { console.log(JSON.stringify(d, null, 2)); return; }
      console.log('\n' + d.coordinates + '\n');
      Object.entries(d.layers).forEach(([k, L]) => console.log('  ' + k.padEnd(8) + L.doc + '\n' + ' '.repeat(10) + Object.keys(L.params).join(', ')));
      console.log('\nEvery layer also takes: ' + Object.keys(d.common).join(', ') + '\nFull reference with ranges: sfxbrew vfx layers --json');
      return;
    }
    const num = k => o[k] != null && o[k] !== true ? parseFloat(o[k]) : undefined;
    const pal = typeof o.palette === 'string' && o.palette.includes('#') ? o.palette.split(',').map(x => x.trim()) : o.palette;
    let patch = null, effect = name;
    if (/\.json$/i.test(name)) { patch = JSON.parse(require('fs').readFileSync(name, 'utf8')); effect = patch.name || path.basename(name).replace(/(\.vfx)?\.json$/i, ''); }
    const r = await require('./vfx-export.js').exportVfx({
      effect, patch, outDir: o.out || '.', style: o.style, size: num('size'), frames: num('frames'), seed: num('seed'), mutate: num('mutate'),
      variants: num('variants'), palette: pal === true ? undefined : pal, speed: num('speed'), scale: num('scale'), withSound: o.sound
    });
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
    const nm = path.basename(r.folder).replace(/^sfxbrew-vfx-/, '');
    console.log(path.relative('.', r.folder) + '/');
    r.variants.forEach(v => console.log('  ' + path.relative(r.folder, v.sheet) + '  (' + v.frames + ' frames, ' + v.size + ' px, ' + v.fps + ' fps' + (v.loop ? ', loop' : '') + ', seed ' + v.seed + ')'));
    console.log('  godot/' + nm + '.tscn, ' + r.variants.map(v => path.basename(v.atlas)).join(', ') + ', frames/, preview/, patch/' + (r.sound.length ? ', wav/ (' + r.sound.length + ' sounds)' : '') + ', README.txt');
    return;
  }

  if (cmd === 'music' || cmd === 'stinger') {
    const name = o._[1] || (cmd === 'music' && o.prompt ? null : undefined);
    if (name === undefined || name === 'list') {
      console.log('\nMusic moods (sfxbrew music <mood>)');
      Object.entries(lib.MUSIC_META).forEach(([k, d]) => console.log('  ' + k.padEnd(14) + d));
      console.log('\nStingers (sfxbrew stinger <name>)');
      Object.entries(lib.STINGER_META).forEach(([k, d]) => console.log('  ' + k.padEnd(14) + d));
      return;
    }
    const count = Math.max(1, Math.min(20, parseInt(o.count || '1', 10)));
    const out = o.out || (name || 'music') + '.wav', base = o.seed != null ? parseInt(o.seed, 10) : null, results = [];
    for (let i = 0; i < count; i++) {
      const file = count === 1 ? out : out.replace(/(\.wav)?$/i, '-' + String(i + 1).padStart(2, '0') + '.wav');
      const r = cmd === 'music' ? await lib.renderMusic(name, Object.assign(musicOpts(o), { seed: base == null ? null : base + i }))
        : await lib.renderStinger(name);
      const item = { file: lib.writeFile(file, r.bytes), seconds: +r.seconds.toFixed(2), seed: r.seed };
      if (typeof o.stems === 'string' && r.stems) {
        /* 分轨 + sfxbrew-music.json（运行时 runtime/sfxbrew-music.js 读它，按强度叠层、按小节切曲） */
        const pre = count > 1 ? 'p' + (i + 1) + '-' : '';
        item.stems = r.stems.map(st => lib.writeFile(path.join(o.stems, pre + st.name + '.wav'), st.bytes));
        const man = require('./music-manifest.js').musicManifest({ style: r.style, seed: r.seed, beat: r.beat, meter: r.meter, bars: r.bars, seconds: r.seconds, prompt: o.prompt },
          r.stems.map(st => ({ name: st.name, instrument: st.instrument, file: pre + st.name + '.wav' })));
        item.manifest = lib.writeFile(path.join(o.stems, pre + 'sfxbrew-music.json'), Buffer.from(JSON.stringify(man, null, 1) + '\n'));
      }
      results.push(item);
    }
    if (o.json) { console.log(JSON.stringify(results, null, 2)); return; }
    results.forEach(r => console.log(r.file + '  (' + r.seconds + ' s' + (r.seed != null ? ', seed ' + r.seed : '') + ')' + (r.stems ? '\n  stems: ' + r.stems.map(f => path.relative('.', f)).join(', ') + '\n  manifest for runtime/sfxbrew-music.js: ' + path.relative('.', r.manifest) : '')));
    return;
  }

  const loopSec = o.loop != null ? Math.max(3, Math.min(120, parseFloat(o.loop === true ? '10' : o.loop))) : 0;

  if (cmd === 'pack') {
    const preset = o._[1];
    if (!preset) throw new Error('pack needs a preset, e.g. sfxbrew pack swordQi');
    const r = await lib.exportPack({ preset, count: o.count ? parseInt(o.count, 10) : null, loopSeconds: loopSec, seed: o.seed != null ? parseInt(o.seed, 10) : null, outDir: o.out || '.' });
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
    console.log(r.folder + '/');
    r.files.forEach(f => console.log('  ' + path.relative(r.folder, f)));
    return;
  }

  let items = [];
  if (cmd === 'render') {
    const file = o._[1];
    if (!file) throw new Error('render needs a patch JSON file');
    const patch = lib.validatePatch(JSON.parse(fs.readFileSync(file, 'utf8')));
    items.push({ preset: 'custom', seed: null, patch, out: o.out || path.basename(file, '.json') + '.wav' });
  } else {
    const count = Math.max(1, Math.min(50, parseInt(o.count || '1', 10)));
    const out = o.out || cmd + '.wav';
    const base = o.seed != null ? parseInt(o.seed, 10) : null;
    const mut = o.mutate != null ? parseFloat(o.mutate) : 0;
    for (let i = 0; i < count; i++) {
      const g = lib.generate(cmd, base == null ? null : base + i, mut ? { mutate: mut } : null);
      const file = count === 1 ? out : out.replace(/(\.wav)?$/i, '-' + String(i + 1).padStart(2, '0') + '.wav');
      items.push(Object.assign(g, { out: file }));
    }
  }

  const results = [];
  for (const it of items) {
    if (loopSec && it.preset !== 'custom' && !lib.LOOPABLE.includes(it.preset)) throw new Error('"' + it.preset + '" is not loopable. Loopable: ' + lib.LOOPABLE.join(', '));
    const { bytes, seconds } = loopSec ? await lib.renderLoop(it.patch, { seconds: loopSec, preset: it.preset }) : await lib.renderWav(it.patch);
    const file = lib.writeFile(it.out, bytes);
    results.push({ file, preset: it.preset, seed: it.seed, seconds: +seconds.toFixed(3), patch: it.patch, edit: lib.editorLink(it.preset, it.patch) });
  }
  if (o.js) {
    const names = results.map((r, i) => (r.preset === 'custom' ? path.basename(r.file, '.wav') : r.preset) + (results.length > 1 ? String(i + 1) : ''));
    lib.writeFile(o.js, lib.jsCode(results.map((r, i) => ({ name: names[i], patch: r.patch }))));
  }

  if (o.json) { console.log(JSON.stringify({ sounds: results, js: o.js ? path.resolve(o.js) : null }, null, 2)); return; }
  results.forEach(r => console.log(r.file + '  (' + r.seconds + ' s' + (r.seed != null ? ', seed ' + r.seed : '') + ')' + (r.edit ? '\n  edit: ' + r.edit : '')));
  if (o.js) console.log('JS: ' + path.resolve(o.js));
}

main().catch(e => { console.error('sfxbrew: ' + e.message); process.exit(1); });
