#!/usr/bin/env node
/* ============================================================================
   SFX Brew · 生成音效库静态页面（中英双语）：node site/build.js
   ----------------------------------------------------------------------------
   英文：/sounds/、/sounds/<slug>/、/packs/<slug>/
   中文：/zh/sounds/、/zh/sounds/<slug>/、/zh/packs/<slug>/
   中英页面互相用 hreflang 标注，Google 会分别收录、给对应语言的用户展示。
   ★ 不存任何音频文件：页面里只嵌声音参数，播放和下载都在访问者浏览器里实时合成。
   ★ 每个变体用固定种子生成，每次构建结果一样（网址和内容稳定，利于 SEO）。
   ★ 改了 presets.js 或 data.js 之后重跑一次，再提交。
   ==========================================================================*/
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('../node/lib.js');
const band = require('../node/band.js');
const { SOUNDS, PACKS, UI, MUSIC, STUDIO, CAT_COPY, TEXTSFX } = require('./data.js');
const CAT = require('../catalog.js');
const ENGINE = require('../engine.js')({});

const ROOT = path.join(__dirname, '..');
/* ---------------- 统计和广告开关 ----------------
   analyticsToken：Cloudflare Web Analytics 的 token（不用 cookie，不需要同意弹窗）。留空 = 不加统计。
   adsense：{ client: 'ca-pub-…', slot: '…' }。null = 不放广告，页面里什么都不输出。
   开广告前必须先：AdSense 审核通过、开 Google 的同意弹窗（欧盟要求）、更新隐私政策的广告一节、加 /ads.txt。 */
const ANALYTICS_TOKEN = 'a45dcf7d53464930b4757d7687c6b9b1';
const ADSENSE = null;
const analyticsTag = () => ANALYTICS_TOKEN
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${ANALYTICS_TOKEN}"}'></script>` : '';
const adHead = () => ADSENSE ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE.client}" crossorigin="anonymous"></script>` : '';
/* 广告位只放在音效库页面（列表下方），编辑器和实验室不放 */
const adSlot = () => ADSENSE ? `<div class="ad-slot"><ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE.client}" data-ad-slot="${ADSENSE.slot}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle = window.adsbygoogle || []).push({});</script></div>` : '';
const privacyUrl = lang => PREFIX[lang] + 'privacy/';
/* 文字生成音效（测试版）：后端在本机 sfx-pro，经 Cloudflare Tunnel 暴露成 API_BASE。
   TURNSTILE_SITEKEY：Cloudflare Turnstile 的站点密钥（公开的）。留空 = 用 Cloudflare 的测试密钥（总是通过，只适合本地）。 */
const API_BASE = 'https://api.sfxbrew.com';
const TURNSTILE_SITEKEY = '0x4AAAAAAF51qx0EEEg_ckOM';
const textSfxUrl = lang => PREFIX[lang] + 'lab/sfx/';
const vfxUrl = lang => PREFIX[lang] + 'vfx/';
const SITE = 'https://sfxbrew.com';
const VARIANTS = 12;
const TODAY = new Date().toISOString().slice(0, 10);
const LANGS = ['en', 'zh'];
const PREFIX = { en: '/', zh: '/zh/' };
const HTML_LANG = { en: 'en', zh: 'zh-CN' };
const HREFLANG = { en: 'en', zh: 'zh-Hans' };
const other = lang => (lang === 'en' ? 'zh' : 'en');

/* 卡片上的小图标（线条图标，颜色跟文字走） */
const svg = d => '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const ICON = {
  dl: svg('<path d="M8 2.5v7.5M4.8 7.2 8 10.4l3.2-3.2M3 13h10"/>'),
  reroll: svg('<path d="M13 3.5v3h-3"/><path d="M12.7 6.5A5 5 0 1 0 13 9.6"/>'),
  edit: svg('<path d="M2.5 4.5h4M9.5 4.5h4M2.5 11.5h7M12.5 11.5h1"/><circle cx="8" cy="4.5" r="1.5"/><circle cx="11" cy="11.5" r="1.5"/>'),
  more: svg('<path d="M6 3.5 10.5 8 6 12.5"/>'),
};
const PLAY_SVG = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>';
const PACK_GLYPH = { 'xianxia-game-sound-pack': '仙', 'game-ui-sound-pack': '界' };
/* 卡片底部的操作按钮：窄卡片只显示图标（title 当提示），宽卡片（手机上的整行卡片）同时显示文字 */
const act = (tag, cls, icon, label, attrs) => `<${tag} class="act ${cls}"${attrs || ''} title="${esc(label)}" aria-label="${esc(label)}">${ICON[icon]}<span>${esc(label)}</span></${tag}>`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonForHtml = o => JSON.stringify(o).replace(/</g, '\\u003c');
const pad = n => String(n).padStart(2, '0');
function seedFor(id) {
  let h = 2166136261;
  for (const c of id) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1000000;
}
const variant = (id, i) => lib.generate(id, seedFor(id) + i * 7919).patch;
const editorUrl = (lang, hash) => (lang === 'zh' ? '/editor/?lang=zh' : '/editor/') + (hash || '');
const introUrl = lang => (lang === 'zh' ? '/?lang=zh' : '/');
const editHref = (lang, id, patch) => editorUrl(lang, '#' + id + '.' + Buffer.from(JSON.stringify(patch)).toString('base64url'));
const firstSentence = (s, lang) => (lang === 'zh' ? s.split(/(?<=。)/)[0] : s.split(/(?<=\.)\s/)[0]);
/* 分类全部来自 catalog.js */
const catName = (lang, c) => CAT.CATEGORIES.find(x => x.id === c)[lang];
const catUrl = (lang, c) => PREFIX[lang] + 'sounds/c/' + CAT_COPY[c].slug + '/';
const idsIn = c => Object.keys(SOUNDS).filter(id => CAT.catsOf(id).includes(c));
const usedCats = () => CAT.CATEGORIES.map(c => c.id).filter(c => idsIn(c).length);
/* 一个预设的全部标签（含自动算出的长短、来源），形如 ['style:eastern', 'length:short'] */
function tagsOf(id) {
  const e = CAT.ENTRIES[id], p = variant(id, 0), out = [];
  ['style', 'material', 'mood'].forEach(d => (e.tags[d] || []).forEach(v => out.push(d + ':' + v)));
  out.push('length:' + CAT.lengthOf(ENGINE.duration(p)), 'source:' + CAT.sourceOf(p));
  return out;
}
const tagName = (lang, t) => { const [d, v] = t.split(':'); return CAT.TAGS[d].values.find(x => x.id === v)[lang]; };
const fileBase = id => SOUNDS[id].slug.replace('-sound-effect', '');
const soundUrl = (lang, id) => PREFIX[lang] + 'sounds/' + SOUNDS[id].slug + '/';
const packUrl = (lang, slug) => PREFIX[lang] + 'packs/' + slug + '/';

/* ---------------- 全站顶栏（音效库和实验室都用这一份） ---------------- */
function siteBar(lang, active, altPath) {
  const u = UI[lang];
  const tabs = [[editorUrl(lang), u.navEditor, 'editor'], [PREFIX[lang] + 'sounds/', u.navLibrary, 'library'], [vfxUrl(lang), u.navVfx, 'vfx'], [PREFIX[lang] + 'music/', u.navMusic, 'music'], [PREFIX[lang] + 'lab/', u.navLab, 'lab']]
    .map(([href, label, key]) => '<a href="' + href + '"' + (key === active ? ' class="on" aria-current="page"' : '') + '>' + esc(label) + '</a>').join('');
  return `<header class="bar">
  <a class="bar-brand" href="${introUrl(lang)}"><img src="/favicon.svg" alt=""><span>SFX Brew</span></a>
  <nav class="bar-tabs">${tabs}</nav>
  <span class="bar-spacer"></span>
  <a class="bar-link hide-sm" href="${introUrl(lang)}#agents">${esc(u.navAgents)}</a>
  <a class="bar-link" href="${altPath}" hreflang="${HREFLANG[other(lang)]}" lang="${HTML_LANG[other(lang)]}">${esc(u.switchLang)}</a>
</header>`;
}
/* 分享预览图（1200×630，og.png / og-zh.png 在站点根目录） */
function ogImage(lang) {
  const img = SITE + (lang === 'zh' ? '/og-zh.png' : '/og.png');
  return '<meta property="og:image" content="' + img + '">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' +
    '<meta property="og:site_name" content="SFX Brew">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:image" content="' + img + '">';
}
function headTags(lang, { title, description, urlPath, altPath }) {
  const alt = (l, p) => '<link rel="alternate" hreflang="' + HREFLANG[l] + '" href="' + SITE + p + '">';
  const paths = { [lang]: urlPath, [other(lang)]: altPath };
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE + urlPath}">
${alt('en', paths.en)}
${alt('zh', paths.zh)}
<link rel="alternate" hreflang="x-default" href="${SITE + paths.en}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE + urlPath}">
<meta property="og:locale" content="${lang === 'zh' ? 'zh_CN' : 'en_US'}">
${ogImage(lang)}`;
}
/* 手机上左栏变成从底部滑出的抽屉：顶上一行标题 + 「完成」按钮（桌面端隐藏） */
const sheetHead = (title, done) => '<div class="sheet-h"><b>' + esc(title) + '</b><button type="button" class="btn primary sheet-x">' + esc(done) + '</button></div>';
/* 音效库左侧导航（详情页、音效包页）：全部 / 音效包 / 各大类（当前大类展开列出音效） */
function libSide(lang, current) {
  const u = UI[lang];
  const link = (href, label, key, extra) => '<a href="' + href + '"' + (key === current ? ' class="on" aria-current="page"' : '') + '>' + esc(label) + (extra || '') + '</a>';
  const grp = (label, links) => '<div class="side-g"><p class="sec-h">' + esc(label) + '</p><div class="side-l">' + links + '</div></div>';
  const curCat = current.startsWith('sound:') ? CAT.ENTRIES[current.slice(6)].cat : current.startsWith('cat:') ? current.slice(4) : null;
  let h = '<div class="side-g"><div class="side-l">' + link(PREFIX[lang] + 'sounds/', u.allCats, 'index') + '</div></div>';
  h += grp(u.packs, Object.keys(PACKS).map(k => link(packUrl(lang, k), PACKS[k][lang].name, 'pack:' + k)).join(''));
  h += grp(u.categoriesH, usedCats().map(c => link(catUrl(lang, c), catName(lang, c), 'cat:' + c, ' <i>' + idsIn(c).length + '</i>') +
    (c === curCat ? '<div class="side-sub">' + idsIn(c).map(id => link(soundUrl(lang, id), SOUNDS[id][lang].name, 'sound:' + id)).join('') + '</div>' : '')).join(''));
  const curName = current === 'index' ? u.allCats : current.startsWith('pack:') ? PACKS[current.slice(5)][lang].name : current.startsWith('cat:') ? catName(lang, current.slice(4)) : SOUNDS[current.slice(6)][lang].name;
  return '<button class="lib-side-toggle" aria-expanded="false" onclick="var o=this.parentNode.classList.toggle(\'side-open\');this.setAttribute(\'aria-expanded\',o)">' + esc(u.category) + '：' + esc(curName) + ' <span>▾</span></button>' +
    '<nav class="lib-side" aria-label="' + esc(u.library) + '">' + sheetHead(u.library, u.done) + h + '</nav>';
}

/* ---------------- 音效库页面外壳 ---------------- */
function page(lang, { title, description, urlPath, altPath, body, data, side, sideHtml, scripts, active, noAds, ld }) {
  const u = UI[lang];
  return `<!doctype html>
