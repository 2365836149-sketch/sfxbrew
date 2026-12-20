/* ============================================================================
   sfxbrew-music · adaptive game music for the web (zero dependencies, MIT)
   ----------------------------------------------------------------------------
   Plays the stems that SFX Brew exports (sfxbrew music ... --stems dir, or "Stems (.zip)"
   on sfxbrew.com/music/) as one in-sync loop, and lets the game steer it:

     const music = SfxbrewMusic.create();                 // one per game
     await music.load('town', 'music/town/sfxbrew-music.json');
     await music.load('battle', 'music/battle/sfxbrew-music.json');
     music.play('town');                                  // starts on the first click/key if audio is still locked
     music.setIntensity(0.8);                             // fade in the layers marked for higher intensity
     music.play('battle', { at: 'bar', fade: 1.5 });      // crossfade on the next bar line
     music.stinger('victory.wav', { at: 'beat' });         // one-shot, on the beat, ducks the loop

   Why stems and not live synthesis: decoding a few OGG/WAV files costs almost no CPU, works on
   phones and in WebViews, and every layer stays sample-locked because they all start together.
   Works with Phaser, PixiJS, Three.js or plain pages: pass their AudioContext as `context` to share it.
   ESM, CommonJS and a <script> tag (window.SfxbrewMusic) are all supported.
   ==========================================================================*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SfxbrewMusic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- pure timing helpers (exported for tests) ---------- */

  /** Next time at or after `now` that falls on the grid of `step` seconds counted from `start`. */
  function nextGrid(now, start, step, eps) {
    if (!(step > 0)) return now;
    eps = eps == null ? 0.005 : eps;
    const k = Math.ceil((now - start - eps) / step);
    return start + Math.max(0, k) * step;
  }
  /** Where a quantized change should happen: 'now' | 'beat' | 'bar' | 'loop' (end of the loop). */
  function quantize(now, cue, at, lookahead) {
    const t = now + (lookahead || 0);
    if (!cue || at === 'now' || at == null) return t;
    const beat = 60 / cue.tempo, bar = beat * cue.meter;
    const step = at === 'beat' ? beat : at === 'bar' ? bar : at === 'loop' ? cue.loopEnd - cue.loopStart : bar;
    return nextGrid(t, cue.startedAt, step);
  }
  /** Gain of a layer for a given intensity: 0 below its `intensity`, ramps to full over `width`. */
  function layerGain(layer, intensity, width) {
    const from = layer.intensity || 0, w = width == null ? 0.15 : width;
    if (intensity >= from + w) return layer.volume == null ? 1 : layer.volume;
    if (intensity <= from) return from <= 0 ? (layer.volume == null ? 1 : layer.volume) : 0;
    return ((intensity - from) / w) * (layer.volume == null ? 1 : layer.volume);
  }
  /** Default intensity per role when a manifest doesn't say: bed first, rhythm next, hooks last. */
  const ROLE_INTENSITY = { pad: 0, bass: 0, accomp: 0.2, drums: 0.45, melody: 0.3, counter: 0.7 };

  function resolveUrl(base, file) {
    try { return new URL(file, base).href; } catch (e) { return file; }
  }

  /* ---------- the player ---------- */
  function create(options) {
    options = options || {};
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    const ctx = options.context || (AC ? new AC({ latencyHint: 'playback' }) : null);
    if (!ctx) throw new Error('sfxbrew-music needs Web Audio (AudioContext)');
    const master = ctx.createGain();
    master.gain.value = options.volume == null ? 0.8 : options.volume;
    master.connect(options.destination || ctx.destination);
    const duckBus = ctx.createGain();
    duckBus.connect(master);

    const cues = {};            // name -> { layers:[{name, buffer, intensity, volume}], tempo, meter, loopStart, loopEnd }
    const buffers = new Map();  // url -> Promise<AudioBuffer>
    const listeners = {};
    let current = null;         // { name, cue, out: GainNode, voices: [{layer, src, gain}], startedAt }
    let intensity = options.intensity == null ? 0.5 : options.intensity;
    let pendingPlay = null, barTimer = null, lastBar = -1;

    const emit = (ev, data) => (listeners[ev] || []).forEach(f => { try { f(data); } catch (e) { setTimeout(() => { throw e; }); } });

    /* Browsers start audio suspended until the first user gesture: resume on the first one we see. */
    const unlockEvents = ['pointerdown', 'keydown', 'touchend'];
    function unlock() {
      if (ctx.state === 'suspended') ctx.resume();
      if (ctx.state !== 'suspended') unlockEvents.forEach(e => typeof window !== 'undefined' && window.removeEventListener(e, unlock, true));
      if (pendingPlay && ctx.state === 'running') { const p = pendingPlay; pendingPlay = null; play(p.name, p.opt); }
    }
    if (typeof window !== 'undefined' && options.autoUnlock !== false) unlockEvents.forEach(e => window.addEventListener(e, unlock, true));
    if (ctx.onstatechange === null) ctx.onstatechange = () => { if (ctx.state === 'running') unlock(); };

    function fetchBuffer(url) {
      if (!buffers.has(url)) {
        buffers.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(url + ': HTTP ' + r.status); return r.arrayBuffer(); })
          .then(ab => new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }))
          .catch(e => { buffers.delete(url); throw e; }));
      }
      return buffers.get(url);
    }

    /**
     * Load a cue (one piece of music). `src` is the URL of an sfxbrew-music.json manifest, or the manifest object
     * itself with `base` set to the folder its files are in. Files can be WAV, OGG or MP3 (convert the stems freely,
     * keep the names in the manifest in step).
     */
    async function load(name, src, opt) {
      opt = opt || {};
      let m = src, base = opt.base || (typeof location !== 'undefined' ? location.href : '');
      if (typeof src === 'string') {
        base = resolveUrl(base, src);
        const r = await fetch(base);
        if (!r.ok) throw new Error(src + ': HTTP ' + r.status);
        m = await r.json();
      }
      const layers = (m.layers || []).filter(l => !opt.only || opt.only.includes(l.name));
      const decoded = await Promise.all(layers.map(l => fetchBuffer(resolveUrl(base, l.file))));
      const seconds = m.seconds || Math.max(...decoded.map(b => b.duration));
      cues[name] = {
        name, tempo: m.tempo || 120, meter: m.meter || 4,
        loopStart: (m.loop && m.loop.start) || 0, loopEnd: (m.loop && m.loop.end) || seconds,
        layers: layers.map((l, i) => ({ name: l.name, buffer: decoded[i], volume: l.volume == null ? 1 : l.volume,
          intensity: l.intensity != null ? l.intensity : (ROLE_INTENSITY[l.role || l.name] || 0) }))
      };
      return cues[name];
    }

    function rampTo(param, value, at, fade) {
      param.cancelScheduledValues(at);
      param.setValueAtTime(param.value, at);
      if (fade > 0) param.linearRampToValueAtTime(value, at + fade); else param.setValueAtTime(value, at);
    }

    function stopVoices(cur, at, fade) {
      rampTo(cur.out.gain, 0, at, fade);
      cur.voices.forEach(v => { try { v.src.stop(at + fade + 0.05); } catch (e) { /* already stopped */ } });
      setTimeout(() => cur.out.disconnect(), Math.max(0, (at + fade - ctx.currentTime) * 1000 + 200));
    }

    /**
     * Start a cue. opt.at: 'now' (default when nothing plays), 'beat', 'bar' (default when switching), 'loop';
     * opt.fade: crossfade seconds (default 1 when switching, 0.05 from silence); opt.intensity to set it at the same time.
     */
    function play(name, opt) {
      opt = opt || {};
      const cue = cues[name];
      if (!cue) throw new Error('sfxbrew-music: cue "' + name + '" is not loaded');
      if (opt.intensity != null) intensity = clamp01(opt.intensity);
      if (ctx.state === 'suspended') { pendingPlay = { name, opt }; ctx.resume().catch(() => {}); return; }
      if (current && current.name === name && !opt.restart) return;
      const prev = current;
      const at = prev ? quantize(ctx.currentTime, prev, opt.at || 'bar', 0.05) : ctx.currentTime + 0.05;
      const fade = opt.fade != null ? opt.fade : (prev ? 1 : 0.05);
      const out = ctx.createGain();
      out.gain.value = 0;
      out.connect(duckBus);
      rampTo(out.gain, 1, at, fade);
      const offset = opt.offset != null ? opt.offset : cue.loopStart;
      const voices = cue.layers.map(layer => {
        const g = ctx.createGain();
        g.gain.value = layerGain(layer, intensity);
        g.connect(out);
        const src = ctx.createBufferSource();
        src.buffer = layer.buffer;
        src.loop = true; src.loopStart = cue.loopStart; src.loopEnd = cue.loopEnd;
        src.connect(g);
        src.start(at, offset);
        return { layer, src, gain: g };
      });
      if (prev) stopVoices(prev, at, fade);
      current = { name, cue, out, voices, startedAt: at - (offset - cue.loopStart), tempo: cue.tempo, meter: cue.meter, loopStart: cue.loopStart, loopEnd: cue.loopEnd };
      lastBar = -1;
      startBarClock();
      emit('play', { name, at });
    }

    /** 0..1. Layers whose `intensity` is above the value fade out; at 1 everything plays. */
    function setIntensity(v, opt) {
      intensity = clamp01(v);
      opt = opt || {};
      if (!current) return;
      const at = opt.at ? quantize(ctx.currentTime, current, opt.at) : ctx.currentTime;
      const fade = opt.fade != null ? opt.fade : 1.5;
      current.voices.forEach(vc => { if (vc.forced == null) rampTo(vc.gain.gain, layerGain(vc.layer, intensity), at, fade); });
    }

    /** Force one layer's gain (0..1), e.g. mute drums during dialogue. null hands it back to intensity. */
    function setLayer(name, gain, opt) {
      if (!current) return;
      opt = opt || {};
      current.voices.filter(v => v.layer.name === name).forEach(v => {
        v.forced = gain;
        rampTo(v.gain.gain, gain == null ? layerGain(v.layer, intensity) : gain, ctx.currentTime, opt.fade != null ? opt.fade : 0.5);
      });
    }

    /** Fade out and stop. */
    function stop(opt) {
      opt = opt || {};
      pendingPlay = null;
      if (!current) return;
      stopVoices(current, ctx.currentTime, opt.fade != null ? opt.fade : 1);
      emit('stop', { name: current.name });
      current = null;
      stopBarClock();
    }

    /** Lower the music for a while (dialogue, a big sound effect). amount in dB (negative). */
    function duck(db, seconds, opt) {
      opt = opt || {};
      const t = ctx.currentTime, g = Math.pow(10, (db == null ? -9 : db) / 20);
      rampTo(duckBus.gain, g, t, opt.attack != null ? opt.attack : 0.08);
      if (seconds > 0) {
        duckBus.gain.setValueAtTime(g, t + seconds);
        duckBus.gain.linearRampToValueAtTime(1, t + seconds + (opt.release != null ? opt.release : 0.6));
      }
    }

    /** Play a one-shot (URL or AudioBuffer) on the music grid. opt.at: 'now' | 'beat' (default) | 'bar'; opt.duck dB. */
    async function stinger(src, opt) {
      opt = opt || {};
      const buf = typeof src === 'string' ? await fetchBuffer(resolveUrl(typeof location !== 'undefined' ? location.href : '', src)) : src;
      if (ctx.state === 'suspended') return null;
      const at = quantize(ctx.currentTime, current, opt.at || 'beat', 0.03);
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buf; g.gain.value = opt.volume == null ? 1 : opt.volume;
      s.connect(g); g.connect(master);
      s.start(at);
      if (opt.duck !== false && current) {
        const d = Math.pow(10, (opt.duck == null ? -8 : opt.duck) / 20);
        rampTo(duckBus.gain, d, at - 0.02, 0.02);
        duckBus.gain.setValueAtTime(d, at + buf.duration * 0.6);
        duckBus.gain.linearRampToValueAtTime(1, at + buf.duration + 0.4);
      }
      return { at, duration: buf.duration };
    }

    /* 'bar' events so the game can line things up with the music (spawn on the downbeat, flash lights ...) */
    function startBarClock() {
      if (barTimer || !listeners.bar) return;
      barTimer = setInterval(() => {
        if (!current) return;
        const t = ctx.currentTime - current.startedAt;
        if (t < 0) return;
        const barLen = 60 / current.tempo * current.meter, bar = Math.floor(t / barLen);
        if (bar !== lastBar) { lastBar = bar; emit('bar', { name: current.name, bar, time: current.startedAt + bar * barLen }); }
      }, 25);
    }
    function stopBarClock() { clearInterval(barTimer); barTimer = null; }

    function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); if (ev === 'bar' && current) startBarClock(); return () => off(ev, fn); }
    function off(ev, fn) { listeners[ev] = (listeners[ev] || []).filter(f => f !== fn); if (ev === 'bar' && !listeners.bar.length) stopBarClock(); }

    return {
      context: ctx, load, play, stop, setIntensity, setLayer, duck, stinger, on, off, unlock,
      get intensity() { return intensity; },
      get playing() { return current ? current.name : null; },
      get cues() { return Object.keys(cues); },
      set volume(v) { rampTo(master.gain, Math.max(0, v), ctx.currentTime, 0.1); },
      get volume() { return master.gain.value; },
      /** Seconds into the current loop, or null. */
      position() { if (!current) return null; const t = ctx.currentTime - current.startedAt, len = current.loopEnd - current.loopStart; return t < 0 ? 0 : current.loopStart + (t % len); }
    };
  }

  function clamp01(v) { return Math.max(0, Math.min(1, +v || 0)); }

  return { create, nextGrid, quantize, layerGain, ROLE_INTENSITY, version: '0.1.0' };
});
