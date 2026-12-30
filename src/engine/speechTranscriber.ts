export type SpeechLang = 'kk' | 'uz' | 'uz_cyrl' | 'auto' | 'ru' | 'en';
export type SpeechEngineId = 'groqWhisper' | 'geminiAudio' | 'microphone';

export const GEMINI_FLASH_CANDIDATES = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite'
];

const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-exp',
  'gemini-1.5-flash',
  'gemini-1.5-pro'
]);

/**
 * Calls Gemini generateContent with automatic fallback across active Flash models.
 * If all static candidates return 404 (deprecated/unavailable for this key),
 * queries ListModels to pick the newest generateContent-capable Flash model.
 */
export async function callGeminiGenerateContent(
  apiKey: string,
  body: Record<string, unknown>,
  preferredModel?: string
): Promise<Record<string, unknown>> {
  const key = apiKey.trim();
  const candidates: string[] = [];
  if (preferredModel && !RETIRED_GEMINI_MODELS.has(preferredModel)) {
    candidates.push(preferredModel);
  }
  for (const m of GEMINI_FLASH_CANDIDATES) {
    if (!candidates.includes(m)) candidates.push(m);
  }

  let lastStatus = 0;
  let lastErr = '';

  const tryModel = async (modelId: string): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; retryNext: boolean }> => {
    const cleanId = modelId.replace(/^models\//, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.ok) {
      return { ok: true, data: (await res.json()) as Record<string, unknown> };
    }
    const txt = await res.text().catch(() => '');
    lastStatus = res.status;
    lastErr = txt;
    const isModelGone =
      res.status === 404 ||
      /no longer available|not found|deprecated|is not supported/i.test(txt);
    return { ok: false, retryNext: isModelGone };
  };

  for (const modelId of candidates) {
    const attempt = await tryModel(modelId);
    if (attempt.ok) return attempt.data;
    if (!attempt.retryNext) {
      throw new Error(`Gemini (${lastStatus}): ${lastErr.slice(0, 180) || 'проверьте бесплатный ключ'}`);
    }
  }

  // Dynamic ListModels fallback so retired model names can never brick the user
  try {
    const listRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
    );
    if (listRes.ok) {
      const listJson = (await listRes.json()) as {
        models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
      };
      const dynamicModels = (listJson.models || [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, ''))
        .filter((name) => /gemini/i.test(name) && /flash/i.test(name) && !candidates.includes(name) && !RETIRED_GEMINI_MODELS.has(name))
        .filter((name) => !/tts|image|live|audio-preview|embedding/i.test(name))
        .sort()
        .reverse();

      for (const dyn of dynamicModels.slice(0, 4)) {
        const attempt = await tryModel(dyn);
        if (attempt.ok) return attempt.data;
        if (!attempt.retryNext) break;
      }
    }
  } catch {
    // ignore ListModels failure and report lastError below
  }

  throw new Error(`Gemini (${lastStatus || 404}): ${lastErr.slice(0, 180) || 'нет доступной Flash-модели для этого ключа'}`);
}

export interface TranscribedCue {
  start: number;
  end: number;
  text: string;
}

const SPEECH_KEYS_STORAGE = 'resolvelite_speech_keys_v1';
const AI_CFG_KEY = 'resolvelite_ai_cfg_v2';

export function loadSavedSpeechKeys(): { groq: string; gemini: string } {
  let groq = '';
  let gemini = '';
  try {
    const raw = localStorage.getItem(SPEECH_KEYS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as { groq?: string; gemini?: string };
      groq = parsed.groq || '';
      gemini = parsed.gemini || '';
    }
    // Share keys seamlessly with AI tab
    const aiRaw = localStorage.getItem(AI_CFG_KEY);
    if (aiRaw) {
      const ai = JSON.parse(aiRaw) as { provider?: string; apiKey?: string };
      if (ai.provider === 'groq' && ai.apiKey && !groq) groq = ai.apiKey;
      if (ai.provider === 'gemini' && ai.apiKey && !gemini) gemini = ai.apiKey;
    }
  } catch {
    // ignore
  }
  return { groq, gemini };
}