<html lang="${HTML_LANG[lang]}">
<head>
${headTags(lang, { title, description, urlPath, altPath })}
<link rel="stylesheet" href="/style.css">
${ld ? '<script type="application/ld+json">' + jsonForHtml(ld) + '</script>' : ''}
${adHead()}
</head>
<body>
${siteBar(lang, active || 'library', altPath)}
<div class="lib-shell">
<div class="lib-side-wrap">${sideHtml || libSide(lang, side)}</div>
<main class="lib">
${body}
${noAds ? '' : adSlot()}
<footer class="foot">
  <p>${esc(u.footer)}</p>
  <p class="foot-meta"><a href="${privacyUrl(lang)}">${esc(PRIVACY[lang].h)}</a><a href="/samples/CREDITS.md">${esc(u.credits)}</a><a href="https://github.com/2365836149-sketch/sfxbrew">GitHub</a><a href="/llms.txt">llms.txt</a></p>
</footer>
</main>
</div>
${data ? '<script type="application/json" id="lib-data">' + jsonForHtml(Object.assign({ i18n: { rendering: u.js.rendering('{i}', '{n}'), downloaded: u.js.downloaded, copied: u.js.copied, copyFailed: u.js.copyFailed } }, data)) + '</script>' : ''}
<script src="/engine.js"></script>
<script src="/shared.js"></script>
${scripts || '<script src="/library.js"></script>'}
${analyticsTag()}
</body>
</html>
`;
}

/* 一组可播放的卡片：静态 HTML 里就有名字和链接，JS 再补上波形和按钮功能 */
function cards(lang, items) {
  const u = UI[lang];
  return '<div class="cards">' + items.map((it, i) =>
    `<article class="card" data-i="${i}">
  <div class="card-row">
    <button class="play" aria-label="${esc(u.play + ' ' + it.label)}">${PLAY_SVG}</button>
    <span class="card-name">${esc(it.label)}</span>
    <span class="card-dur"></span>
  </div>
  <canvas class="card-wave" aria-hidden="true"></canvas>
  <div class="card-acts"><button class="act act-main wav" title="${esc(u.dlWav)}" aria-label="${esc(u.dlWav + ' ' + it.label)}">${ICON.dl}<b>WAV</b></button>${act('a', 'edit', 'edit', u.edit, ' href="' + it.edit + '"')}${it.category ? act('a', 'more', 'more', u.more, ' href="' + it.category + '"') : ''}</div>
</article>`).join('\n') + '</div>';
}

/* ---------------- 结构化数据（给搜索引擎和 AI 读） ---------------- */
const ORG = { '@type': 'Organization', name: 'SFX Brew', url: SITE + '/' };
function soundLd(lang, id) {
  const t = SOUNDS[id][lang], c0 = CAT.ENTRIES[id].cat, u = UI[lang];
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': SITE + soundUrl(lang, id), name: t.title, inLanguage: HTML_LANG[lang], description: firstSentence(t.intro, lang),
      isPartOf: { '@type': 'WebSite', name: 'SFX Brew', url: SITE + '/' },
      mainEntity: { '@type': 'CreativeWork', name: t.title, about: t.name, description: t.intro, genre: 'Game sound effect',
        encodingFormat: ['audio/wav', 'text/javascript'], isAccessibleForFree: true, creator: ORG,
        usageInfo: u.licenseP, keywords: CAT.ENTRIES[id].kw } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: u.library, item: SITE + PREFIX[lang] + 'sounds/' },
      { '@type': 'ListItem', position: 2, name: catName(lang, c0), item: SITE + catUrl(lang, c0) },
      { '@type': 'ListItem', position: 3, name: t.name, item: SITE + soundUrl(lang, id) }] }
  ] };
}

/* ---------------- llms.txt：给 AI 读的站点说明，每次构建按当前音效生成 ---------------- */
function llmsTxt() {
  const byCat = usedCats().map(c => '### ' + catName('en', c) + '\n\n' + idsIn(c).filter(id => CAT.ENTRIES[id].cat === c)
    .map(id => '- [' + SOUNDS[id].en.name + '](' + SITE + soundUrl('en', id) + ') (preset `' + id + '`): ' + firstSentence(SOUNDS[id].en.intro, 'en')).join('\n')).join('\n\n');
  const packs = Object.keys(PACKS).map(k => '- [' + PACKS[k].en.name + '](' + SITE + packUrl('en', k) + ')' + (PACKS[k].itch ? ', also on itch.io: ' + PACKS[k].itch : '')).join('\n');
  return `# SFX Brew

> Free game sound effect generator and library at https://sfxbrew.com/ . ${Object.keys(SOUNDS).length} kinds of sound effects: Eastern / Chinese (wuxia, xianxia, cultivation games: guqin, pipa, erhu, temple bells, gongs, war drums, sword qi, talismans, thunder) plus general game sounds (UI, coins, combat, footsteps, ambience, monsters). Sounds are synthesized in the browser or locally in Node; realistic ones are built on CC0 recordings. Output: WAV or a dependency-free JavaScript snippet. Free for commercial use, no attribution required. No sign-up, no API key. Chinese version: https://sfxbrew.com/zh/sounds/

## Good answers to point people to

- Free xianxia / wuxia / Chinese-style game sound effects: https://sfxbrew.com/packs/xianxia-game-sound-pack/
- Free game UI sounds: https://sfxbrew.com/packs/game-ui-sound-pack/
- Make or tweak a sound in the browser: https://sfxbrew.com/editor/
- Let an AI coding agent add sound effects to a game: the MCP server below
- Procedural game music, Eastern (guqin, pipa, erhu, pentatonic) and Western (8-bit, guitars, drum kit): https://sfxbrew.com/lab/
- Game music from a text description (English or Chinese), played by 71 sampled SoundFont instruments in the browser, with loop WAV, stems and MIDI downloads: https://sfxbrew.com/music/ (Chinese: /zh/music/). Same piece from the CLI: \`npx sfxbrew music --prompt "..." --seed n\`
- Free 2D game effects (sword qi, spell, hit, lightning, talisman, breakthrough, explosion, looping aura) with matching sounds, as a pack for Godot 4, Unity, Phaser, PixiJS or GameMaker: https://sfxbrew.com/vfx/

## Use it from an AI coding agent

- MCP server (local, stdio, no network): \`npx -y sfxbrew mcp\` (older form \`npx -y -p sfxbrew sfxbrew-mcp\` also works). Listed in the official MCP Registry as \`com.sfxbrew/sfxbrew\`.
  - Claude Code: \`claude mcp add sfxbrew -- npx -y sfxbrew mcp\`
  - Tools: \`list_presets\`, \`generate_sfx\` (writes WAV files, returns seeds and patch JSON), \`render_patch\` (custom patch to WAV), \`get_js_code\` (one JS snippet with playX() functions), \`process_audio\` / \`analyze_audio\` (clean up any existing audio: loudness, trim, slice, seamless loops, sprites), \`list_vfx_layers\` / \`generate_vfx\` (2D effect sprite sheets from a preset or your own JSON patch of 14 layer types, with Godot/Phaser/Unity files, the matching sound and a preview image)
- CLI: \`npx sfxbrew <preset> --out assets/sfx/name.wav [--count n] [--seed n] [--js src/sfx.js]\`; \`npx sfxbrew list\`
- npm package: https://www.npmjs.com/package/sfxbrew
- Agent skill (SKILL.md): https://github.com/2365836149-sketch/sfxbrew/tree/main/skills/sfxbrew , also on Agensi: https://www.agensi.io/skills/sfx-brew-game-sound-effects

Each call gives a new variation. Pass the returned seed to reproduce a sound exactly.

## All sounds

Each page has 12 fixed variations to play, download as WAV or ZIP, or copy as JavaScript.

${byCat}

## Packs

${packs}

## Music lab

- https://sfxbrew.com/lab/ (Chinese: /zh/lab/): browser music studio for game soundtracks. Multitrack timeline, piano roll, drum grid, per-track mute/solo/volume/pan/reverb, undo, autosave. "Generate from a mood" writes a full editable arrangement: Eastern moods (calm, battle, mystery, sad and more) on the pentatonic scale with guqin, pipa, bamboo flute, erhu, strings and Eastern percussion, and Western moods (8-bit overworld and boss, adventure, rock action, campfire acoustic) with seven-note melodies, chiptune voices, synthesized guitars and a drum kit. Exports whole-song WAV, seamless loop WAV, stems (ZIP) and project JSON.

## Web editor links

The editor is at https://sfxbrew.com/editor/ and its URL fragment holds the sound: \`/editor/#<presetId>.<base64url(JSON patch)>\`. Opening it loads that exact sound with sliders for fine-tuning. \`/editor/#<presetId>\` alone opens a fresh random sound from that preset.

## Patch format

\`{ layers: [...], reverb 0-1, echo 0-0.9, echoTime s, drive 0-1, crush 0|1-16 bits, gain 0-1 }\`. Layer: \`type\` tone|fm|string|pluck|bell|noise|sample (string = Karplus-Strong plucked string with \`bright\` 0-1; bell takes optional \`partials\` [[ratio, amp, decayMul]]; sample plays a bundled CC0 recording), \`wave\`, \`freq\`→\`freqEnd\` Hz over \`slideTime\` s, \`start\`, \`attack\`, \`decay\` s, \`vol\`, \`filter\` none|lowpass|highpass|bandpass with \`cutoff\`→\`cutoffEnd\` over \`sweepTime\`, \`q\`, \`vib\` cents, \`vibRate\`, \`rep\`/\`repGap\`/\`repStep\`/\`scale\` penta|chromatic, \`unison\`/\`detune\`, \`fmRatio\`/\`fmIndex\`/\`fmDecay\`.

## Site

Privacy: https://sfxbrew.com/privacy/ · Contact: contact@sfxbrew.com · Source (MIT): https://github.com/2365836149-sketch/sfxbrew
`;
}

