#!/usr/bin/env node
/* ============================================================================
   SFX Brew · 打包官网 /music/ 的渲染 Worker：node scripts/build-music-web.mjs
   ----------------------------------------------------------------------------
   node/music-web.js（+ prompt.js、band.js、drums.js、neural.js、sf2-core.js、tonal、spessasynth_core）
   → /musicworker.js（单文件，压缩）。改了这些文件之后重跑一次，再跑 node site/build.js 更新 ?v= 版本号，然后提交。
   band.js 里渲染用的 ./sf2.js（读本机文件）和 MusicVAE 实时模式在网页上用不到，换成空模块。
   ==========================================================================*/
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const stub = {
  name: 'node-only-stubs',
  setup(b) {
    b.onResolve({ filter: /^\.\/sf2\.js$|^@magenta\/music/ }, a => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
  }
};
const r = await build({
  entryPoints: [path.join(ROOT, 'node/music-web.js')],
  outfile: path.join(ROOT, 'musicworker.js'),
  bundle: true, minify: true, format: 'iife', platform: 'browser', target: ['es2020'],
  legalComments: 'eof', plugins: [stub], metafile: true, logLevel: 'warning',
  banner: { js: '/* SFX Brew music worker, built from node/music-web.js by scripts/build-music-web.mjs. MIT. Bundles spessasynth_core and stb-vorbis (Apache-2.0) and tonal (MIT). */' }
});
const out = Object.entries(r.metafile.outputs)[0];
console.log('musicworker.js ' + (out[1].bytes / 1024).toFixed(0) + ' KB');