export function saveSpeechKey(provider: 'groq' | 'gemini', key: string): void {
  try {
    const current = loadSavedSpeechKeys();
    const next = { ...current, [provider]: key.trim() };
    localStorage.setItem(SPEECH_KEYS_STORAGE, JSON.stringify(next));
    // Also sync to AI tab config if provider matches
    const aiRaw = localStorage.getItem(AI_CFG_KEY);
    const ai = aiRaw ? (JSON.parse(aiRaw) as { provider?: string; apiKey?: string; model?: string }) : {};
    if (ai.provider === provider) {
      localStorage.setItem(AI_CFG_KEY, JSON.stringify({ ...ai, apiKey: key.trim() }));
    }
  } catch {
    // ignore
  }
}

function encodeMonoWav16(samples: Float32Array, sampleRate: number): Blob {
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

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Extracts audio from a video or audio URL/File, trims to clip range,
 * and resamples to lightweight 16 kHz Mono PCM WAV (~1.9 MB/min).
 */
export async function extractAudioWav16k(
  source: string | File,
  inPointSec = 0,
  durationSec?: number
): Promise<Blob> {
  if (typeof source === 'string' && source.startsWith('procedural://')) {
    throw new Error('В демо-видео без звука нет речи. Загрузите своё видео/аудио или выберите дорожку с музыкой/голосом.');
  }

  let arrayBuf: ArrayBuffer;
  if (source instanceof File) {
    arrayBuf = await source.arrayBuffer();
  } else {
    const res = await fetch(source);
    if (!res.ok) throw new Error('Не удалось прочитать аудиодорожку клипа.');
    arrayBuf = await res.arrayBuffer();
  }

  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
  } catch {
    ctx.close().catch(() => {});
    throw new Error('Не найдена звуковая дорожка в этом файле. Выберите видео со звуком или MP3/WAV.');
  }
  ctx.close().catch(() => {});

  const start = Math.max(0, Math.min(decoded.duration - 0.1, inPointSec));
  const end = durationSec ? Math.min(decoded.duration, start + durationSec) : decoded.duration;
  const clipDur = Math.max(0.25, Math.min(600, end - start)); // cap 10 min for browser safety

  const targetRate = 16000;
  const outLength = Math.max(1, Math.ceil(clipDur * targetRate));
  const offline = new OfflineAudioContext(1, outLength, targetRate);
  const bufSrc = offline.createBufferSource();
  bufSrc.buffer = decoded;
  bufSrc.connect(offline.destination);
  bufSrc.start(0, start, clipDur);

  const rendered = await offline.startRendering();
  return encodeMonoWav16(rendered.getChannelData(0), targetRate);
}

function groupWordsIntoCues(
  words: Array<{ word: string; start: number; end: number }>,
  wordsPerClip: number
): TranscribedCue[] {
  const cleaned = words
    .map((w) => ({ word: (w.word || '').trim(), start: Number(w.start) || 0, end: Number(w.end) || 0 }))
    .filter((w) => w.word.length > 0);
  if (cleaned.length === 0) return [];

  const size = wordsPerClip <= 0 ? 6 : wordsPerClip;
  const cues: TranscribedCue[] = [];
  for (let i = 0; i < cleaned.length; i += size) {
    const slice = cleaned.slice(i, i + size);
    const start = slice[0].start;
    const end = Math.max(start + 0.35, slice[slice.length - 1].end);
    cues.push({ start, end, text: slice.map((x) => x.word).join(' ') });
  }
  return cues;
}

function splitSegmentByWords(seg: TranscribedCue, wordsPerClip: number): TranscribedCue[] {
  if (wordsPerClip <= 0) return [seg];
  const words = seg.text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= wordsPerClip) return [seg];
  const totalDur = Math.max(0.4, seg.end - seg.start);
  const perWord = totalDur / words.length;
  const out: TranscribedCue[] = [];
  for (let i = 0; i < words.length; i += wordsPerClip) {
    const slice = words.slice(i, i + wordsPerClip);
    const s = seg.start + i * perWord;
    const e = Math.min(seg.end, s + slice.length * perWord);
    out.push({ start: s, end: Math.max(s + 0.3, e), text: slice.join(' ') });
  }
  return out;
}

/**
 * Groq Whisper Large v3 (full 32-layer model) — dramatically higher accuracy
 * for Kazakh (kk), Uzbek (uz), Russian (ru), and English (en) than pruned turbo.
 */
