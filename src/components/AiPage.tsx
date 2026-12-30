import { useState } from 'react';
import {
  Wand2,
  Copy,
  Check,
  Undo2,
  Sparkles,
  KeyRound,
  PlayCircle,
  ExternalLink,
  Zap,
  MessageSquare,
  CheckCircle2,
  ArrowRight
} from 'lucide-react';
import {
  AI_RECIPES,
  buildCopyPastePrompt,
  callFreeAiApi,
  DEFAULT_FREE_MODELS,
  parseAiPlanFromText
} from '../engine/aiEditor';
import { useT, type AppLang } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { AiProviderId } from '../types/project';

type WizardMode = 'oneClick' | 'chat' | 'api';

const SAMPLE_JSON_REPLY = JSON.stringify(
  {
    summary: 'Тестовый Reels-монтаж: 9:16, сочный цвет, Zoom In, Whoosh из Gostin Pack и субтитры',
    actions: [
      { type: 'set_aspect', aspect: '9:16' },
      { type: 'set_color_preset', preset: 'cleanReels' },
      { type: 'set_transitions', transitionType: 'zoomIn', transitionDuration: 0.42 },
      { type: 'add_sfx_on_cuts', sfxId: 'whoosh' },
      { type: 'set_voice_cleanup', cleanupLevel: 0.75, autoDucking: true },
      {
        type: 'add_subtitles',
        subtitles: [
          { text: 'СМОТРИ ДО КОНЦА', startTime: 0.2, duration: 2.0, highlight: true }
        ]
      }
    ]
  },
  null,
  2
);

