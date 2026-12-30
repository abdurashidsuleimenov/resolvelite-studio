import type { AppLang } from '../i18n/translations';
import { callGeminiGenerateContent } from './speechTranscriber';
import type {
  AiProviderConfig,
  AspectPreset,
  ColorPresetId,
  SfxPresetId,
  TimelineClip,
  TransitionType
} from '../types/project';

export interface AiAction {
  type:
    | 'set_aspect'
    | 'set_color_preset'
    | 'set_transitions'
    | 'add_sfx_on_cuts'
    | 'add_subtitles'
    | 'set_voice_cleanup'
    | 'auto_pace_cuts'
    | 'remove_silence'
    | 'set_speed';
  aspect?: AspectPreset;
  preset?: ColorPresetId;
  transitionType?: TransitionType;
  transitionDuration?: number;
  sfxId?: SfxPresetId;
  subtitles?: Array<{ text: string; startTime: number; duration: number; highlight?: boolean }>;
  cleanupLevel?: number; // 0..1
  autoDucking?: boolean;
  beatSec?: number;
  speed?: number;
}

export interface AiEditPlan {
  summary: string;
  actions: AiAction[];
}

export const AI_RECIPES: Array<{
  id: string;
  title: string;
  desc: string;
  badge: string;
  gradient: string;
  plan: AiEditPlan;
}> = [
  {
    id: 'reels_dynamic',
    title: 'Динамичный Reels / Shorts',
    desc: 'Формат 9:16, сочный цвет, переходы Zoom, Whoosh SFX на склейках и чистый голос.',
    badge: 'Популярный',
    gradient: 'linear-gradient(135deg, rgba(249,115,22,0.28), rgba(236,72,153,0.22))',
    plan: {
      summary: 'Применён рецепт «Динамичный Reels»: 9:16, цвет «Сочный Reels», переходы Zoom In, Whoosh SFX на стыках, очистка голоса + Auto-Ducking.',
      actions: [
        { type: 'set_aspect', aspect: '9:16' },
        { type: 'set_color_preset', preset: 'cleanReels' },
        { type: 'set_transitions', transitionType: 'zoomIn', transitionDuration: 0.42 },
        { type: 'add_sfx_on_cuts', sfxId: 'whoosh' },
        { type: 'set_voice_cleanup', cleanupLevel: 0.72, autoDucking: true }
      ]
    }
  },
  {
    id: 'youtube_cinema',
    title: 'Киношный YouTube',
    desc: '16:9, плёночный грейд Kodak 2383, мягкий Dissolve, Sub Hit в начале и мягкий баланс.',
    badge: 'Кино',
    gradient: 'linear-gradient(135deg, rgba(14,165,233,0.25), rgba(245,158,11,0.2))',
    plan: {
      summary: 'Применён рецепт «Киношный YouTube»: 16:9, грейд Kodak 2383, мягкий Dissolve, Auto-Ducking музыки.',
      actions: [
        { type: 'set_aspect', aspect: '16:9' },
        { type: 'set_color_preset', preset: 'kodak' },
        { type: 'set_transitions', transitionType: 'dissolve', transitionDuration: 0.65 },
        { type: 'add_sfx_on_cuts', sfxId: 'subHit' },
        { type: 'set_voice_cleanup', cleanupLevel: 0.45, autoDucking: true }
      ]
    }
  },
  {
    id: 'podcast_clean',
    title: 'Чистый подкаст / Эксперт',
    desc: 'Авто-удаление пауз тишины, фильтр гула, компрессор голоса, -14 LUFS и мягкий Fade.',
    badge: 'Голос',
    gradient: 'linear-gradient(135deg, rgba(16,185,129,0.24), rgba(56,189,248,0.2))',
    plan: {
      summary: 'Применён рецепт «Чистый подкаст»: удаление пауз тишины, Voice Clarity + -14 LUFS, мягкий цвет Fuji, Auto-Ducking.',
      actions: [
        { type: 'remove_silence' },
        { type: 'set_color_preset', preset: 'fuji' },
        { type: 'set_transitions', transitionType: 'fade', transitionDuration: 0.35 },
        { type: 'set_voice_cleanup', cleanupLevel: 0.9, autoDucking: true }
      ]
    }
  }
];