export async function transcribeWithGroqWhisper(
  wavBlob: Blob,
  apiKey: string,
  speechLang: SpeechLang,
  wordsPerClip: number
): Promise<TranscribedCue[]> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('Введите бесплатный ключ Groq (кнопка «Взять бесплатно ↗» выше).');
  }

  const form = new FormData();
  form.append('file', wavBlob, 'audio.wav');
  form.append('model', 'whisper-large-v3');
  form.append('temperature', '0');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (speechLang !== 'auto') {
    const iso = speechLang === 'uz_cyrl' ? 'uz' : speechLang;
    form.append('language', iso);
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Groq Whisper (${res.status}): ${txt.slice(0, 140) || 'проверьте бесплатный ключ'}`);
  }

  const data = (await res.json()) as {
    text?: string;
    words?: Array<{ word: string; start: number; end: number }>;
    segments?: Array<{ text: string; start: number; end: number }>;
  };

  if (Array.isArray(data.words) && data.words.length > 0 && wordsPerClip > 0) {
    return groupWordsIntoCues(data.words, wordsPerClip);
  }
  if (Array.isArray(data.segments) && data.segments.length > 0) {
    return data.segments.flatMap((seg) =>
      splitSegmentByWords({ start: seg.start, end: seg.end, text: seg.text.trim() }, wordsPerClip)
    );
  }
  if (data.text?.trim()) {
    return splitSegmentByWords({ start: 0, end: 5, text: data.text.trim() }, wordsPerClip);
  }
  throw new Error('Речь не обнаружена в этом аудио.');
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Google Gemini Flash Audio — accurate Kazakh (ә, ғ, қ, ң, ө, ұ, ү),
 * Uzbek (Latin oʻ/gʻ and Cyrillic ў/қ/ғ/ҳ), Russian, English & mixed speech recognition.
 */
export async function transcribeWithGeminiAudio(
  wavBlob: Blob,
  apiKey: string,
  speechLang: SpeechLang,
  wordsPerClip: number
): Promise<TranscribedCue[]> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('Введите бесплатный ключ Google AI Studio (кнопка ниже).');
  }

  const b64 = await blobToBase64(wavBlob);
  const langPrompt =
    speechLang === 'kk'
      ? 'Kazakh Cyrillic (Қазақша, accurately using ә, ғ, қ, ң, ө, ұ, ү, һ, і). Do NOT confuse with Mongolian or other languages.'
      : speechLang === 'uz'
      ? 'Uzbek Latin script (Oʻzbekcha, accurately using oʻ, gʻ, sh, ch, ng)'
      : speechLang === 'uz_cyrl'
      ? 'Uzbek Cyrillic script (Ўзбекча, accurately using ў, қ, ғ, ҳ)'
      : speechLang === 'auto'
      ? 'the exact language(s) spoken (Kazakh, Uzbek, Russian, or English). Keep mixed-language words verbatim in their natural script.'
      : speechLang === 'en'
      ? 'English'
      : 'Russian (Cyrillic)';

  const prompt = `Transcribe this audio VERBATIM in ${langPrompt} with accurate start and end timestamps in seconds.
Do NOT translate, do NOT invent or hallucinate words, and keep exact spoken phrasing.
Return ONLY a JSON array (no markdown):
[{"start": 0.0, "end": 2.4, "text": "..."}]`;

  const data = (await callGeminiGenerateContent(key, {
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType: 'audio/wav', data: b64 } }
        ]
      }
    ],
    generationConfig: { temperature: 0.05, responseMimeType: 'application/json' }
  })) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const startIdx = raw.indexOf('[');
  const endIdx = raw.lastIndexOf(']');
  if (startIdx < 0 || endIdx <= startIdx) {
    throw new Error('Gemini не вернул массив субтитров.');
  }
  const arr = JSON.parse(raw.slice(startIdx, endIdx + 1)) as Array<{ start: number; end: number; text: string }>;
  const valid = arr
    .filter((x) => x && typeof x.text === 'string' && x.text.trim().length > 0)
    .map((x) => ({
      start: Math.max(0, Number(x.start) || 0),
      end: Math.max((Number(x.start) || 0) + 0.35, Number(x.end) || 0),
      text: x.text.trim()
    }));

  if (valid.length === 0) throw new Error('Речь не обнаружена в этом аудио.');
  return valid.flatMap((seg) => splitSegmentByWords(seg, wordsPerClip));
}