const UI_COPY: Record<AppLang, {
  heroTitle: string;
  heroSub: string;
  tab1: string;
  tab1Sub: string;
  tab2: string;
  tab2Sub: string;
  tab3: string;
  tab3Sub: string;
  oneClickExplain: string;
  applyBtn: string;
  recipes: Array<{ title: string; badge: string; desc: string; checks: string[] }>;
  chatIntro: string;
  step1Title: string;
  step1Hint: string;
  step2Title: string;
  step2Hint: string;
  copyPromptBtn: string;
  copiedBtn: string;
  step3Title: string;
  step3Hint: string;
  step4Title: string;
  step4Hint: string;
  pastePh: string;
  tryDemoBtn: string;
  applyPlanBtn: string;
  apiIntro: string;
  apiKeyStepTitle: string;
  apiSteps: Record<'gemini' | 'groq' | 'openrouter', { link: string; btnLabel: string; steps: string[] }>;
  apiPastePh: string;
  apiRunBtn: string;
  apiBusy: string;
  resultTitle: string;
  viewResultBtn: string;
  undoBtn: string;
  quickChips: string[];
}> = {
  ru: {
    heroTitle: 'Помощник авто-монтажа — выберите удобный способ',
    heroSub: 'Не нужно быть программистом: каждый режим расписан по шагам 1 → 2 → 3.',
    tab1: '⚡ 1 клик (проще всего)',
    tab1Sub: 'Без ИИ, ключей и интернета',
    tab2: '💬 Бесплатный чат',
    tab2Sub: 'ChatGPT / Gemini / Claude',
    tab3: '🔑 Ключ внутри редактора',
    tab3Sub: 'Настроить 1 раз (бесплатно)',
    oneClickExplain: 'Чтобы быстро смонтировать ролик без настроек — просто нажмите на карточку ниже. Редактор сам выставит формат, цветокор, переходы, очистит звук и добавит эффекты из Gostin Sound Pack.',
    applyBtn: 'Смонтировать сейчас',
    recipes: [
      {
        title: 'Динамичный Reels / Shorts',
        badge: 'Хит',
        desc: 'Готовый сочный монтаж для Instagram, TikTok и YouTube Shorts',
        checks: ['Формат 9:16 + Safe Zone', 'Сочный цвет Reels', 'Переходы Zoom In', 'Whoosh из Gostin Sound Pack', 'Чистый голос + Auto-Ducking']
      },
      {
        title: 'Киношный YouTube',
        badge: 'Кино',
        desc: 'Плёночная атмосфера для блогов, путешествий и обзоров',
        checks: ['Формат 16:9', 'Кино-цвет Kodak 2383', 'Мягкий переход Dissolve', 'Удар Impact в начале', 'Приглушение музыки под голос']
      },
      {
        title: 'Чистый подкаст / Эксперт',
        badge: 'Голос',
        desc: 'Максимум разборчивости речи и удаление лишних пауз',
        checks: ['Авто-удаление тишины', 'Очистка шума + EQ голоса', 'Громкость -14 LUFS', 'Мягкий цвет Fuji', 'Плавные склейки Fade']
      }
    ],
    chatIntro: 'Если хотите индивидуальный монтаж от настоящего ИИ (бесплатно, без регистрации в API) — просто повторите 4 шага:',
    step1Title: 'Напишите, что хотите получить',
    step1Hint: 'Можно своими словами или нажать на готовую подсказку:',
    step2Title: 'Скопируйте готовое задание для ИИ',
    step2Hint: 'Редактор сам упакует список ваших клипов, длительность и нужный формат ответа — вам ничего редактировать не надо.',
    copyPromptBtn: 'Скопировать задание',
    copiedBtn: 'Скопировано! Теперь переходите к шагу 3',
    step3Title: 'Откройте любой бесплатный ИИ-чат и вставьте (Ctrl+V)',
    step3Hint: 'Просто отправьте скопированное сообщение — ИИ вернёт короткий блок кода (JSON). Скопируйте его ответ полностью.',
    step4Title: 'Вставьте ответ ИИ сюда и нажмите «Применить»',
    step4Hint: 'Редактор автоматически выполнит все правки на таймлайне. Если не понравится — всегда можно отменить кнопкой Ctrl+Z.',
    pastePh: 'Вставьте сюда ответ от ChatGPT / Gemini / Claude...',
    tryDemoBtn: 'Вставить тестовый ответ (попробовать)',
    applyPlanBtn: 'Применить монтаж на таймлайн',
    apiIntro: 'Подключите бесплатный ключ один раз — и ИИ будет монтировать ролик прямо внутри редактора по одной кнопке.',
    apiKeyStepTitle: 'Как получить бесплатный ключ за 30 секунд',
    apiSteps: {
      gemini: {
        link: 'https://aistudio.google.com/app/apikey',
        btnLabel: 'Открыть Google AI Studio ↗',
        steps: [
          'Войдите через обычный Google-аккаунт.',
          'Нажмите синюю кнопку «Create API key».',
          'Скопируйте строку (начинается на AIza...) и вставьте ниже.'
        ]
      },
      groq: {
        link: 'https://console.groq.com/keys',
        btnLabel: 'Открыть Groq Console ↗',
        steps: [
          'Войдите через Google или GitHub.',
          'Нажмите «Create API Key» и придумайте имя.',
          'Скопируйте ключ (gsk_...) и вставьте ниже.'
        ]
      },
      openrouter: {
        link: 'https://openrouter.ai/keys',
        btnLabel: 'Открыть OpenRouter ↗',
        steps: [
          'Войдите в аккаунт на openrouter.ai.',
          'Создайте ключ (в модели оставьте :free для бесплатной работы).',
          'Вставьте ключ ниже (хранится только в вашем браузере).'
        ]
      }
    },
    apiPastePh: 'Вставьте API-ключ сюда (хранится только у вас)...',
    apiRunBtn: 'Смонтировать с ИИ',
    apiBusy: 'ИИ анализирует ролик...',
    resultTitle: 'Готово! Правки применены на таймлайн',
    viewResultBtn: 'Смотреть результат на монтаже',
    undoBtn: 'Отменить всё (Ctrl+Z)',
    quickChips: [
      'Сделай динамичный Reels 9:16 с переходами Zoom и Whoosh',
      'Убери паузы тишины и очисти голос для подкаста',
      'Сделай киношный цвет Kodak 2383 и мягкие переходы',
      'Добавь стиль Нуар и субтитры на таймлайн'
    ]
  },
  kk: {
    heroTitle: 'Авто-монтаж көмекшісі — ыңғайлы тәсілді таңдаңыз',
    heroSub: 'Бағдарламашы болу шарт емес: әр режим 1 → 2 → 3 қадаммен түсіндірілген.',
    tab1: '⚡ 1 басу (ең оңай)',
    tab1Sub: 'ЖИ-сіз, кілтсіз, офлайн',
    tab2: '💬 Тегін чат',
    tab2Sub: 'ChatGPT / Gemini / Claude',
    tab3: '🔑 Редактор ішіндегі ЖИ',
    tab3Sub: '1 рет баптау (тегін)',
    oneClickExplain: 'Роликті тез монтаждау үшін төмендегі карточканы басыңыз. Редактор форматты, түсті, өтулерді, таза дыбысты және Gostin Sound Pack әсерлерін өзі қояды.',
    applyBtn: 'Қазір монтаждау',
    recipes: [
      {
        title: 'Динамикалық Reels / Shorts',
        badge: 'Хит',
        desc: 'Instagram, TikTok және Shorts үшін дайын сочный монтаж',
        checks: ['9:16 формат + Safe Zone', 'Сочный Reels түсі', 'Zoom In өтулері', 'Gostin Sound Pack Whoosh', 'Таза дауыс + Auto-Ducking']
      },
      {
        title: 'Кино YouTube',
        badge: 'Кино',
        desc: 'Влог, саяхат және шолуларға арналған кино атмосферасы',
        checks: ['16:9 формат', 'Kodak 2383 кино түсі', 'Жұмсақ Dissolve өтуі', 'Басында Impact дыбысы', 'Дауыс кезінде музыканы бәсеңдету']
      },
      {
        title: 'Таза подкаст / Эксперт',
        badge: 'Дауыс',
        desc: 'Сөйлеуді айқын етіп, артық үзілістерді өшіреді',
        checks: ['Үнсіздікті авто-кесу', 'Шу басу + дауыс EQ', '-14 LUFS деңгейі', 'Жұмсақ Fuji түсі', 'Бірқалыпты Fade өтуі']
      }
    ],
    chatIntro: 'Нағыз ЖИ-ден тегін жеке монтаж алғыңыз келсе (API кілтсіз) — мына 4 қадамды жасаңыз:',
    step1Title: 'Не алғыңыз келетінін жазыңыз',
    step1Hint: 'Өз сөзіңізбен жазыңыз не дайын мысалды басыңыз:',
    step2Title: 'Дайын тапсырманы көшіріңіз',
    step2Hint: 'Редактор клиптеріңізді өзі дайындайды — ештеңе өзгерту қажет емес.',
    copyPromptBtn: 'Тапсырманы көшіру',
    copiedBtn: 'Көшірілді! Енді 3-қадамға өтіңіз',
    step3Title: 'Кез келген тегін чатты ашып, қойыңыз (Ctrl+V)',
    step3Hint: 'Жіберілген соң ЖИ JSON жауабын береді — оны толық көшіріп алыңыз.',
    step4Title: 'ЖИ жауабын осында қойып, «Қолдану» басыңыз',
    step4Hint: 'Ұнамаса, кез келген сәтте Ctrl+Z арқылы қайтара аласыз.',
    pastePh: 'ChatGPT / Gemini / Claude жауабын осында қойыңыз...',
    tryDemoBtn: 'Тест жауапты қою (тексеру)',
    applyPlanBtn: 'Монтажды таймлайнға қолдану',
    apiIntro: 'Тегін кілтті бір рет қосыңыз — сонда ЖИ бір басумен редактор ішінде жұмыс істейді.',
    apiKeyStepTitle: 'Тегін кілтті 30 секундта қалай алуға болады',
    apiSteps: {
      gemini: {
        link: 'https://aistudio.google.com/app/apikey',
        btnLabel: 'Google AI Studio ашу ↗',
        steps: [
          'Google аккаунтпен кіріңіз.',
          '«Create API key» батырмасын басыңыз.',
          'Кілтті (AIza...) көшіріп, төменге қойыңыз.'
        ]
      },
      groq: {
        link: 'https://console.groq.com/keys',
        btnLabel: 'Groq Console ашу ↗',
        steps: [
          'Google не GitHub арқылы кіріңіз.',
          '«Create API Key» батырмасын басыңыз.',
          'Кілтті (gsk_...) төменге қойыңыз.'
        ]
      },
      openrouter: {
        link: 'https://openrouter.ai/keys',
        btnLabel: 'OpenRouter ашу ↗',
        steps: [
          'openrouter.ai сайтына кіріңіз.',
          'Кілт жасаңыз (тегін модельдер :free белгісімен).',
          'Кілтті төменге қойыңыз.'
        ]
      }
    },
    apiPastePh: 'API-кілтті осында қойыңыз (тек сізде сақталады)...',
    apiRunBtn: 'ЖИ-мен монтаждау',
    apiBusy: 'ЖИ талдауда...',
    resultTitle: 'Дайын! Өзгерістер таймлайнға қолданылды',
    viewResultBtn: 'Нәтижені монтажда көру',
    undoBtn: 'Бәрін қайтару (Ctrl+Z)',
    quickChips: [
      'Zoom және Whoosh бар динамикалық 9:16 Reels жаса',
      'Үнсіздікті өшіріп, дауысты тазарт',
      'Kodak 2383 кино түсін және жұмсақ өтулер қос',
      'Нуар стилі мен субтитр қос'
    ]
  },
  en: {
    heroTitle: 'Auto-Edit Assistant — pick the easiest option',
    heroSub: 'No technical skills needed: every mode is broken into simple 1 → 2 → 3 steps.',
    tab1: '⚡ 1-Click (Easiest)',
    tab1Sub: 'No AI, no keys, offline',
    tab2: '💬 Free AI Chat',
    tab2Sub: 'ChatGPT / Gemini / Claude',
    tab3: '🔑 Built-in Free API',
    tab3Sub: '1-time free setup',
    oneClickExplain: 'Tap any recipe card below to auto-edit instantly. The editor sets aspect ratio, color grade, transitions, clean audio, and real Gostin Sound Pack SFX automatically.',
    applyBtn: 'Apply Now',
    recipes: [
      {
        title: 'Dynamic Reels / Shorts',
        badge: 'Popular',
        desc: 'Punchy vertical edit ready for Instagram, TikTok & Shorts',
        checks: ['9:16 Aspect + Safe Zone', 'Punchy Reels color', 'Zoom In transitions', 'Gostin Sound Pack Whoosh', 'Clean voice + Auto-Ducking']
      },
      {
        title: 'Cinematic YouTube',
        badge: 'Film',
        desc: 'Warm film mood for vlogs, travel, and reviews',
        checks: ['16:9 Aspect', 'Kodak 2383 film look', 'Smooth Dissolve', 'Opening Impact SFX', 'Music Auto-Ducking']
      },
      {
        title: 'Clean Podcast / Talking Head',
        badge: 'Voice',
        desc: 'Clear speech and tighter pacing with silent pauses cut',
        checks: ['Auto-cut silence', 'Noise cleanup + Voice EQ', '-14 LUFS loudness', 'Soft Fuji look', 'Smooth Fade cuts']
      }
    ],
    chatIntro: 'Want custom edits from a real free AI chat (no API key needed)? Just follow 4 easy steps:',
    step1Title: 'Describe the result you want',
    step1Hint: 'Write in plain words or tap a quick suggestion:',
    step2Title: 'Copy the ready-made AI prompt',
    step2Hint: 'The editor packs your timeline clips and required reply format automatically.',
    copyPromptBtn: 'Copy AI Prompt',
    copiedBtn: 'Copied! Now go to Step 3',
    step3Title: 'Open any free AI chat and paste (Ctrl+V)',
    step3Hint: 'Send the message — the AI replies with a JSON block. Copy its full reply.',
    step4Title: 'Paste the AI reply here and click Apply',
    step4Hint: 'Undo everything anytime with a single Ctrl+Z.',
    pastePh: 'Paste the reply from ChatGPT / Gemini / Claude...',
    tryDemoBtn: 'Insert sample reply (try it)',
    applyPlanBtn: 'Apply Edit to Timeline',
    apiIntro: 'Connect a free API key once to let AI edit directly inside the app in 1 click.',
    apiKeyStepTitle: 'How to get a free key in 30 seconds',
    apiSteps: {
      gemini: {
        link: 'https://aistudio.google.com/app/apikey',
        btnLabel: 'Open Google AI Studio ↗',
        steps: [
          'Sign in with any Google account.',
          'Click “Create API key”.',
          'Copy the key (AIza...) and paste below.'
        ]
      },
      groq: {
        link: 'https://console.groq.com/keys',
        btnLabel: 'Open Groq Console ↗',
        steps: [
          'Sign in with Google or GitHub.',
          'Click “Create API Key”.',
          'Copy the key (gsk_...) and paste below.'
        ]
      },
      openrouter: {
        link: 'https://openrouter.ai/keys',
        btnLabel: 'Open OpenRouter ↗',
        steps: [
          'Sign in at openrouter.ai.',
          'Create an API key (keep :free model suffix).',
          'Paste the key below (saved locally only).'
        ]
      }
    },
    apiPastePh: 'Paste your free API key here (stored locally)...',
    apiRunBtn: 'Edit with AI',
    apiBusy: 'AI is analyzing timeline...',
    resultTitle: 'Done! Edits applied to timeline',
    viewResultBtn: 'View result on timeline',
    undoBtn: 'Undo All (Ctrl+Z)',
    quickChips: [
      'Make a dynamic 9:16 Reels edit with Zoom and Whoosh',
      'Cut silence and clean up podcast voice',
      'Apply Kodak 2383 cinema look with smooth dissolves',
      'Apply Noir look and add bold subtitles'
    ]
  }
};