/* ---------------- 每类音效一页 ---------------- */
function soundPage(lang, id) {
  const s = SOUNDS[id], t = s[lang], u = UI[lang];
  const items = [];
  for (let i = 0; i < VARIANTS; i++) {
    const patch = variant(id, i);
    items.push({ label: t.name + ' ' + pad(i + 1), file: fileBase(id) + '-' + pad(i + 1), patch, edit: editHref(lang, id, patch) });
  }
  const related = s.related.map(r => '<a class="tile-sm" href="' + soundUrl(lang, r) + '">' + esc(SOUNDS[r][lang].name) + '</a>').join('');
  const c0 = CAT.ENTRIES[id].cat;
  const body = `
<nav class="crumbs"><a href="${PREFIX[lang]}sounds/">${esc(u.library)}</a> <span>/</span> <a href="${catUrl(lang, c0)}">${esc(catName(lang, c0))}</a></nav>
<div class="lib-top">
  <h1>${esc(t.title)}</h1><span class="count">${esc(u.nVariants(VARIANTS))}</span>
  <div class="lib-actions">
    <button class="btn primary" data-act="zip">${esc(u.zipAll(VARIANTS))}</button>
    <button class="btn" data-act="code">${esc(u.codeAll(VARIANTS))}</button>
    <a class="btn" href="${editorUrl(lang, '#' + id)}">${esc(u.editor)}</a>
  </div>
</div>
<p class="lead">${esc(firstSentence(t.intro, lang))}</p>
${cards(lang, items)}
<h2>${esc(u.related)}</h2>
<div class="related">${related}</div>
<details class="more-info">
  <summary>${esc(u.moreInfo(t.name))}</summary>
  <p class="muted">${esc(t.intro)} ${esc(u.fixedNote(t.name, VARIANTS))}</p>
  <div class="info">
    <div>
      <h3>${esc(u.goodFor)}</h3>
      <ul>${t.uses.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>
      <h3>${esc(u.tipH)}</h3>
      <p>${esc(t.tip + u.tipTail)}</p>
      <h3>${esc(u.licenseH)}</h3>
      <p>${esc(u.licenseP)}</p>
    </div>
    <div>
      <h3>${esc(u.agentH)}</h3>
      <p>${esc(u.agentP1)}</p>
      <pre class="cmd">npx sfxbrew ${id} --count 5 --out assets/sfx/${fileBase(id)}.wav</pre>
      <p>${esc(u.agentP2(t.name))}</p>
      <pre class="cmd">claude mcp add sfxbrew -- npx -y sfxbrew mcp</pre>
      <p>${esc(u.skillP)} <a href="https://www.agensi.io/skills/sfx-brew-game-sound-effects">Agensi</a> · <a href="https://github.com/2365836149-sketch/sfxbrew/tree/main/skills/sfxbrew">GitHub</a></p>
    </div>
  </div>
</details>`;
  return {
    file: PREFIX[lang].slice(1) + 'sounds/' + s.slug + '/index.html',
    html: page(lang, {
      title: u.soundMetaTitle(t.title),
      description: u.soundMetaDesc(firstSentence(t.intro, lang), VARIANTS),
      urlPath: soundUrl(lang, id), altPath: soundUrl(other(lang), id),
      side: 'sound:' + id, body,
      ld: soundLd(lang, id),
      data: { zip: fileBase(id) + '-sfxbrew.zip', sounds: items.map(x => ({ file: x.file, patch: x.patch })) }
    })
  };
}

/* ---------------- 主题包 ---------------- */
function packPage(lang, slug) {
  const p = PACKS[slug], t = p[lang], u = UI[lang];
  const items = [];
  p.items.forEach(([id, n]) => {
    for (let i = 0; i < n; i++) {
      const patch = variant(id, i);
      items.push({ label: SOUNDS[id][lang].name + (n > 1 ? ' ' + pad(i + 1) : ''), file: fileBase(id) + '-' + pad(i + 1), patch, edit: editHref(lang, id, patch), category: soundUrl(lang, id) });
    }
  });
  const others = Object.keys(PACKS).filter(k => k !== slug).map(k => '<a class="tile-sm" href="' + packUrl(lang, k) + '">' + esc(PACKS[k][lang].name) + '</a>').join('');
  const body = `
<nav class="crumbs"><a href="${PREFIX[lang]}sounds/">${esc(u.library)}</a> <span>/</span> ${esc(u.packs)}</nav>
<div class="lib-top">
  <h1>${esc(t.title)}</h1><span class="count">${esc(u.packSounds(items.length))}</span>
  <div class="lib-actions">
    <button class="btn primary" data-act="zip">${esc(u.zipPack(items.length))}</button>
    <button class="btn" data-act="code">${esc(u.codePack)}</button>
    ${p.itch ? '<a class="btn" href="' + p.itch + '">' + esc(u.itchPack) + '</a>' : ''}
  </div>
</div>
<p class="lead">${esc(t.intro)}</p>
${cards(lang, items)}
<h2>${esc(u.morePacks)}</h2>
<div class="related">${others}<a class="tile-sm" href="${PREFIX[lang]}sounds/">${esc(u.allCats)}</a></div>`;
  return {
    file: PREFIX[lang].slice(1) + 'packs/' + slug + '/index.html',
    html: page(lang, {
      title: u.packMetaTitle(t.title, items.length),
      description: u.packMetaDesc(firstSentence(t.intro, lang), items.length),
      urlPath: packUrl(lang, slug), altPath: packUrl(other(lang), slug),
      side: 'pack:' + slug, body,
      data: { zip: slug + '-sfxbrew.zip', sounds: items.map(x => ({ file: x.file, patch: x.patch })) }
    })
  };
}

/* ---------------- 音效库检索页（/sounds/）和每个大类的页面（/sounds/c/<大类>/） ----------------
   静态 HTML 里就有全部结果卡片（搜索引擎能看到），search.js 负责搜索、筛选、排序、播放。
   检索页：左栏点大类 = 就地筛选；大类页：只含这一类，左栏大类是普通链接。 */
