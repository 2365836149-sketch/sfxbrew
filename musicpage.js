/* ============================================================================
   SFX Brew · 文字作曲页（/music/）：提示词 + 风格 → SoundFont 编曲，全部在浏览器里渲染
   ----------------------------------------------------------------------------
   界面在主线程，编曲和渲染在 /musicworker.js（node/music-web.js 打包）里，不卡页面。
   和 `npx sfxbrew music --prompt … --seed …` 用同一份代码，同样的参数得到同一首曲子。
   ==========================================================================*/
(function () {
  'use strict';
  const D = JSON.parse(document.getElementById('mu-data').textContent);
  const T = D.i18n, X = window.SFXB;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const ROLES = ['melody', 'counter', 'pad', 'accomp', 'bass', 'drums'];
  const st = { prompt: '', style: '', seed: 0, tempo: 0, inst: {}, lite: false };
  /* 手机、省流量模式默认用轻量乐器 */
  try { st.lite = matchMedia('(max-width: 760px), (pointer: coarse)').matches || !!(navigator.connection && navigator.connection.saveData); } catch (e) { /* ignore */ }
  let last = null, busy = false, audioUrl = null, nextId = 1;
  const pending = new Map();

  /* ---------- Worker ---------- */
  const worker = new Worker(D.worker);
  worker.onmessage = e => {
    const m = e.data, p = pending.get(m.id);
    if (!p) return;
    if (m.type === 'progress') { if (p.onProgress) p.onProgress(m); return; }
    pending.delete(m.id);
    if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
  };
  function call(msg, onProgress) {
    const id = nextId++;
    return new Promise((resolve, reject) => { pending.set(id, { resolve, reject, onProgress }); worker.postMessage(Object.assign({ id }, msg)); });
  }

  /* ---------- 网址里记住选择（?p=&style=&seed=&tempo=&inst=melody:koto,drums:none） ---------- */
  (function readUrl() {
    const u = new URLSearchParams(location.search);
    if (u.get('p')) st.prompt = u.get('p').slice(0, 300);
    if (u.get('style') && (D.styles[u.get('style')] || u.get('style') === 'random')) st.style = u.get('style');
    if (+u.get('seed') > 0) st.seed = Math.floor(+u.get('seed'));
    if (u.get('lite') === '1' || u.get('lite') === '0') st.lite = u.get('lite') === '1';
    if (+u.get('tempo') >= 40 && +u.get('tempo') <= 200) st.tempo = Math.round(+u.get('tempo'));
    (u.get('inst') || '').split(',').forEach(kv => {
      const [r, v] = kv.split(':');
      if (ROLES.includes(r) && (v === 'none' || D.insts[v])) st.inst[r] = v === 'none' ? null : v;
    });
  })();
  function writeUrl() {
    const u = new URLSearchParams();
    if (st.prompt) u.set('p', st.prompt);
    if (st.style) u.set('style', st.style);
    if (st.seed) u.set('seed', st.seed);
    if (st.tempo) u.set('tempo', st.tempo);
    if (st.lite) u.set('lite', '1');
    const inst = instList();
    if (inst) u.set('inst', inst.replace(/=/g, ':'));
    try { history.replaceState(null, '', location.pathname + (String(u) ? '?' + u : '')); } catch (e) { /* ignore */ }
  }
  const instList = () => Object.keys(st.inst).map(r => r + '=' + (st.inst[r] === null ? 'none' : st.inst[r])).join(',');

  /* ---------- 请求 ---------- */
  function request(stems) {
    const instruments = Object.keys(st.inst).length ? Object.assign({}, st.inst) : undefined;
    return { prompt: st.prompt || undefined, style: st.style || (st.prompt ? '' : 'random'), seed: st.seed, tempo: st.tempo || undefined, instruments, stems: !!stems, lite: st.lite };
  }
  function progress(m) {
    $('#mu-progress').hidden = false;
    const frac = m.stage === 'load' ? (m.total ? m.done / m.total : 1) * 0.7 : m.stage === 'compose' ? 0.02 : m.stage === 'render' ? 0.8 : 0.8 + 0.2 * (m.done / Math.max(1, m.total));
    $('#mu-bar-fill').style.width = Math.round(frac * 100) + '%';
    let txt = T.stage[m.stage] || '';
    if (m.stage === 'load' && m.total) txt += ' · ' + (m.done / 1048576).toFixed(1) + ' / ' + (m.total / 1048576).toFixed(1) + ' MB';
    if (m.stage === 'stems') txt += ' · ' + (m.done + 1) + ' / ' + m.total;
    $('#mu-stage-txt').textContent = txt;
  }
  function setBusy(b) {
    busy = b;
    $('#mu-go').disabled = b;
    ['#mu-again', '#mu-wav', '#mu-stems', '#mu-midi'].forEach(s => { $(s).disabled = b || !last; });
    if (!b) $('#mu-progress').hidden = true;
  }
  function showError(e) {
    const el = $('#mu-err');
    el.hidden = !e;
    el.textContent = e ? T.error + e.message : '';
  }

  async function generate() {
    if (busy) return;
    if (!st.seed) st.seed = 1 + Math.floor(Math.random() * 99999);
    $('#mu-seed').value = st.seed;
    writeUrl(); cmd();
    showError(null); setBusy(true);
    try {
      const r = await call({ type: 'render', req: request(false) }, progress);
      last = r;
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' }));
      const a = $('#mu-audio');
      a.src = audioUrl; a.loop = $('#mu-loop').getAttribute('aria-pressed') === 'true';
      a.play().catch(() => { /* 浏览器不让自动播放就等用户点 */ });
      $('#mu-meta').textContent = T.meta.replace('{style}', D.styles[r.style] || r.style).replace('{tempo}', r.tempo).replace('{sec}', r.seconds.toFixed(1)).replace('{seed}', r.seed);
      tracks(r);
      cmd();
    } catch (e) { showError(e); }
    setBusy(false);
  }

  /* ---------- 乐器面板：每个声部一个下拉框，可以换乐器或关掉 ---------- */
  const GROUP_ORDER = [];
  Object.values(D.insts).forEach(v => { if (!GROUP_ORDER.includes(v.group)) GROUP_ORDER.push(v.group); });
  function instSelect(role, current) {
    const sel = document.createElement('select');
    sel.className = 'mu-sel';
    sel.setAttribute('aria-label', T.roles[role] || role);
    const off = new Option(T.off, 'none');
    sel.add(off);
    GROUP_ORDER.forEach(g => {
      const og = document.createElement('optgroup');
      og.label = D.groups[g] || g;
      Object.entries(D.insts).filter(([, v]) => v.group === g && (role === 'drums') === !!v.drums).forEach(([k, v]) => og.appendChild(new Option(v.name, k)));
      if (og.children.length) sel.appendChild(og);
    });
    sel.value = current || 'none';
    sel.addEventListener('change', () => { st.inst[role] = sel.value === 'none' ? null : sel.value; generate(); });
    return sel;
  }
  function tracks(r) {
    const box = $('#mu-tracks');
    box.textContent = '';
    const have = {};
    r.tracks.forEach(t => { have[t.name] = t.instrument; });
    ROLES.forEach(role => {
      if (!(role in have) && !(role in st.inst)) return;
      const row = document.createElement('label');
      row.className = 'mu-trk';
      const name = document.createElement('span');
      name.textContent = T.roles[role] || role;
      row.append(name, instSelect(role, role in have ? have[role] : null));
      box.appendChild(row);
    });
  }

  /* ---------- 命令行 / MCP ---------- */
  const q = s => '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"';
  function cmd() {
    const slug = (st.style && st.style !== 'random' ? st.style : 'music') + '-' + (st.seed || 1);
    let c = 'npx sfxbrew music' + (st.style ? ' ' + st.style : '');
    if (st.prompt) c += ' --prompt ' + q(st.prompt);
    if (st.tempo) c += ' --tempo ' + st.tempo;
    if (instList()) c += ' --instruments ' + instList();
    c += ' --seed ' + (st.seed || 1) + ' --out music/' + slug + '.wav';
    $('#mu-cmd').textContent = c;
    const args = { out_path: 'music/' + slug + '.wav', seed: st.seed || 1 };
    if (st.style) args.mood = st.style;
    if (st.prompt) args.prompt = st.prompt;
    if (st.tempo) args.tempo = st.tempo;
    if (Object.keys(st.inst).length) args.instruments = st.inst;
    $('#mu-mcp').textContent = 'generate_music ' + JSON.stringify(args);
  }
  $$('.mu-copy').forEach(b => b.addEventListener('click', async () => {
    const label = b.textContent;
    if (await X.copyText($('#' + b.dataset.copy).textContent)) { b.textContent = T.copied; setTimeout(() => { b.textContent = label; }, 1500); }
  }));

  /* ---------- 下载 ---------- */
  const fileBase = () => 'sfxbrew-' + (last ? last.style : 'music') + '-' + (last ? last.seed : 1);
  $('#mu-wav').addEventListener('click', () => { if (last) X.download(last.wav, fileBase() + '.wav', 'audio/wav'); });
  $('#mu-stems').addEventListener('click', async () => {
    if (!last || busy) return;
    showError(null); setBusy(true);
    try {
      const r = await call({ type: 'render', req: request(true) }, progress);
      const files = [{ name: fileBase() + '/mix.wav', data: new Uint8Array(r.wav) }]
        .concat(r.stems.map(s => ({ name: fileBase() + '/' + s.name + '-' + s.instrument + '.wav', data: new Uint8Array(s.wav) })))
        .concat([{ name: fileBase() + '/sfxbrew-music.json', data: new TextEncoder().encode(JSON.stringify(r.manifest, null, 1) + '\n') }]);
      X.downloadBlob(X.zip(files), fileBase() + '-stems.zip');
    } catch (e) { showError(e); }
    setBusy(false);
  });
  $('#mu-midi').addEventListener('click', () => { if (last) X.download(midi(last), fileBase() + '.mid', 'audio/midi'); });

  /* 标准 MIDI 文件（type 1）：一轨一个乐器，鼓在第 10 通道；program 号来自 manifest 同一张表 */
  function midi(r) {
    const PPQ = 480, beat = r.beat, out = [];
    const vlq = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
    const str = s => Array.from(new TextEncoder().encode(s));
    const chunk = (id, data) => str(id).concat([(data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255], data);
    const us = Math.round(beat * 1e6);
    const head = [0, 1, 0, r.tracks.length + 1, PPQ >> 8, PPQ & 255];
    out.push(...chunk('MThd', head));
    const t0 = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, r.meter, 2, 24, 8, 0, 0xff, 0x2f, 0];
    out.push(...chunk('MTrk', t0));
    let ch = 0;
    r.tracks.forEach(t => {
      const info = D.insts[t.instrument] || {}, drum = !!info.drums;
      const c = drum ? 9 : (ch === 9 ? ++ch : ch);
      if (!drum) ch++;
      const ev = [];
      (t.notes || []).forEach(n => {
        const on = Math.max(0, Math.round((n.time || 0) / beat * PPQ)), off = on + Math.max(1, Math.round((n.dur || 0.25) / beat * PPQ));
        const v = Math.max(1, Math.min(127, Math.round((n.vel != null ? n.vel : 0.8) * 127)));
        ev.push([on, 1, n.midi, v], [off, 0, n.midi, 0]);
      });
      ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const d = [0, 0xff, 0x03].concat(vlq(str(t.name).length), str(t.name));
      if (!drum) d.push(0, 0xc0 | c, (info.program || 0) & 127);
      let now = 0;
      ev.forEach(([tk, on, note, v]) => { d.push(...vlq(tk - now), (on ? 0x90 : 0x80) | c, note & 127, v); now = tk; });
      d.push(0, 0xff, 0x2f, 0);
      out.push(...chunk('MTrk', d));
    });
    return new Uint8Array(out);
  }

  /* ---------- 乐器库试听 ---------- */
  const preview = new Audio();
  let previewUrl = null;
  $$('.mu-inst').forEach(b => b.addEventListener('click', async () => {
    if (b.classList.contains('loading')) return;
    b.classList.add('loading');
    try {
      const r = await call({ type: 'preview', instrument: b.dataset.inst, lite: st.lite });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(new Blob([r.wav], { type: 'audio/wav' }));
      preview.src = previewUrl;
      preview.play().catch(() => {});
    } catch (e) { showError(e); }
    b.classList.remove('loading');
  }));

  /* ---------- 控件 ---------- */
  function paintStyles() { $$('#mu-styles .vx-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === st.style))); }
  $$('#mu-styles .vx-opt').forEach(b => b.addEventListener('click', () => {
    st.style = b.dataset.style; st.inst = {}; paintStyles();
    if (st.style || st.prompt) generate(); else cmd();
  }));
  $('#mu-form').addEventListener('submit', e => {
    e.preventDefault();
    const p = $('#mu-prompt').value.trim();
    if (p !== st.prompt) { st.prompt = p; st.inst = {}; }
    generate();
  });
  $('#mu-prompt').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#mu-form').requestSubmit(); } });
  $('#mu-again').addEventListener('click', () => { st.seed = 1 + Math.floor(Math.random() * 99999); generate(); });
  $('#mu-loop').addEventListener('click', () => {
    const on = $('#mu-loop').getAttribute('aria-pressed') !== 'true';
    $('#mu-loop').setAttribute('aria-pressed', String(on));
    $('#mu-audio').loop = on;
  });
  $('#mu-tempo').addEventListener('change', e => { const v = Math.round(+e.target.value); st.tempo = v >= 40 && v <= 200 ? v : 0; e.target.value = st.tempo || ''; if (last) generate(); else cmd(); });
  $('#mu-seed').addEventListener('change', e => { const v = Math.floor(+e.target.value); st.seed = v > 0 ? v : 0; if (last && st.seed) generate(); else cmd(); });

  /* 轻量乐器开关：乐器库里显示对应的下载大小，命令行那栏提示音质不同 */
  const kbText = kb => kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB';
  function paintLite() {
    $('#mu-lite').checked = st.lite;
    $('#mu-lite-note').hidden = !st.lite;
    $$('.mu-inst i[data-kb]').forEach(i => { i.textContent = kbText(+(st.lite && i.dataset.liteKb ? i.dataset.liteKb : i.dataset.kb)); });
  }
  $('#mu-lite').addEventListener('change', e => { st.lite = e.target.checked; paintLite(); writeUrl(); if (last) generate(); });
  paintLite();
  $('#mu-prompt').value = st.prompt;
  $('#mu-tempo').value = st.tempo || '';
  if (st.seed) $('#mu-seed').value = st.seed;
  paintStyles(); cmd();
  /* 分享链接带着参数打开时直接生成一首（不自动播放，等用户点） */
  if (st.prompt || st.style) generate();
})();
