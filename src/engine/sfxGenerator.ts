import type { SfxPresetId } from '../types/project';

export interface GostinSfxItem {
  id: string;
  name: string;
  category: string;
  url: string;
  duration: number;
}

export interface GostinManifest {
  packName: string;
  totalCount: number;
  totalSizeMb: number;
  categories: Array<{ name: string; count: number }>;
  items: GostinSfxItem[];
}

export const CATEGORY_COLORS: Record<string, string> = {
  Whooshes: '#38bdf8',
  Camera: '#facc15',
  Click: '#a78bfa',
  Impacts: '#ef4444',
  Risers: '#ec4899',
  Fire: '#f97316',
  Paper: '#d6d3d1',
  Electro: '#22d3ee',
  Techno: '#10b981',
  'Sauce+': '#f43f5e',
  'Music Transitions': '#8b5cf6',
  Granular: '#06b6d4',
  Goops: '#84cc16',
  Noise: '#94a3b8',
  'Misc / FX': '#fb923c'
};

let cachedManifest: GostinManifest | null = null;
let loadingPromise: Promise<GostinManifest | null> | null = null;

export async function loadGostinSoundPack(): Promise<GostinManifest | null> {
  if (cachedManifest) return cachedManifest;
  if (loadingPromise) return loadingPromise;
  loadingPromise = fetch('./sfx/gostin/manifest.json')
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as GostinManifest;
      data.items = (data.items || []).map((it) => ({
        ...it,
        url: it.url.startsWith('/') ? `.${it.url}` : it.url
      }));
      cachedManifest = data;
      return data;
    })
    .catch(() => null);
  return loadingPromise;
}

let activeAudio: HTMLAudioElement | null = null;
let activeUrl: string | null = null;

export function stopSoundPreview(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  activeUrl = null;
}

export function playSoundUrl(url: string, onEnd?: () => void): boolean {
  if (activeUrl === url && activeAudio) {
    stopSoundPreview();
    return false;
  }
  stopSoundPreview();
  const audio = new Audio(url);
  audio.volume = 0.85;
  activeAudio = audio;
  activeUrl = url;
  audio.onended = () => {
    if (activeAudio === audio) {
      activeAudio = null;
      activeUrl = null;
    }
    onEnd?.();
  };
  audio.play().catch(() => {
    stopSoundPreview();
    onEnd?.();
  });
  return true;
}

export function pickGostinSfxForType(
  sfxId: SfxPresetId,
  items: GostinSfxItem[]
): GostinSfxItem | null {
  if (!items || items.length === 0) return null;
  const preferredCats: Record<SfxPresetId, string[]> = {
    whoosh: ['Whooshes', 'Fire', 'Music Transitions'],
    pop: ['Goops', 'Click', 'Camera'],
    click: ['Click', 'Camera'],
    bassDrop: ['Impacts', 'Sauce+'],
    riser: ['Risers', 'Music Transitions'],
    subHit: ['Impacts', 'Fire', 'Sauce+'],
    glitch: ['Techno', 'Electro', 'Granular'],
    ding: ['Click', 'Electro', 'Camera']
  };
  const cats = preferredCats[sfxId] || ['Whooshes'];
  for (const cat of cats) {
    const pool = items.filter((it) => it.category === cat);
    if (pool.length > 0) {
      // Pick deterministically-varied short punchy SFX
      const short = pool.filter((x) => x.duration <= 3.5);
      const list = short.length > 0 ? short : pool;
      return list[Math.floor(Math.random() * list.length)];
    }
  }
  return items[0];
}

export function buildDecorWaveform(seed: number, buckets = 48): number[] {
  const arr: number[] = [];
  for (let i = 0; i < buckets; i++) {
    const p = i / Math.max(1, buckets - 1);
    const env = Math.sin(Math.PI * Math.pow(p, 0.72));
    const n = Math.abs(Math.sin(seed * 13.7 + i * 2.13) * Math.cos(i * 0.71 + seed));
    arr.push(Math.max(0.14, Math.min(1, env * (0.45 + n * 0.75))));
  }
  return arr;
}

// Lightweight fallback if manifest fails
export interface SfxMeta {
  id: SfxPresetId;
  name: string;
  desc: string;
  duration: number;
  category: string;
  color: string;
}

export const SFX_CATALOG: SfxMeta[] = [
  { id: 'whoosh', name: 'Whoosh', desc: 'Быстрый свист для переходов', duration: 0.55, category: 'Переход', color: '#38bdf8' },
  { id: 'pop', name: 'Pop', desc: 'Хлопок для титров', duration: 0.22, category: 'UI', color: '#facc15' },
  { id: 'click', name: 'Click', desc: 'Клик', duration: 0.12, category: 'UI', color: '#a78bfa' },
  { id: 'bassDrop', name: 'Bass Drop', desc: 'Глубокий бас', duration: 1.15, category: 'Акцент', color: '#f97316' },
  { id: 'riser', name: 'Riser', desc: 'Нарастание', duration: 1.5, category: 'Переход', color: '#ec4899' },
  { id: 'subHit', name: 'Sub Hit', desc: 'Киношный удар', duration: 0.9, category: 'Акцент', color: '#ef4444' },
  { id: 'glitch', name: 'Glitch', desc: 'Цифровой сбой', duration: 0.34, category: 'Переход', color: '#10b981' },
  { id: 'ding', name: 'Ding', desc: 'Акцент / финал', duration: 0.75, category: 'UI', color: '#eab308' }
];

const sfxCache = new Map<SfxPresetId, { url: string; duration: number; waveform: number[] }>();

function encodeWav(samples: Float32Array, sampleRate: number): { url: string; waveform: number[] } {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  const waveform: number[] = [];
  const step = Math.max(1, Math.floor(numSamples / 36));
  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-0.98, Math.min(0.98, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
    peak = Math.max(peak, Math.abs(s));
    if ((i + 1) % step === 0) { waveform.push(Math.min(1, peak * 1.15)); peak = 0; }
  }
  return { url: URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' })), waveform };
}

export function getOrGenerateSfx(id: SfxPresetId): { url: string; duration: number; waveform: number[] } {
  const existing = sfxCache.get(id);
  if (existing) return existing;
  const sr = 22050;
  const meta = SFX_CATALOG.find((m) => m.id === id) || SFX_CATALOG[0];
  const n = Math.floor(sr * meta.duration);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const p = i / Math.max(1, n - 1);
    out[i] = Math.sin(2 * Math.PI * (120 + 280 * p) * t) * Math.sin(Math.PI * p) * 0.5;
  }
  const res = { ...encodeWav(out, sr), duration: meta.duration };
  sfxCache.set(id, res);
  return res;
}

export interface FreeSoundLink {
  name: string;
  desc: string;
  url: string;
  license: string;
}

export const FREE_SOUND_SITES: FreeSoundLink[] = [
  { name: 'Pixabay Audio', desc: 'Музыка и SFX без авторских прав', url: 'https://pixabay.com/sound-effects/', license: 'Free' },
  { name: 'Mixkit SFX', desc: 'Прямые MP3 для переходов и Reels', url: 'https://mixkit.co/free-sound-effects/', license: 'Free' },
  { name: 'Freesound CC0', desc: 'База звуков Creative Commons 0', url: 'https://freesound.org/search/?f=license%3A%22Creative+Commons+0%22', license: 'CC0' },
  { name: 'YouTube Audio', desc: 'Официальная фонотека без страйков', url: 'https://studio.youtube.com/', license: 'Free' }
];