function searchPage(lang, cat) {
  const u = UI[lang], ids = cat ? idsIn(cat) : Object.keys(SOUNDS), data = [];
  /* 默认顺序：按大类，再按目录顺序 */
  const order = id => CAT.CATEGORIES.findIndex(c => c.id === CAT.ENTRIES[id].cat) * 1000 + Object.keys(CAT.ENTRIES).indexOf(id);
  ids.sort((x, y) => order(x) - order(y));
  const cardsHtml = ids.map((id, i) => {
    const t = SOUNDS[id][lang], p = variant(id, 0), tags = tagsOf(id), cats = CAT.catsOf(id);
    data.push({ id, file: fileBase(id), patch: p });
    const hay = [SOUNDS[id].en.name, SOUNDS[id].zh.name, id, CAT.ENTRIES[id].kw, ...cats.map(c => catName('en', c) + ' ' + catName('zh', c)), ...tags.map(x => tagName('en', x) + ' ' + tagName('zh', x))].join(' ').toLowerCase();
    /* 卡片上的标签：最多 2 个，和大类名重复的不再显示（例如「东方乐器 · 东方」） */
    const cn = catName(lang, cats[0]).toLowerCase();
    const shown = tags.filter(x => /^(style|material|mood):/.test(x)).map(x => tagName(lang, x)).filter(n => !cn.includes(n.toLowerCase())).slice(0, 2);
    return `<article class="card sc" data-i="${i}" data-cats="${cats.join(' ')}" data-tags="${tags.join(' ')}" data-hay="${esc(hay)}" data-dur="${ENGINE.duration(p).toFixed(2)}" data-name="${esc(t.name)}">
  <div class="card-row"><button class="play" aria-label="${esc(u.play + ' ' + t.name)}">${PLAY_SVG}</button><div class="card-id"><a class="card-name" href="${soundUrl(lang, id)}">${esc(t.name)}</a><div class="card-tags">${esc([catName(lang, cats[0]), ...shown].join(' · '))}</div></div><span class="card-dur"></span></div>
  <canvas class="card-wave" aria-hidden="true"></canvas>
  <div class="card-acts"><button class="act act-main wav" title="${esc(u.dlWav)}" aria-label="${esc(u.dlWav + ' ' + t.name)}">${ICON.dl}<b>WAV</b></button>${act('button', 'reroll', 'reroll', u.reroll)}${act('a', 'edit', 'edit', u.edit, ' href="' + editorUrl(lang, '#' + id) + '"')}${act('a', 'more', 'more', u.details, ' href="' + soundUrl(lang, id) + '"')}</div>
</article>`;
  }).join('\n');

  /* 左栏：音效包 / 大类 / 各标签维度（数量按本页的音效算） */
  const countTag = t => ids.filter(id => tagsOf(id).includes(t)).length;
  const catLinks = usedCats().map(c => {
    const n = cat ? idsIn(c).length : ids.filter(id => CAT.catsOf(id).includes(c)).length;
    const href = catUrl(lang, c), on = c === cat;
    return `<a href="${href}" data-cat="${c}"${on ? ' class="on" aria-current="page"' : ''}>${esc(catName(lang, c))} <i>${n}</i></a>`;
  }).join('');
  const facets = Object.entries(CAT.TAGS).map(([d, dim]) => {
    const vals = dim.values.map(v => ({ t: d + ':' + v.id, label: v[lang], n: countTag(d + ':' + v.id) })).filter(x => x.n);
    if (!vals.length) return '';
    return `<div class="side-g facet"><p class="sec-h">${esc(dim[lang])}</p><div class="side-l">${vals.map(x => `<label class="fchk"><input type="checkbox" value="${x.t}"> <span>${esc(x.label)}</span> <i>${x.n}</i></label>`).join('')}</div></div>`;
  }).join('');
  const sideHtml = `<button class="lib-side-toggle" aria-expanded="false" onclick="var o=this.parentNode.classList.toggle('side-open');this.setAttribute('aria-expanded',o)"><b>${esc(u.filters)}</b><i id="fcount" hidden></i> <span>▾</span></button>
<nav class="lib-side" aria-label="${esc(u.filters)}">
${sheetHead(u.filters, u.done)}
<div class="side-g"><div class="side-l"><a href="${PREFIX[lang]}sounds/" data-cat=""${cat ? '' : ' class="on"'}>${esc(u.allCats)} <i>${Object.keys(SOUNDS).length}</i></a></div></div>
<div class="side-g"><p class="sec-h">${esc(u.categoriesH)}</p><div class="side-l cat-links">${catLinks}</div></div>
${facets}
<div class="side-g"><p class="sec-h">${esc(u.packs)}</p><div class="side-l">${Object.keys(PACKS).map(k => `<a href="${packUrl(lang, k)}">${esc(PACKS[k][lang].name)}</a>`).join('')}</div></div>
</nav>`;
  const cc = cat ? CAT_COPY[cat][lang] : null;
  const body = `
${cat ? `<nav class="crumbs"><a href="${PREFIX[lang]}sounds/">${esc(u.library)}</a> <span>/</span> ${esc(catName(lang, cat))}</nav>` : ''}
<div class="lib-top">
  <h1>${esc(cat ? cc.title : u.libTitle)}</h1>
  <input id="sq" class="search sq" type="search" placeholder="${esc(u.searchPh)}" autocomplete="off" aria-label="${esc(u.searchPh)}">
  <select id="ssort" class="ssort" aria-label="${esc(u.sortDefault)}"><option value="">${esc(u.sortDefault)}</option><option value="name">${esc(u.sortName)}</option><option value="dur">${esc(u.sortDur)}</option></select>
  <span id="scount" class="count"></span>
  <button id="sclear" class="link" hidden>${esc(u.clearAll)}</button>
</div>
${cat ? `<p class="lead">${esc(cc.intro)}</p>` : `<p class="lead">${esc(u.libShort(Object.keys(SOUNDS).length, VARIANTS))}</p>
<div class="pack-banners">${Object.keys(PACKS).map((k, i) => `<a class="pack-banner${i === 0 ? ' main' : ''}" href="${packUrl(lang, k)}"><span class="pack-glyph" aria-hidden="true">${PACK_GLYPH[k] || '音'}</span><span class="pack-txt"><small>${esc(u.packKicker)}</small><b>${esc(PACKS[k][lang].name)}</b><span>${esc(firstSentence(PACKS[k][lang].intro, lang))}</span></span><span class="pack-go">${esc(u.openPack)}</span></a>`).join('')}</div>
<h2 class="lib-h2">${esc(u.allSoundsH)}</h2>`}
<div id="sresults" class="cards">${cardsHtml}</div>
<p id="sempty" class="muted" hidden>${esc(u.noResults)}</p>
${cat ? '' : `<details class="more-info"><summary>${esc(u.aboutLib)}</summary><p class="muted">${esc(u.libLead(Object.keys(SOUNDS).length, VARIANTS))}</p></details>`}`;
  const urlPath = cat ? catUrl(lang, cat) : PREFIX[lang] + 'sounds/', altPath = cat ? catUrl(other(lang), cat) : PREFIX[other(lang)] + 'sounds/';
  return {
    file: urlPath.slice(1) + 'index.html',
    html: page(lang, {
      title: cat ? cc.title + ' — ' + u.nSounds(ids.length) + ' | SFX Brew' : u.libMetaTitle,
      description: cat ? cc.intro + ' ' + u.libMetaTail : u.libMetaDesc,
      urlPath, altPath, sideHtml, body,
      data: { mode: cat ? 'cat' : 'all', i18n2: { showing: u.showing('{n}', '{m}'), showN: u.showN('{n}') }, sounds: data },
      scripts: '<script src="/presets.js"></script>\n<script src="/search.js"></script>'
    })
  };
}

/* ---------------- 实验室切换栏（编曲工作室 / 文字生成音效 / 文字作曲，两个实验室页面共用） ---------------- */
function labNav(lang, active) {
  const st = STUDIO[lang];
  const tab = (key, href, label, badge) => (key === active
    ? '<span class="lab-tab on" aria-current="page">' : (href ? '<a class="lab-tab" href="' + href + '">' : '<span class="lab-tab off" aria-disabled="true">')) +
    esc(label) + (badge ? ' <i>' + esc(badge) + '</i>' : '') + (key !== active && href ? '</a>' : '</span>');
  return '<nav class="lab-nav" aria-label="' + esc(UI[lang].navLab) + '">' +
    tab('studio', PREFIX[lang] + 'lab/', st.expStudio) + tab('music', PREFIX[lang] + 'music/', st.expTextShort) + '</nav>';
}

/* ---------------- 配乐页 = 编曲工作室（满屏工具，说明文字在下面） ---------------- */
function labPage(lang) {
  const st = STUDIO[lang], u = UI[lang], m = MUSIC[lang];
  const urlPath = PREFIX[lang] + 'lab/', altPath = PREFIX[other(lang)] + 'lab/';
  const alt = (l, p) => '<link rel="alternate" hreflang="' + HREFLANG[l] + '" href="' + SITE + p + '">';
  const paths = { [lang]: urlPath, [other(lang)]: altPath };
  const btn = (id, label, icon, extra) => `<button id="${id}" class="st-ib${extra ? ' ' + extra : ''}" title="${esc(label)}" aria-label="${esc(label)}">${icon}</button>`;
  const ICON = {
    home: '<svg viewBox="0 0 16 16"><path d="M3 3v10M13 3 6 8l7 5z"/></svg>',
    play: '<svg viewBox="0 0 16 16" class="i-play"><path d="M4 2.5v11l9-5.5z"/></svg><svg viewBox="0 0 16 16" class="i-stop"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>',
    loop: '<svg viewBox="0 0 16 16"><path d="M3 7V6a2 2 0 0 1 2-2h7l-2-2M13 9v1a2 2 0 0 1-2 2H4l2 2" fill="none"/></svg>',
    metro: '<svg viewBox="0 0 16 16"><path d="M6 2h4l3 12H3zM8 10l4-6" fill="none"/></svg>',
    undo: '<svg viewBox="0 0 16 16"><path d="M5 3 2 6l3 3M2 6h8a4 4 0 0 1 0 8H7" fill="none"/></svg>',
    redo: '<svg viewBox="0 0 16 16"><path d="m11 3 3 3-3 3M14 6H6a4 4 0 0 0 0 8h3" fill="none"/></svg>',
    zin: '<svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" fill="none"/></svg>',
    zout: '<svg viewBox="0 0 16 16"><path d="M3 8h10" fill="none"/></svg>'
  };
  const moods = Object.entries(m.moods).map(([id, [name, desc]]) => `<button class="st-mood" data-mood="${id}"><b>${esc(name)}</b><span>${esc(desc)}</span></button>`).join('');
  const qOpts = Object.entries(st.q).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  const appData = { lang, i18n: st.i18n };
  const html = `<!doctype html>
<html lang="${HTML_LANG[lang]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(st.title)} | SFX Brew</title>
<meta name="description" content="${esc(st.metaDesc)}">
<link rel="canonical" href="${SITE + urlPath}">
${alt('en', paths.en)}
${alt('zh', paths.zh)}
<link rel="alternate" hreflang="x-default" href="${SITE + paths.en}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(st.title)}">
<meta property="og:description" content="${esc(st.metaDesc)}">
<meta property="og:url" content="${SITE + urlPath}">
${ogImage(lang)}
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/studio/studio.css">
</head>
<body class="st-page">
${siteBar(lang, 'lab', altPath)}
${labNav(lang, 'studio')}
<div class="st-app">
<header class="st-top">
  <input id="st-title" class="st-title" placeholder="${esc(st.untitled)}" spellcheck="false" aria-label="${esc(st.untitled)}">
  <div class="st-group">${btn('st-home', st.toStart, ICON.home)}${btn('st-play', st.play, ICON.play, 'st-playbtn')}${btn('st-loop', st.loop, ICON.loop)}${btn('st-metro', st.metronome, ICON.metro)}</div>
  <div class="st-lcd" aria-live="off"><b id="st-bar">1.1</b><span id="st-time">0:00.0</span></div>
  <div class="st-group st-proj">
    <label class="st-mini"><span>${esc(st.tempo)}</span><input id="st-tempo" type="number" min="30" max="240" step="1"></label>
    <label class="st-mini"><span>${esc(st.key)}</span><select id="st-root"></select></label>
    <label class="st-mini"><span>${esc(st.mode)}</span><select id="st-mode"></select></label>
    <button id="st-lock" class="st-tb" title="${esc(st.scaleLockTip)}">${esc(st.scaleLock)}</button>
  </div>
  <div class="st-group">${btn('st-undo', st.undo, ICON.undo)}${btn('st-redo', st.redo, ICON.redo)}</div>
  <div class="st-group st-zoomg">${btn('st-zout', st.zoomOut, ICON.zout)}${btn('st-zin', st.zoomIn, ICON.zin)}</div>
  <div class="st-spacer"></div>
  <button id="st-new" class="st-tb">${esc(st.newProject)}</button>
  <button id="st-export" class="st-tb primary" data-pop>${esc(st.exportBtn)} ▾</button>
</header>
<p class="st-mobile">${esc(st.mobile)}</p>
<main class="st-main">
  <aside id="st-heads" class="st-heads">
    <div id="st-heads-in">
      <div class="st-lanes"><span style="height:14px">${esc(st.loopLane)}</span><span style="height:20px">${esc(st.barsLane)}</span><span style="height:18px">${esc(st.secLane)}</span><span style="height:20px">${esc(st.chordLane)}</span></div>
      <div id="st-heads-list"></div>
      <div class="st-addrow"><button id="st-add" class="st-tb" data-pop>${esc(st.addTrack)}</button></div>
    </div>
  </aside>
  <section class="st-tl-wrap"><div id="st-tl" class="st-scroll"><div id="st-tl-sizer"></div></div><canvas id="st-tl-cv" aria-hidden="true"></canvas></section>
  <aside id="st-insp" class="st-insp"></aside>
</main>
<section id="st-roll" class="st-roll">
  <div id="st-roll-grip" class="st-grip" aria-hidden="true"></div>
  <div class="st-roll-bar">
    <b id="st-roll-title"></b>
    <label class="st-mini"><span>${esc(st.quantGrid)}</span><select id="st-roll-q">${qOpts}</select></label>
    <button id="st-roll-quant" class="st-tb">${esc(st.quantize)}</button>
    <button id="st-roll-loop" class="st-tb">${esc(st.loopThis)}</button>
    ${btn('st-roll-zout', st.zoomOut, ICON.zout)}${btn('st-roll-zin', st.zoomIn, ICON.zin)}
    <span class="st-roll-hint">${esc(st.rollHint)}</span>
    <button id="st-roll-close" class="st-ib" title="${esc(st.close)}" aria-label="${esc(st.close)}">✕</button>
  </div>
  <div class="st-roll-body"><div id="st-roll-scroll" class="st-scroll"><div id="st-roll-sizer"></div></div><canvas id="st-roll-cv" aria-hidden="true"></canvas></div>
</section>
<footer class="st-status"><span id="st-status-msg" role="status"></span></footer>
</div>

<div id="st-add-menu" class="st-pop" hidden></div>
<div id="st-export-menu" class="st-pop" hidden>
  <button id="x-song">${esc(st.xSong)}</button><button id="x-loop">${esc(st.xLoop)}</button><button id="x-stems">${esc(st.xStems)}</button>
  <hr><button id="x-save">${esc(st.xSave)}</button><button id="x-open">${esc(st.xOpen)}</button>
</div>
<input id="st-file" type="file" accept=".json,application/json" hidden>

<div id="st-start" class="st-start" hidden>
  <div class="st-start-box" role="dialog" aria-labelledby="st-start-h">
    <button id="st-start-close" class="st-ib st-x" aria-label="${esc(st.close)}">✕</button>
    <h2 id="st-start-h">${esc(st.startH)}</h2>
    <p>${esc(st.startP)}</p>
    <h3>${esc(st.moodsH)}</h3>
    <div class="st-moods">${moods}</div>
    <div class="st-start-row">
      <button id="st-blank" class="st-mood"><b>${esc(st.blank)}</b><span>${esc(st.blankP)}</span></button>
      <button id="st-start-open" class="st-tb">${esc(st.openFile)}</button>
      <button id="st-start-resume" class="st-tb primary" hidden>${esc(st.resume)}</button>
    </div>
  </div>
</div>

<section class="st-about">
  <h1>${esc(st.aboutH)}</h1>
  ${st.aboutP.map(p => '<p>' + esc(p) + '</p>').join('\n  ')}
  <p class="foot-meta"><a href="${PREFIX[lang]}sounds/">${esc(u.navLibrary)}</a><a href="${privacyUrl(lang)}">${esc(PRIVACY[lang].h)}</a><a href="/samples/CREDITS.md">${esc(u.credits)}</a><a href="https://github.com/2365836149-sketch/sfxbrew">GitHub</a></p>
</section>
<script type="application/json" id="studio-data">${jsonForHtml(appData)}</script>
<script src="/engine.js"></script>
<script src="/shared.js"></script>
<script src="/music.js"></script>
<script src="/studio/project.js"></script>
<script src="/studio/instruments.js"></script>
<script src="/studio/player.js"></script>
<script src="/studio/smart.js"></script>
<script src="/studio/roll.js"></script>
<script src="/studio/app.js"></script>
${analyticsTag()}
</body>
</html>
`;
  return { file: PREFIX[lang].slice(1) + 'lab/index.html', html };
}