export const DEFAULT_FREE_MODELS: Record<Exclude<AiProviderConfig['provider'], 'copyPaste'>, string> = {
  gemini: 'gemini-3.8-flash',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'google/gemini-2.0-flash-exp:free'
};

export function buildCopyPastePrompt(
  clips: TimelineClip[],
  aspect: AspectPreset,
  totalDuration: number,
  userRequest: string,
  lang: AppLang = 'ru'
): string {
  const timelineSummary = clips.map((c) => ({
    track: c.trackId,
    name: c.name,
    start: Number(c.startTime.toFixed(2)),
    duration: Number(c.duration.toFixed(2)),
    speed: c.speed
  }));

  const langHint =
    lang === 'kk'
      ? 'Қазақ тілінде (Kazakh)'
      : lang === 'en'
      ? 'English'
      : 'Русском языке (Russian)';

  return `You are a professional video editor inside ResolveLite Studio.
Project:
- Aspect: ${aspect}
- Duration: ${totalDuration.toFixed(1)} sec
- Clips on timeline: ${JSON.stringify(timelineSummary)}

User request: "${userRequest}"
Write "summary" and any generated "subtitles" text in: ${langHint}.

Return ONLY valid JSON (no markdown fences, no extra text):
{
  "summary": "Short description of edits",
  "actions": [
    { "type": "set_aspect", "aspect": "9:16" | "16:9" | "1:1" },
    { "type": "set_color_preset", "preset": "original" | "tealOrange" | "kodak" | "cleanReels" | "fuji" | "warmGolden" | "noir" },
    { "type": "set_transitions", "transitionType": "fade" | "dissolve" | "wipeLeft" | "zoomIn" | "zoomOut" | "whipSlide" | "glitchFlash", "transitionDuration": 0.45 },
    { "type": "add_sfx_on_cuts", "sfxId": "whoosh" | "pop" | "click" | "bassDrop" | "riser" | "subHit" | "glitch" | "ding" },
    { "type": "set_voice_cleanup", "cleanupLevel": 0.8, "autoDucking": true },
    { "type": "remove_silence" },
    { "type": "auto_pace_cuts", "beatSec": 2.5 },
    { "type": "set_speed", "speed": 1.15 },
    { "type": "add_subtitles", "subtitles": [{ "text": "KEY PHRASE", "startTime": 0.2, "duration": 2.2, "highlight": true }] }
  ]
}
Include only actions relevant to the request.`;
}

export function parseAiPlanFromText(rawText: string): AiEditPlan {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('Не найден JSON-объект в ответе ИИ. Скопируйте блок { ... } целиком.');
  }
  const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Partial<AiEditPlan>;
  if (!parsed || !Array.isArray(parsed.actions)) {
    throw new Error('Ответ ИИ не содержит список actions.');
  }
  return {
    summary: parsed.summary || 'Правки от ИИ готовы к применению',
    actions: parsed.actions
  };
}

export async function callFreeAiApi(
  cfg: AiProviderConfig,
  prompt: string
): Promise<AiEditPlan> {
  const apiKey = cfg.apiKey.trim();
  if (!apiKey) {
    throw new Error('Введите бесплатный API-ключ или переключитесь на режим «Без ключа (Claude / ChatGPT / Gemini)».');
  }

  let rawResponseText = '';

  if (cfg.provider === 'gemini') {
    const data = (await callGeminiGenerateContent(
      apiKey,
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.35, responseMimeType: 'application/json' }
      },
      cfg.model || DEFAULT_FREE_MODELS.gemini
    )) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    rawResponseText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (cfg.provider === 'groq') {
    const model = cfg.model || DEFAULT_FREE_MODELS.groq;
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) {
      throw new Error(`Groq API (${res.status}): проверьте ключ или лимит.`);
    }
    const data = await res.json();
    rawResponseText = data?.choices?.[0]?.message?.content || '';
  } else if (cfg.provider === 'openrouter') {
    const model = cfg.model || DEFAULT_FREE_MODELS.openrouter;
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': window.location.origin,
        'X-Title': 'ResolveLite Studio'
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) {
      throw new Error(`OpenRouter API (${res.status}): проверьте ключ или модель.`);
    }
    const data = await res.json();
    rawResponseText = data?.choices?.[0]?.message?.content || '';
  }

  return parseAiPlanFromText(rawResponseText);
}
