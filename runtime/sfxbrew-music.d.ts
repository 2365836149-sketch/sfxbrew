export type At = 'now' | 'beat' | 'bar' | 'loop';
export interface Layer { name: string; role?: string; instrument?: string; file: string; intensity?: number; volume?: number }
export interface Manifest { format?: 'sfxbrew-music'; version?: number; tempo: number; meter: number; bars?: number; seconds: number; loop?: { start: number; end: number }; layers: Layer[]; mix?: string; style?: string; seed?: number; prompt?: string }
export interface CreateOptions { context?: AudioContext; destination?: AudioNode; volume?: number; intensity?: number; autoUnlock?: boolean }
export interface Music {
  readonly context: AudioContext;
  readonly intensity: number;
  readonly playing: string | null;
  readonly cues: string[];
  volume: number;
  load(name: string, src: string | Manifest, opt?: { base?: string; only?: string[] }): Promise<unknown>;
  play(name: string, opt?: { at?: At; fade?: number; intensity?: number; offset?: number; restart?: boolean }): void;
  stop(opt?: { fade?: number }): void;
  setIntensity(value: number, opt?: { at?: At; fade?: number }): void;
  setLayer(name: string, gain: number | null, opt?: { fade?: number }): void;
  duck(db?: number, seconds?: number, opt?: { attack?: number; release?: number }): void;
  stinger(src: string | AudioBuffer, opt?: { at?: At; volume?: number; duck?: number | false }): Promise<{ at: number; duration: number } | null>;
  on(event: 'bar', fn: (e: { name: string; bar: number; time: number }) => void): () => void;
  on(event: 'play' | 'stop', fn: (e: { name: string; at?: number }) => void): () => void;
  off(event: string, fn: (...a: any[]) => void): void;
  unlock(): void;
  position(): number | null;
}
export function create(options?: CreateOptions): Music;
export function nextGrid(now: number, start: number, step: number, eps?: number): number;
export function quantize(now: number, cue: { tempo: number; meter: number; startedAt: number; loopStart: number; loopEnd: number } | null, at?: At, lookahead?: number): number;
export function layerGain(layer: { intensity?: number; volume?: number }, intensity: number, width?: number): number;
export const ROLE_INTENSITY: Record<string, number>;
export const version: string;