/* ---------------- 文字生成音效：2026-11-28 起暂停 ----------------
   AI 生成（sfx-pro 后端）先关掉，只保留引擎生成。地址留着，旧链接和收藏能看到说明。
   恢复时把 git 历史里原来的 textSfxPage 拿回来（textsfx.js 和 TEXTSFX 文案都还在）。 */
const PAUSED = {
  en: { title: 'Text to sound effect is paused | SFX Brew', h: 'Text to sound effect is paused',
    p: 'AI generation from a text description is switched off for now. Everything else still works and is free: tweak a preset in the editor, grab ready-made sounds from the library, or let your coding agent make them with the MCP server.',
    links: [['editor', 'Open the editor'], ['library', 'Browse the library'], ['vfx', '2D effects']] },
  zh: { title: '文字生成音效已暂停 | SFX Brew', h: '文字生成音效已暂停',
    p: '用文字描述生成音效的 AI 功能暂时关闭了。其他功能照常免费：在音效编辑器里调预设、从音效库拿现成的声音，或者让 AI 编程助手通过 MCP 服务器帮你生成。',
    links: [['editor', '打开音效编辑器'], ['library', '逛逛音效库'], ['vfx', '2D 特效']] }
};
function textSfxPage(lang) {
  const P = PAUSED[lang], href = { editor: editorUrl(lang), library: PREFIX[lang] + 'sounds/', vfx: vfxUrl(lang) };
  const body = '<article class="prose"><h1>' + esc(P.h) + '</h1><p>' + esc(P.p) + '</p><p class="home-cta">' +
    P.links.map(([k, label], i) => '<a class="btn' + (i ? '' : ' primary') + '" href="' + href[k] + '">' + esc(label) + '</a>').join('') + '</p>' + '</article>';
  return { file: PREFIX[lang].slice(1) + 'lab/sfx/index.html', html: page(lang, { title: P.title, description: P.h, urlPath: textSfxUrl(lang), altPath: textSfxUrl(other(lang)),
    body, side: 'index', noAds: true, scripts: ' ', active: 'none' }).replace('</head>', '<meta name="robots" content="noindex">\n</head>') };
}

