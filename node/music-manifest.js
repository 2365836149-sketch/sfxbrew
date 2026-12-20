/* ============================================================================
   SFX Brew · sfxbrew-music.json：分轨配乐的清单，给运行时 runtime/sfxbrew-music.js 读
   ----------------------------------------------------------------------------
   CLI（sfxbrew music … --stems dir）和官网 /music/ 的分轨 ZIP 都写这一份，格式见 runtime/README.md。
   intensity：强度到这个值以上这一层才淡入（0 = 一直在）。默认先铺底和贝斯，再伴奏、旋律、鼓，副旋律最后。
   ==========================================================================*/
'use strict';

const ROLE_INTENSITY = { pad: 0, bass: 0, accomp: 0.2, melody: 0.3, drums: 0.45, counter: 0.7 };

/** piece: { style, seed, beat, meter, bars, seconds, prompt? }, stems: [{ name, instrument, file }], mix?: file name */
function musicManifest(piece, stems, mix) {
  const r3 = x => Math.round(x * 1000) / 1000;
  return {
    format: 'sfxbrew-music', version: 1,
    style: piece.style, seed: piece.seed, prompt: piece.prompt || undefined,
    tempo: r3(60 / piece.beat), meter: piece.meter, bars: piece.bars, seconds: r3(piece.seconds),
    loop: { start: 0, end: r3(piece.seconds) },
    mix: mix || undefined,
    layers: stems.map(s => ({ name: s.name, role: s.name, instrument: s.instrument, file: s.file, intensity: ROLE_INTENSITY[s.name] != null ? ROLE_INTENSITY[s.name] : 0 }))
  };
}

module.exports = { musicManifest, ROLE_INTENSITY };