export function AiPage() {
  const clips = useEditorStore((s) => s.clips);
  const aspectPreset = useEditorStore((s) => s.aspectPreset);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const aiConfig = useEditorStore((s) => s.aiConfig);
  const setAiConfig = useEditorStore((s) => s.setAiConfig);
  const applyAiEditPlan = useEditorStore((s) => s.applyAiEditPlan);
  const setActivePage = useEditorStore((s) => s.setActivePage);
  const lastAiSummary = useEditorStore((s) => s.lastAiSummary);
  const undo = useEditorStore((s) => s.undo);
  const showToast = useEditorStore((s) => s.showToast);
  const { lang } = useT();
  const c = UI_COPY[lang] || UI_COPY.ru;

  const [mode, setMode] = useState<WizardMode>('oneClick');
  const [prompt, setPrompt] = useState(c.quickChips[0]);
  const [pastedReply, setPastedReply] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalDuration = getTotalDuration();
  const apiProvider: 'gemini' | 'groq' | 'openrouter' =
    aiConfig.provider === 'copyPaste' ? 'gemini' : aiConfig.provider;

  const handleCopyPrompt = async () => {
    const full = buildCopyPastePrompt(clips, aspectPreset, totalDuration, prompt, lang);
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      showToast(c.copiedBtn);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      showToast(lang === 'kk' ? 'Буферге көшіру мүмкін болмады' : lang === 'en' ? 'Could not copy to clipboard' : 'Не удалось скопировать промпт');
    }
  };

  const handleApplyPasted = () => {
    setErrorMsg(null);
    try {
      const plan = parseAiPlanFromText(pastedReply);
      applyAiEditPlan(plan);
      setPastedReply('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON parse error');
    }
  };

  const handleRunFreeApi = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const cfg = {
        ...aiConfig,
        provider: apiProvider,
        model: aiConfig.model || DEFAULT_FREE_MODELS[apiProvider]
      };
      const fullPrompt = buildCopyPastePrompt(clips, aspectPreset, totalDuration, prompt, lang);
      const plan = await callFreeAiApi(cfg, fullPrompt);
      applyAiEditPlan(plan);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'API error');
    } finally {
      setBusy(false);
    }
  };

  const selectApiProvider = (p: Exclude<AiProviderId, 'copyPaste'>) => {
    setAiConfig({ provider: p, model: DEFAULT_FREE_MODELS[p] });
  };

  const guide = c.apiSteps[apiProvider];

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', background: 'var(--bg-root)', padding: '14px 16px' }}>
      <div style={{ maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Header */}
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: 17, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="var(--cyan)" /> {c.heroTitle}
          </h2>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-dim)' }}>{c.heroSub}</p>
        </div>

        {/* Result Banner */}
        {lastAiSummary && (
          <div className="card" style={{ borderColor: 'rgba(16,185,129,0.55)', background: 'rgba(16,185,129,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              <CheckCircle2 size={18} color="var(--emerald)" style={{ marginTop: 2, flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#a7f3d0' }}>{c.resultTitle}</div>
                <div style={{ fontSize: 12, color: 'var(--text-main)', marginTop: 2 }}>{lastAiSummary}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <button className="btn btn-accent btn-sm" onClick={() => setActivePage('edit')}>
                <PlayCircle size={13} /> {c.viewResultBtn} <ArrowRight size={13} />
              </button>
              <button className="btn btn-sm" onClick={() => undo(true)}>
                <Undo2 size={12} /> {c.undoBtn}
              </button>
            </div>
          </div>
        )}

        {/* 3 Clear Mode Cards */}
        <div className="ai-mode-grid">
          <button className={`ai-mode-btn ${mode === 'oneClick' ? 'active' : ''}`} onClick={() => setMode('oneClick')}>
            <Zap size={16} color={mode === 'oneClick' ? '#fb923c' : '#94a3b8'} />
            <div className="ai-mode-title">{c.tab1}</div>
            <div className="ai-mode-sub">{c.tab1Sub}</div>
          </button>
          <button className={`ai-mode-btn ${mode === 'chat' ? 'active' : ''}`} onClick={() => setMode('chat')}>
            <MessageSquare size={16} color={mode === 'chat' ? '#38bdf8' : '#94a3b8'} />
            <div className="ai-mode-title">{c.tab2}</div>
            <div className="ai-mode-sub">{c.tab2Sub}</div>
          </button>
          <button className={`ai-mode-btn ${mode === 'api' ? 'active' : ''}`} onClick={() => setMode('api')}>
            <KeyRound size={16} color={mode === 'api' ? '#a78bfa' : '#94a3b8'} />
            <div className="ai-mode-title">{c.tab3}</div>
            <div className="ai-mode-sub">{c.tab3Sub}</div>
          </button>
        </div>

        {/* MODE 1: 1-CLICK OFFLINE */}
        {mode === 'oneClick' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card" style={{ fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 }}>
              {c.oneClickExplain}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {AI_RECIPES.map((r, idx) => {
                const rc = c.recipes[idx];
                return (
                  <div key={r.id} className="ai-recipe-card" style={{ background: r.gradient, display: 'flex', flexDirection: 'column', marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontWeight: 800, fontSize: 14.5, color: '#fff' }}>{rc.title}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'rgba(0,0,0,0.42)', color: '#fff' }}>
                        {rc.badge}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.86)', marginBottom: 10 }}>{rc.desc}</div>
                    <ul style={{ margin: '0 0 12px', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                      {rc.checks.map((line) => (
                        <li key={line} style={{ fontSize: 11.5, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Check size={13} color="#4ade80" /> {line}
                        </li>
                      ))}
                    </ul>
                    <button className="btn btn-accent" style={{ width: '100%' }} onClick={() => applyAiEditPlan(r.plan)}>
                      <PlayCircle size={14} /> {c.applyBtn}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MODE 2: STEP-BY-STEP FREE CHAT BRIDGE */}
        {mode === 'chat' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="card" style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>{c.chatIntro}</div>

            <div className="ai-step-card">
              <div className="ai-step-num">1</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.step1Title}</div>
                <div className="ai-step-hint">{c.step1Hint}</div>
                <textarea rows={2} className="st-textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} style={{ marginTop: 7 }} />
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                  {c.quickChips.map((chip) => (
                    <button key={chip} className="btn btn-sm" style={{ fontSize: 10.5 }} onClick={() => setPrompt(chip)}>
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">2</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.step2Title}</div>
                <div className="ai-step-hint">{c.step2Hint}</div>
                <button className="btn btn-accent" style={{ marginTop: 8 }} onClick={handleCopyPrompt}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? c.copiedBtn : c.copyPromptBtn}
                </button>
              </div>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">3</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.step3Title}</div>
                <div className="ai-step-hint">{c.step3Hint}</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  <a href="https://chatgpt.com/" target="_blank" rel="noreferrer" className="btn btn-sm" style={{ textDecoration: 'none' }}>
                    ChatGPT <ExternalLink size={11} />
                  </a>
                  <a href="https://gemini.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm" style={{ textDecoration: 'none' }}>
                    Google Gemini <ExternalLink size={11} />
                  </a>
                  <a href="https://claude.ai/" target="_blank" rel="noreferrer" className="btn btn-sm" style={{ textDecoration: 'none' }}>
                    Claude <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">4</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.step4Title}</div>
                <div className="ai-step-hint">{c.step4Hint}</div>
                <textarea
                  rows={4}
                  className="st-textarea"
                  placeholder={c.pastePh}
                  value={pastedReply}
                  onChange={(e) => setPastedReply(e.target.value)}
                  style={{ marginTop: 7, fontFamily: 'var(--font-mono)', fontSize: 11 }}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                  <button className="btn btn-ai" disabled={!pastedReply.trim()} onClick={handleApplyPasted}>
                    <Wand2 size={14} /> {c.applyPlanBtn}
                  </button>
                  <button className="btn btn-sm" onClick={() => setPastedReply(SAMPLE_JSON_REPLY)}>
                    {c.tryDemoBtn}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODE 3: DIRECT FREE API KEY */}
        {mode === 'api' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="card" style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>{c.apiIntro}</div>

            <div className="pill-group" style={{ alignSelf: 'flex-start' }}>
              <button className={`pill-btn ${apiProvider === 'gemini' ? 'active' : ''}`} onClick={() => selectApiProvider('gemini')}>
                Google Gemini (Free)
              </button>
              <button className={`pill-btn ${apiProvider === 'groq' ? 'active' : ''}`} onClick={() => selectApiProvider('groq')}>
                Groq (Free)
              </button>
              <button className={`pill-btn ${apiProvider === 'openrouter' ? 'active' : ''}`} onClick={() => selectApiProvider('openrouter')}>
                OpenRouter (:free)
              </button>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">1</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.apiKeyStepTitle}</div>
                <ol style={{ margin: '6px 0 8px 16px', padding: 0, fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.6 }}>
                  {guide.steps.map((s) => <li key={s}>{s}</li>)}
                </ol>
                <a href={guide.link} target="_blank" rel="noreferrer" className="btn btn-sm btn-ai" style={{ textDecoration: 'none' }}>
                  {guide.btnLabel}
                </a>
              </div>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">2</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">API Key ({apiProvider})</div>
                <input
                  type="password"
                  className="st-input"
                  placeholder={c.apiPastePh}
                  value={aiConfig.apiKey}
                  onChange={(e) => setAiConfig({ apiKey: e.target.value, provider: apiProvider })}
                  style={{ marginTop: 7, marginBottom: 7 }}
                />
                <input
                  type="text"
                  className="st-input"
                  value={aiConfig.model || DEFAULT_FREE_MODELS[apiProvider]}
                  onChange={(e) => setAiConfig({ model: e.target.value })}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                />
              </div>
            </div>

            <div className="ai-step-card">
              <div className="ai-step-num">3</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ai-step-title">{c.step1Title}</div>
                <textarea rows={2} className="st-textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} style={{ marginTop: 7 }} />
                <button className="btn btn-accent" style={{ marginTop: 8 }} disabled={busy} onClick={handleRunFreeApi}>
                  <Wand2 size={14} /> {busy ? c.apiBusy : c.apiRunBtn}
                </button>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,0.16)', border: '1px solid var(--red)', color: '#fecaca', fontSize: 12 }}>
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}