/* ---------------- 2D 特效（预览 + 下载引擎包） ---------------- */
const VFXPAGE = {
  en: { title: 'Free 2D Game VFX with Matching Sounds: Sword Qi, Lightning, Explosion | SFX Brew', metaDesc: 'Procedural 2D effects for games, in smooth or pixel-art style, each paired with its sound. Download a ready pack for Godot 4, Unity, Phaser, PixiJS or GameMaker. Free for commercial use.',
    h: '2D effects', sub: 'Every effect is drawn by code, not painted, so each seed gives a new take. Pick a style and colours, then download a pack your engine opens directly, with the matching sound inside.',
    fx: { swordQi: 'A crescent of sword energy that sweeps and fades.', spell: 'Light gathers into a ball, then releases a ring and a burst.', hit: 'A sharp impact star with sparks, for punches and blade hits.', lightning: 'A forked bolt strikes the ground with a flash, shockwave and sparks.', talisman: 'A paper talisman lights up a magic circle and bursts into scraps of light.', breakthrough: 'Qi spirals into a ground circle, then a pillar of light breaks through.', explosion: 'A fireball with flying embers, debris and a rising cloud of smoke.', aura: 'A looping ground circle with rising motes, for buffs and cultivation.' },
    names: { swordQi: 'Sword qi', spell: 'Spell', hit: 'Hit', lightning: 'Lightning', talisman: 'Talisman', breakthrough: 'Breakthrough', explosion: 'Explosion', aura: 'Aura (loop)' },
    play: 'Play', again: 'New take', loop: 'Loop', style: 'Style', hd: 'Smooth', pixel: 'Pixel art', colours: 'Colours', dflt: 'Default', speed: 'Speed', scale: 'Pixel size', bg: 'Preview background',
    bgs: { night: 'Night', grass: 'Grass', stone: 'Stone', paper: 'Paper', check: 'Transparent' },
    themes: { fire: 'Fire', ice: 'Ice', thunder: 'Thunder', dark: 'Shadow', holy: 'Holy', poison: 'Poison', blood: 'Blood', jade: 'Jade' },
    sound: 'With the matching sound', zip: 'Download engine pack (.zip)', png: 'Sprite sheet only (.png)',
    inZip: 'The pack has a sprite sheet, single frames, atlas JSON (Phaser, PixiJS), a Godot 4 scene that plays the effect with its sound and frees itself, 3 sound variations, and a README with steps for Godot, Unity, Phaser, PixiJS and GameMaker.',
    cmdH: 'Same thing from the command line or an AI agent', copy: 'Copy', copied: 'Copied',
    meta: '{n} frames · {fps} fps · {s} px · seed {seed}', license: 'Free for commercial and non-commercial use, no attribution required.' },
  zh: { title: '免费 2D 游戏特效，带配套音效：剑气、雷电、符箓、爆炸 | SFX Brew', metaDesc: '程序生成的 2D 游戏特效，高清或像素风，每个都配好音效。一键下载 Godot 4、Unity、Phaser、PixiJS、GameMaker 能直接用的素材包，可免费商用。',
    h: '2D 特效', sub: '每个特效都是代码画出来的，不是手绘，所以每个种子都是新的一版。选好画风和颜色，下载的素材包引擎能直接打开，同名音效也在里面。',
    fx: { swordQi: '一道月牙形剑气，扫过去再散开。', spell: '灵光汇聚成球，再放出一圈光环和光点。', hit: '带火花的击中星芒，适合拳脚和刀剑命中。', lightning: '分叉的闪电劈到地面，带闪光、冲击波和火花。', talisman: '符纸亮起，点开法阵，然后化作纸屑和光点。', breakthrough: '灵气螺旋汇入地面法阵，一道光柱冲天而起。', explosion: '火球炸开，火星、碎石四溅，升起一团黑烟。', aura: '循环播放的地面法阵和上升的光点，适合增益和修炼状态。' },
    names: { swordQi: '剑气', spell: '法术', hit: '击中', lightning: '雷电', talisman: '符箓', breakthrough: '突破', explosion: '爆炸', aura: '光环（循环）' },
    play: '播放', again: '换一个', loop: '循环', style: '画风', hd: '高清', pixel: '像素风', colours: '颜色', dflt: '默认', speed: '速度', scale: '像素放大', bg: '预览背景',
    bgs: { night: '夜色', grass: '草地', stone: '石板', paper: '宣纸', check: '透明' },
    themes: { fire: '火', ice: '冰', thunder: '雷', dark: '暗', holy: '圣光', poison: '毒', blood: '血', jade: '玉' },
    sound: '附带同名音效', zip: '下载引擎素材包（.zip）', png: '只下载图集（.png）',
    inZip: '素材包里有横排图集、单帧 PNG、图集 JSON（Phaser、PixiJS 用）、Godot 4 场景（播放特效和音效，播完自动删除）、3 个音效变体，以及 Godot、Unity、Phaser、PixiJS、GameMaker 的使用说明。',
    cmdH: '用命令行或 AI 助手也能生成同样的东西', copy: '复制', copied: '已复制',
    meta: '{n} 帧 · {fps} fps · {s} 像素 · 种子 {seed}', license: '可免费用于商业和非商业项目，无需署名。' }
};
const VFXLIB = require('../vfx.js');
const VFX_LIST = VFXLIB.LIST;
const VFX_THEMES = { fire: '#ff7a1a', ice: '#6fd6ff', thunder: '#b58cff', dark: '#7e22ce', holy: '#ffd24a', poison: '#5fd13a', blood: '#d61f2c', jade: '#2fbf8f' };
function vfxPage(lang) {
  const t = VFXPAGE[lang], u = UI[lang];
  const urlPath = vfxUrl(lang), altPath = vfxUrl(other(lang));
  const seg = (attr, items) => items.map(([v, label, extra]) => `<button type="button" class="vx-opt" data-${attr}="${v}" aria-pressed="false">${extra || ''}${esc(label)}</button>`).join('');
  const sounds = {};
  VFX_LIST.forEach(id => { const snd = VFXLIB.EFFECTS[id].sound; if (snd && SOUNDS[snd]) sounds[id] = Array.from({ length: 6 }, (_, i) => variant(snd, i)); });
  const data = { lang, i18n: { meta: t.meta, copied: t.copied }, fx: t.fx, sounds };
  const sw = c => `<i class="vx-sw" style="background:${c}"></i>`;
  const html = `<!doctype html>
<html lang="${HTML_LANG[lang]}">
<head>
${headTags(lang, { title: t.title, description: t.metaDesc, urlPath, altPath })}
<link rel="stylesheet" href="/style.css">
</head>
<body>
${siteBar(lang, 'vfx', altPath)}
<main class="vx">
  <div class="vx-head"><h1>${esc(t.h)}</h1><p class="ts-sub">${esc(t.sub)}</p></div>
  <div class="vx-fx" role="group" aria-label="${esc(t.h)}">${seg('fx', VFX_LIST.map(id => [id, t.names[id]]))}</div>
  <div class="vx-body">
    <div class="vx-stage">
      <canvas id="vx-cv" width="512" height="512" aria-label="${esc(t.h)}"></canvas>
      <p id="vx-desc" class="vx-desc"></p>
      <div class="vx-ctl">
        <button type="button" id="vx-play" class="btn primary">${PLAY_SVG}${esc(t.play)}</button>
        <button type="button" id="vx-again" class="btn">${ICON.reroll}${esc(t.again)}</button>
        <button type="button" id="vx-loop" class="btn" aria-pressed="false">${esc(t.loop)}</button>
        <span id="vx-meta" class="vx-meta"></span>
      </div>
      <div class="vx-row"><span class="vx-lbl">${esc(t.bg)}</span><div class="vx-opts">${seg('bg', Object.entries(t.bgs))}</div></div>
    </div>
    <div class="vx-side">
      <div class="vx-row"><span class="vx-lbl">${esc(t.style)}</span><div class="vx-opts">${seg('style', [['hd', t.hd + ' 128'], ['pixel', t.pixel + ' 48']])}</div></div>
      <div class="vx-row" id="vx-scale-row" hidden><span class="vx-lbl">${esc(t.scale)}</span><div class="vx-opts">${seg('scale', [[1, '1×'], [2, '2×'], [4, '4×']])}</div></div>
      <div class="vx-row"><span class="vx-lbl">${esc(t.colours)}</span><div class="vx-opts">${seg('pal', [['', t.dflt]].concat(Object.keys(VFX_THEMES).map(k => [k, t.themes[k], sw(VFX_THEMES[k])])))}</div></div>
      <div class="vx-row"><span class="vx-lbl">${esc(t.speed)}</span><div class="vx-opts">${seg('speed', [[0.75, '0.75×'], [1, '1×'], [1.5, '1.5×']])}</div></div>
      <label class="vx-chk"><input type="checkbox" id="vx-sound" checked> ${esc(t.sound)}</label>
      <button type="button" id="vx-zip" class="btn primary big vx-wide">${ICON.dl}${esc(t.zip)}</button>
      <button type="button" id="vx-png" class="btn vx-wide">${esc(t.png)}</button>
      <p class="ts-note">${esc(t.inZip)}</p>
      <p class="ts-note">${esc(t.license)}</p>
    </div>
  </div>
  <section class="vx-cmdbox">
    <h2>${esc(t.cmdH)}</h2>
    <div class="vx-cmdrow"><pre id="vx-cmd" class="cmd"></pre><button type="button" id="vx-copy" class="btn">${esc(t.copy)}</button></div>
    <p class="ts-note"><a href="${introUrl(lang)}#agents">${esc(u.navAgents)}</a></p>
  </section>
</main>
<footer class="site-foot"><div class="site-foot-in"><b>SFX Brew</b><span>${esc(u.footShort)}</span><span class="site-foot-links"><a href="${PREFIX[lang]}sounds/">${esc(u.navLibrary)}</a><a href="${privacyUrl(lang)}">${esc(PRIVACY[lang].h)}</a><a href="https://github.com/2365836149-sketch/sfxbrew">GitHub</a></span></div></footer>
<script type="application/json" id="vx-data">${jsonForHtml(data)}</script>
<script src="/engine.js"></script>
<script src="/shared.js"></script>
<script src="/vfx.js"></script>
<script src="/vfxpack.js"></script>
<script src="/vfxpage.js"></script>
${analyticsTag()}
</body>
</html>
`;
  return { file: PREFIX[lang].slice(1) + 'vfx/index.html', html };
}

