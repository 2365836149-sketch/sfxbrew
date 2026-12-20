# sfxbrew-music

Adaptive game music for the web, zero dependencies (one 14 KB file, about 5 KB gzipped). It plays the stems that
[SFX Brew](https://sfxbrew.com/music/) exports as one sample-locked loop and lets your game steer it:

- **Intensity layers**: `setIntensity(0..1)` fades layers in and out (pad and bass first, then accompaniment, melody, drums, counter-melody).
- **Musical transitions**: switch pieces on the next beat, bar or loop end with a crossfade.
- **Stingers** on the beat, with the loop ducked under them; `duck()` for dialogue.
- **Audio unlock**: browsers keep audio locked until the first click or key; `play()` before that is remembered and starts on the first gesture.
- `bar` events to sync gameplay to the music.

Pre-rendered stems cost almost no CPU, so this runs on phones and in WebViews.

## 1. Make the music

On [sfxbrew.com/music](https://sfxbrew.com/music/) press **Stems (.zip)**, or from the command line:

```sh
npx sfxbrew music tavern --seed 2 --stems public/music/town
npx sfxbrew music --prompt "cyberpunk combat" --seed 4 --stems public/music/battle
```

Each folder gets one WAV per instrument plus `sfxbrew-music.json`. You can convert the WAVs to OGG or MP3
to save space; change the `file` names in the JSON to match. Edit `intensity` (0 to 1) per layer to taste.

## 2. Play it

```js
import SfxbrewMusic from 'sfxbrew-music';          // or <script src="sfxbrew-music.js"> → window.SfxbrewMusic

const music = SfxbrewMusic.create();                // Phaser: create({ context: game.sound.context })
await music.load('town', '/music/town/sfxbrew-music.json');
await music.load('battle', '/music/battle/sfxbrew-music.json');

music.play('town', { intensity: 0.3 });
// enemies close in
music.setIntensity(0.7);
// fight starts: crossfade on the next bar line
music.play('battle', { at: 'bar', fade: 1.5, intensity: 1 });
// won
music.stinger('/sfx/victory.wav', { at: 'beat' });
music.play('town', { at: 'bar', fade: 3, intensity: 0.3 });
// someone talks
music.duck(-10, 4);
// lights pulse on every bar
music.on('bar', e => flash());
```

| Call | What it does |
| --- | --- |
| `create({ context?, destination?, volume?, intensity?, autoUnlock? })` | One player per game. Share your engine's `AudioContext` with `context`. |
| `load(name, url \| manifest, { base?, only? })` | Fetch and decode a piece. `only: ['pad', 'bass']` loads a subset. |
| `play(name, { at, fade, intensity, offset, restart })` | `at`: `'now'`, `'beat'`, `'bar'` (default when switching) or `'loop'`. |
| `setIntensity(v, { at, fade })` | 0 to 1. |
| `setLayer(name, gain \| null, { fade })` | Force one layer (mute drums in a cutscene); `null` gives it back to intensity. |
| `stinger(url \| AudioBuffer, { at, volume, duck })` | One-shot on the grid; `duck` in dB (default -8), `false` to keep the loop level. |
| `duck(db, seconds, { attack, release })` | Lower the music for a while. |
| `stop({ fade })`, `volume`, `playing`, `intensity`, `position()`, `on('bar' \| 'play' \| 'stop', fn)` | |

## sfxbrew-music.json

```json
{ "format": "sfxbrew-music", "version": 1, "tempo": 120, "meter": 3, "bars": 16, "seconds": 24,
  "loop": { "start": 0, "end": 24 },
  "layers": [ { "name": "pad", "file": "pad.wav", "intensity": 0 }, { "name": "drums", "file": "drums.wav", "intensity": 0.45 } ] }
```

Any stems work, not only SFX Brew's: write this file for your own loops (same length, same tempo).

MIT. The instruments in SFX Brew's SoundFont music come from MuseScore's MS Basic (MIT); music you render is yours.