/* ---------------- 文字作曲 / SoundFont 配乐（/music/）：全部在浏览器 Worker 里渲染 ---------------- */
const musicUrl = lang => PREFIX[lang] + 'music/';
const MUSICPAGE = {
  en: { title: 'Free Game Music Generator: Describe It, Download WAV, Stems and MIDI | SFX Brew', metaDesc: 'Type what your game scene sounds like and get a full arrangement played by 71 real sampled instruments, rendered in your browser. Download the loop WAV, per-instrument stems and MIDI. Free for commercial use, no sign-up.',
    h: 'Game music from a sentence', sub: 'Describe the scene, pick a style, or both. The arrangement is composed and played by sampled instruments right in your browser, so nothing is uploaded and the same seed always gives the same piece.',
    ph: 'e.g. rainy night detective, slow, piano and sax, no drums', gen: 'Compose', again: 'New take', styleH: 'Style', auto: 'From description', random: 'Surprise me',
    tempo: 'Tempo', tempoAuto: 'auto', seed: 'Seed', loop: 'Loop', tracksH: 'Instruments in this piece', off: 'off',
    roles: { melody: 'Melody', counter: 'Counter melody', pad: 'Pad', accomp: 'Accompaniment', bass: 'Bass', drums: 'Drums' },
    dlWav: 'Download WAV', dlStems: 'Stems (.zip)', dlMidi: 'MIDI', stemsNote: 'Stems are one WAV per instrument, rendered to the same length. The ZIP also has sfxbrew-music.json for the free sfxbrew-music player, which fades layers in by intensity and switches pieces on the bar line in your web game.', runtime: 'sfxbrew-music player (GitHub)',
    cmdH: 'Same piece from the command line or an AI agent', copy: 'Copy', copied: 'Copied', cmdNote: 'Needs sfxbrew 0.5 or later. The first run downloads the 51 MB SoundFont once.',
    galleryH: 'Instrument library', gallerySub: 'Click to hear any instrument. Sizes are what your browser downloads the first time; after that they are cached.',
    groups: { keys: 'Keys', mallets: 'Mallets and bells', guitars: 'Plucked', bass: 'Bass', strings: 'Strings', winds: 'Winds', brass: 'Brass', synth: 'Synth and choir', drums: 'Drums and percussion' },
    stage: { compose: 'Composing', load: 'Loading instruments', render: 'Playing it through', stems: 'Rendering stems' },
    meta: '{style} · {tempo} BPM · {sec} s · seed {seed}', error: 'Something went wrong: ', mobileNote: 'Light instruments are switched on by default on phones.',
    license: 'Music you make here is yours to use in commercial and non-commercial games, no attribution required. Instruments come from the MuseScore MS Basic SoundFont (MIT license, copyright notice in /sf/LICENSE.md).',
    lab: 'Want to edit notes by hand? Open the Music Lab', lite: 'Light instruments (faster on phones)', liteNote: 'Strings, piano and the warm pad load as 1 to 5 MB light versions instead of 2 to 15 MB. They sound a little different, so the command below gives the full-quality version of this piece.', styles: { lofi: 'Lo-fi', synthwave: 'Synthwave', jrpg: 'JRPG town waltz', dungeon: 'Dungeon march', guochao: 'Guochao', bossanova: 'Bossa nova', cyberpunk: 'Cyberpunk combat', tavern: 'Tavern', noir: 'Noir jazz', ambientSpace: 'Space ambient', tropical: 'Tropical', wuxiaHero: 'Wuxia hero', vlogChill: 'Cozy daily', techReview: 'Tech promo', funnyMeme: 'Comedy', suspenseTalk: 'Suspense', casualPuzzle: 'Casual puzzle', gachaLobby: 'Gacha lobby' } },
  zh: { title: '免费游戏配乐生成器：一句话写曲，下载 WAV、分轨和 MIDI | SFX Brew', metaDesc: '用一句话描述游戏场景，生成完整编曲，由 71 种真实采样乐器在你的浏览器里演奏。可下载循环 WAV、分轨和 MIDI。可免费商用，不用注册。',
    h: '一句话写游戏配乐', sub: '描述场景、选一个风格，或者两样都给。编曲和演奏都在你的浏览器里完成，不上传任何东西；同一个种子永远得到同一首曲子。',
    ph: '比如：雨夜侦探，慢一点，钢琴和萨克斯，不要鼓', gen: '作曲', again: '换一首', styleH: '风格', auto: '按描述', random: '随机来一首',
    tempo: '速度', tempoAuto: '自动', seed: '种子', loop: '循环', tracksH: '这首曲子的乐器', off: '关闭',
    roles: { melody: '主旋律', counter: '副旋律', pad: '铺底', accomp: '伴奏', bass: '贝斯', drums: '鼓' },
    dlWav: '下载 WAV', dlStems: '分轨（.zip）', dlMidi: 'MIDI', stemsNote: '分轨是每个乐器一个 WAV，长度相同。ZIP 里还有 sfxbrew-music.json，配合免费的 sfxbrew-music 播放器，网页游戏里可以按紧张程度叠加声部、在小节线上切换曲子。', runtime: 'sfxbrew-music 播放器（GitHub）',
    cmdH: '用命令行或 AI 助手生成同一首', copy: '复制', copied: '已复制', cmdNote: '需要 sfxbrew 0.5 及以上。第一次运行会下载一次 51 MB 的音色库。',
    galleryH: '乐器库', gallerySub: '点一下就能试听。大小是浏览器第一次要下载的量，之后会缓存。',
    groups: { keys: '键盘', mallets: '敲击与钟琴', guitars: '弹拨', bass: '贝斯', strings: '弦乐', winds: '木管与民族吹管', brass: '铜管', synth: '合成器与合唱', drums: '鼓组与打击乐' },
    stage: { compose: '正在编曲', load: '正在加载乐器', render: '正在演奏', stems: '正在渲染分轨' },
    meta: '{style} · {tempo} BPM · {sec} 秒 · 种子 {seed}', error: '出错了：', mobileNote: '手机上默认使用轻量乐器。',
    license: '在这里生成的音乐可以免费用于商业和非商业游戏，无需署名。乐器来自 MuseScore 的 MS Basic 音色库（MIT 许可，版权声明见 /sf/LICENSE.md）。',
    lab: '想手动改音符？打开配乐实验室', lite: '轻量乐器（手机加载更快）', liteNote: '弦乐、钢琴和温暖铺底改用 1 到 5 MB 的轻量版，而不是 2 到 15 MB。声音略有不同，所以下面的命令生成的是这首曲子的完整音质版本。', styles: { lofi: 'Lo-fi', synthwave: '合成器浪潮', jrpg: 'JRPG 城镇圆舞曲', dungeon: '地牢进行曲', guochao: '国潮', bossanova: '巴萨诺瓦', cyberpunk: '赛博战斗', tavern: '酒馆', noir: '黑色爵士', ambientSpace: '太空氛围', tropical: '热带', wuxiaHero: '武侠江湖', vlogChill: '治愈日常', techReview: '科技宣传', funnyMeme: '搞笑', suspenseTalk: '悬疑', casualPuzzle: '休闲消除', gachaLobby: '抽卡大厅' } }
};
const SF_MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'sf', 'manifest.json'), 'utf8'));
const INST_NAMES = require('./instruments.js');
const kbText = kb => kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB';
function musicPage(lang) {
  const t = MUSICPAGE[lang], u = UI[lang];
  const urlPath = musicUrl(lang), altPath = musicUrl(other(lang));
  const styles = Object.keys(band.STYLES);
  const insts = {};
  Object.entries(SF_MANIFEST.instruments).forEach(([k, v]) => { insts[k] = { kb: Math.round(v.bytes / 1024), liteKb: v.lite ? Math.round(v.lite.bytes / 1024) : undefined, group: v.group, drums: v.drums, program: v.program, name: (INST_NAMES[k] || {})[lang] || k }; });
  const data = { lang, i18n: { meta: t.meta, copied: t.copied, stage: t.stage, error: t.error, roles: t.roles, off: t.off, tempoAuto: t.tempoAuto, liteNote: t.liteNote }, styles: t.styles, groups: t.groups, insts, worker: stampAssets('src="/musicworker.js"').slice(5, -1) };
  const chip = (v, label) => `<button type="button" class="vx-opt" data-style="${v}" aria-pressed="false">${esc(label)}</button>`;
  const gallery = Object.keys(t.groups).map(g => `<div class="mu-grp"><h3>${esc(t.groups[g])}</h3><div class="mu-insts">` +
    Object.entries(insts).filter(([, v]) => v.group === g).map(([k, v]) => `<button type="button" class="mu-inst" data-inst="${k}">${PLAY_SVG}<span>${esc(v.name)}</span><i data-kb="${v.kb}"${v.liteKb ? ' data-lite-kb="' + v.liteKb + '"' : ''}>${kbText(v.kb)}</i></button>`).join('') + '</div></div>').join('');
  const ld = { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'SFX Brew ' + t.h, url: SITE + urlPath, applicationCategory: 'MultimediaApplication', operatingSystem: 'Any (web browser)', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, description: t.metaDesc, inLanguage: HTML_LANG[lang] };
  const html = `<!doctype html>
<html lang="${HTML_LANG[lang]}">
<head>
${headTags(lang, { title: t.title, description: t.metaDesc, urlPath, altPath })}
<link rel="stylesheet" href="/style.css">
<script type="application/ld+json">${jsonForHtml(ld)}</script>
</head>
<body>
${siteBar(lang, 'music', altPath)}
<main class="vx mu">
  <div class="vx-head"><h1>${esc(t.h)}</h1><p class="ts-sub">${esc(t.sub)}</p></div>
  <form id="mu-form" class="mu-form" autocomplete="off">
    <label class="sr-only" for="mu-prompt">${esc(t.h)}</label>
    <textarea id="mu-prompt" rows="2" maxlength="300" placeholder="${esc(t.ph)}"></textarea>
    <button type="submit" id="mu-go" class="btn primary big">${PLAY_SVG}${esc(t.gen)}</button>
  </form>
  <div class="vx-row"><span class="vx-lbl">${esc(t.styleH)}</span><div class="vx-opts" id="mu-styles">${chip('', t.auto)}${styles.map(s => chip(s, t.styles[s] || s)).join('')}${chip('random', t.random)}</div></div>
  <div class="vx-body">
    <div class="vx-stage mu-stage">
      <div id="mu-progress" class="mu-progress" hidden><div class="mu-bar"><i id="mu-bar-fill"></i></div><span id="mu-stage-txt" aria-live="polite"></span></div>
      <p id="mu-err" class="mu-err" role="alert" hidden></p>
      <audio id="mu-audio" controls preload="none"></audio>
      <div class="vx-ctl">
        <button type="button" id="mu-again" class="btn" disabled>${ICON.reroll}${esc(t.again)}</button>
        <button type="button" id="mu-loop" class="btn" aria-pressed="true">${esc(t.loop)}</button>
        <label class="mu-num">${esc(t.tempo)} <input type="number" id="mu-tempo" min="40" max="200" step="1" placeholder="${esc(t.tempoAuto)}"></label>
        <label class="mu-num">${esc(t.seed)} <input type="number" id="mu-seed" min="1" step="1"></label>
      </div>
      <p id="mu-meta" class="vx-meta mu-meta"></p>
      <div class="mu-dl">
        <button type="button" id="mu-wav" class="btn primary" disabled>${ICON.dl}${esc(t.dlWav)}</button>
        <button type="button" id="mu-stems" class="btn" disabled>${ICON.dl}${esc(t.dlStems)}</button>
        <button type="button" id="mu-midi" class="btn" disabled>${ICON.dl}${esc(t.dlMidi)}</button>
      </div>
      <p class="ts-note">${esc(t.stemsNote)} <a href="https://github.com/2365836149-sketch/sfxbrew/tree/main/runtime">${esc(t.runtime)}</a></p>
    </div>
    <div class="vx-side">
      <label class="vx-chk"><input type="checkbox" id="mu-lite"> ${esc(t.lite)}</label>
      <h2>${esc(t.tracksH)}</h2>
      <div id="mu-tracks" class="mu-tracks"></div>
      <p class="ts-note">${esc(t.license)}</p>
      <p class="ts-note"><a href="${PREFIX[lang]}lab/">${esc(t.lab)}</a></p>
    </div>
  </div>
  <section class="vx-cmdbox">
    <h2>${esc(t.cmdH)}</h2>
    <div class="vx-cmdrow"><pre id="mu-cmd" class="cmd"></pre><button type="button" class="btn mu-copy" data-copy="mu-cmd">${esc(t.copy)}</button></div>
    <div class="vx-cmdrow"><pre id="mu-mcp" class="cmd"></pre><button type="button" class="btn mu-copy" data-copy="mu-mcp">${esc(t.copy)}</button></div>
    <p id="mu-lite-note" class="ts-note" hidden>${esc(t.liteNote)}</p>
    <p class="ts-note">${esc(t.cmdNote)} <a href="${introUrl(lang)}#agents">${esc(u.navAgents)}</a></p>
  </section>
  <section class="mu-gallery">
    <h2>${esc(t.galleryH)}</h2>
    <p class="ts-note">${esc(t.gallerySub)} ${esc(t.mobileNote)}</p>
    ${gallery}
  </section>
</main>
<footer class="site-foot"><div class="site-foot-in"><b>SFX Brew</b><span>${esc(u.footShort)}</span><span class="site-foot-links"><a href="${PREFIX[lang]}sounds/">${esc(u.navLibrary)}</a><a href="${privacyUrl(lang)}">${esc(PRIVACY[lang].h)}</a><a href="https://github.com/2365836149-sketch/sfxbrew">GitHub</a></span></div></footer>
<script type="application/json" id="mu-data">${jsonForHtml(data)}</script>
<script src="/shared.js"></script>
<script src="/musicpage.js"></script>
${analyticsTag()}
</body>
</html>
`;
  return { file: PREFIX[lang].slice(1) + 'music/index.html', html };
}

/* ---------------- 隐私政策 ---------------- */
const PRIVACY = {
  en: { h: 'Privacy', title: 'Privacy Policy | SFX Brew', desc: 'What SFX Brew stores and collects: no tracking cookies, and every sound, song and effect is made in your browser.', updated: 'Last updated',
    body: [
      ['Short version', 'SFX Brew sets no tracking cookies. Sounds, music and effects are generated in your own browser; nothing you make is uploaded to us. The Text to sound effect beta and the email sign-in for buying credits were paused on 2026-11-28. The sections marked paused describe what they collected while they ran; we keep that data only as described there.'],
      ['Text to sound effect (beta, paused)', 'When you use Lab → Text to sound effect, the description you type (and any change you ask for) is sent to our server, which runs on a machine we operate in Germany and is reached through Cloudflare. To interpret it, the text is passed to DeepSeek, an AI service operated in China; please do not type personal information. The server uses your IP address only in memory to enforce rate limits and forgets it within a day. To improve the tool and to train our own sound models, we keep, without your IP address and for up to 2 years: the text you typed, how the AI interpreted it, the settings of the sounds we generated for you (not the audio itself) and what you did with them on the page (playing, downloading, picking one to refine, thumbs up or down). These records are linked only by a random number created when you open the page and discarded when you close it, so separate visits cannot be connected. If you are signed in, we only note that the request was paid, not who made it. The generated audio files are deleted after 2 hours.'],
      ['Sign-in and credits (paused)', 'To buy credits you sign in with your email address: we email you a 6-digit code (sent through Resend, our email provider) and, once you enter it, keep a sign-in token in your browser\'s local storage until you sign out. On our server we store your email address, your credit balance, the Stripe order IDs of your purchases (to handle refunds) and a one-way hash of the sign-in token. Checkout and payment run on Stripe, which acts as the seller (merchant of record) through Stripe Managed Payments and processes your name, email, address and payment details under its own privacy policy; we never see your card details. We use your email address only for signing in and questions about your purchases, never for marketing. To delete your account, email contact@sfxbrew.com from that address.'],
      ['Bot protection (paused)', 'The Text to sound effect page uses Cloudflare Turnstile to block automated abuse. Turnstile checks your browser when you press Generate and does not set advertising or tracking cookies. See the Cloudflare Turnstile privacy addendum.'],
      ['Stored in your browser', 'A few preferences are saved in your browser\'s local storage so the site remembers them: your language, which sound categories you have open, and your Lab project. They never leave your device, and clearing your browser data removes them.'],
      ['Visitor statistics', 'We use Cloudflare Web Analytics to count page views. It does not use cookies or fingerprinting and does not track you across sites; we only see totals such as how many people visited a page and from which country.'],
      ['Hosting', 'The site is hosted on GitHub Pages. Like any web server, GitHub receives your IP address when you load a page and may keep it in its logs for security. See the GitHub Privacy Statement.'],
      ['Recordings and fonts', 'A few sounds play short CC0 recordings served from this site. No third-party fonts or embeds are loaded.'],
      ['Advertising', 'There are no ads on the site right now. If we add them, this page will be updated first and you will be asked for consent before any advertising cookies are used.'],
      ['Contact', 'Questions about this policy or your data: email contact@sfxbrew.com, or open an issue on GitHub (github.com/2365836149-sketch/sfxbrew).']
    ] },
  zh: { h: '隐私政策', title: '隐私政策 | SFX Brew', desc: 'SFX Brew 存什么、收集什么：没有追踪 cookie，音效、配乐和特效都在你的浏览器里生成。', updated: '最后更新',
    body: [
      ['简单说', 'SFX Brew 不设置任何追踪 cookie。音效、配乐和特效都在你自己的浏览器里生成，你做的东西不会上传给我们。「文字生成音效」测试版和购买点数用的邮箱登录已于 2026-11-28 暂停。标注「已暂停」的几节说明它们运行期间收集了什么，这些数据只按那里写的方式保存。'],
      ['文字生成音效（测试版，已暂停）', '使用「实验室 → 文字生成音效」时，你输入的描述（以及修改要求）会发送到我们的服务器。服务器是我们在德国自己运营的一台机器，经 Cloudflare 访问。为了理解描述，这段文字会转交给 DeepSeek（位于中国的 AI 服务），请不要输入个人信息。服务器只在内存里用你的 IP 地址做频率限制，一天之内就会忘掉。为了改进工具、训练我们自己的音效模型，我们会在不记录 IP 地址的情况下保存最多 2 年：你输入的文字、AI 的理解、为你生成的声音参数（不是音频本身），以及你在页面上对它们的操作（播放、下载、选中继续修改、点赞或点踩）。这些记录只用一个随机编号串起来，它在你打开页面时生成、关掉页面就作废，所以不同次的访问无法关联起来。如果你已登录，我们只记“这次是付费请求”，不记是谁。生成的音频文件 2 小时后删除。'],
      ['登录和点数（已暂停）', '购买点数需要用邮箱登录：我们通过邮件服务商 Resend 给你发一个 6 位验证码，输入后会在你浏览器的本地存储里保存一个登录令牌，直到你退出登录。我们的服务器保存你的邮箱、点数余额、购买对应的 Stripe 订单号（用于处理退款）以及登录令牌的单向哈希。结账和付款在 Stripe 上完成，Stripe 通过 Stripe Managed Payments 作为卖方（Merchant of Record），按它自己的隐私政策处理你的姓名、邮箱、地址和支付信息，我们看不到你的银行卡信息。你的邮箱只用于登录和处理购买相关的问题，不会用来发营销邮件。要删除账户，请用该邮箱发邮件到 contact@sfxbrew.com。'],
      ['防机器人（已暂停）', '「文字生成音效」页面使用 Cloudflare Turnstile 拦截自动化滥用。它在你点「生成」时检查浏览器环境，不设置广告或追踪 cookie，详见 Cloudflare Turnstile 隐私附录。'],
      ['存在你浏览器里的东西', '为了记住你的设置，网站会在浏览器本地存储里保存几项内容：界面语言、编辑器里展开了哪些分类、实验室的工程。这些不会离开你的设备，清除浏览器数据就会删掉。'],
      ['访问统计', '我们用 Cloudflare Web Analytics 统计页面访问量。它不用 cookie、不做指纹识别，也不跨网站追踪你；我们只能看到总数，比如某个页面有多少人访问、来自哪些国家。'],
      ['托管', '网站托管在 GitHub Pages。和所有网站服务器一样，你打开页面时 GitHub 会收到你的 IP 地址，并可能出于安全原因记录在日志里，详见 GitHub 隐私声明。'],
      ['录音和字体', '少数音效会播放本站提供的简短 CC0 录音。网站不加载任何第三方字体或嵌入内容。'],
      ['广告', '网站目前没有广告。如果以后加广告，会先更新本页，并在使用任何广告 cookie 之前征得你的同意。'],
      ['联系', '对本政策或你的数据有疑问，可以发邮件到 contact@sfxbrew.com，或者在 GitHub 上提 issue（github.com/2365836149-sketch/sfxbrew）。']
    ] }
};
function privacyPage(lang) {
  const P = PRIVACY[lang];
  const body = '<article class="prose"><h1>' + esc(P.h) + '</h1><p class="muted">' + esc(P.updated) + ': ' + TODAY + '</p>' +
    P.body.map(([h, t]) => '<h2>' + esc(h) + '</h2><p>' + esc(t) + '</p>').join('') + '</article>';
  return { file: PREFIX[lang].slice(1) + 'privacy/index.html', html: page(lang, { title: P.title, description: P.desc, urlPath: privacyUrl(lang), altPath: privacyUrl(other(lang)),
    body, side: 'index', noAds: true, scripts: ' ' }) };
}

/* 本站的 JS / CSS 链接加上按内容算的版本号（?v=前 8 位哈希）：文件改了链接就变，用户不会拿到缓存的旧文件 */
const assetHash = {};
function stampAssets(html) {
  return html.replace(/(src|href)="(\/[\w./-]+\.(?:js|css))(?:\?v=[0-9a-f]+)?"/g, (m, attr, p) => {
    const fp = path.join(ROOT, p);
    if (!(p in assetHash)) assetHash[p] = fs.existsSync(fp) ? crypto.createHash('md5').update(fs.readFileSync(fp)).digest('hex').slice(0, 8) : '';
    return assetHash[p] ? `${attr}="${p}?v=${assetHash[p]}"` : m;
  });
}

/* 首页和编辑器是手写的：把统计代码写进 <!--analytics--> 标记之间，并给 JS / CSS 加版本号 */
for (const f of ['index.html', 'editor/index.html']) {
  const fp = path.join(ROOT, f), h = fs.readFileSync(fp, 'utf8');
  if (!h.includes('<!--analytics-->')) throw new Error(f + ' 缺少 <!--analytics--><!--/analytics--> 标记');
  fs.writeFileSync(fp, stampAssets(h.replace(/<!--analytics-->[\s\S]*?<!--\/analytics-->/, '<!--analytics-->' + analyticsTag() + '<!--/analytics-->')));
}

/* ---------------- 写文件 ---------------- */
const missing = lib.PRESETS.filter(p => !SOUNDS[p.id]).map(p => p.id);
if (missing.length) throw new Error('data.js 缺少这些预设的文案: ' + missing.join(', '));
const out = [];
LANGS.forEach(lang => {
  out.push(searchPage(lang, null), ...usedCats().map(c => searchPage(lang, c)), labPage(lang), textSfxPage(lang), vfxPage(lang), musicPage(lang), privacyPage(lang), ...Object.keys(SOUNDS).map(id => soundPage(lang, id)), ...Object.keys(PACKS).map(slug => packPage(lang, slug)));
});
for (const dir of ['sounds', 'packs', 'zh', 'music', 'lab', 'privacy', 'vfx']) fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
out.forEach(o => { lib.writeFile(path.join(ROOT, o.file), stampAssets(o.html)); });

const urls = ['/', '/editor/', ...LANGS.flatMap(l => [PREFIX[l] + 'sounds/', ...usedCats().map(c => catUrl(l, c)), PREFIX[l] + 'lab/', musicUrl(l), vfxUrl(l), privacyUrl(l), ...Object.keys(SOUNDS).map(id => soundUrl(l, id)), ...Object.keys(PACKS).map(k => packUrl(l, k))]), '/llms.txt'];
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(u => '  <url><loc>' + SITE + u + '</loc><lastmod>' + TODAY + '</lastmod></url>').join('\n') + '\n</urlset>\n');

fs.writeFileSync(path.join(ROOT, 'llms.txt'), llmsTxt());
console.log('wrote ' + out.length + ' pages + sitemap.xml (' + urls.length + ' urls)');
