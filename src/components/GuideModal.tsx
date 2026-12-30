import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Scissors, Palette, AudioLines, Type, Wand2, Layers } from 'lucide-react';
import { LANG_LABELS, type AppLang } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';

interface GuideSection {
  title: string;
  items: string[];
}

const GUIDE_CONTENT: Record<AppLang, {
  title: string;
  subtitle: string;
  closeLabel: string;
  hotkeysTitle: string;
  sections: GuideSection[];
}> = {
  ru: {
    title: 'Инструкция — ResolveLite Studio',
    subtitle: 'Всё главное в 6 коротких карточках. Переключайте язык прямо здесь.',
    closeLabel: 'Закрыть',
    hotkeysTitle: 'Горячие клавиши',
    sections: [
      {
        title: '1. Наложения, PNG и анимация',
        items: [
          'Нажмите кнопку «V2» на карточке фото/видео — оно ляжет поверх основного кадра (PNG не обрезаются).',
          'Нужно больше слоёв? Жмите «+ Видео V» (V3, V4…) или «+ A» (A3, A4…) над таймлайном.',
          'Вкладка «Ключ» — удаление зелёного/синего фона (GPU хромакей).',
          'Вкладка «Аним.» — мягкое покачивание «Парение / Wiggle» и появление «Ease In-Out».'
        ]
      },
      {
        title: '2. Нарезка и переходы',
        items: [
          'Наведите бегунок и нажмите «Разрезать» (или B). Включённый «Ripple» сам закрывает дырки при удалении.',
          'Кнопка «Убрать паузы» автоматически вырезает тишину из аудио.',
          'Как в CapCut: нажмите на оранжевый значок на стыке между двумя клипами — откроется выбор перехода и «На все склейки».',
          'Как в Premiere Pro: перетащите карточку из вкладки «Перех.» прямо на стык или клип.'
        ]
      },
      {
        title: '3. Цвет и свои .cube LUT',
        items: [
          'В режиме «Просто» выберите готовый кино-стиль в 1 клик или нажмите «+ Свой LUT».',
          'Все ваши .cube файлы сохраняются навсегда в браузере (можно удалить корзиной).',
          'В режиме «Pro» открываются колёса Lift/Gamma/Gain, кривые RGB/Luma и живые Scopes.',
          'Кнопка «До/После» включает шторку сравнения, «На все клипы» копирует цвет.'
        ]
      },
      {
        title: '4. Звук и Gostin Sound Pack (265 SFX)',
        items: [
          'Вкладка «Звуки / SFX» слева содержит 265 готовых эффектов с категориями и поиском (whoosh, вспышка, click…).',
          'Нажмите ▶ для прослушки и «+», чтобы поставить звук на дорожку A2.',
          'Во вкладке «Звук» есть 1 ползунок «Очистка голоса» и Auto-Ducking (приглушение музыки под голос).',
          'В «Pro» доступен 4-полосный эквалайзер, компрессор и нормализация -14 LUFS.'
        ]
      },
      {
        title: '5. Субтитры и казахский голос',
        items: [
          'Титры → «Голос»: выберите язык (Қазақша / KZ+RU / РУС / EN) и бесплатный движок Groq Whisper Large v3, Gemini 2.5 Flash или Микрофон.',
          'Точность казахского с Ә Ғ Қ Ң Ө Ұ Ү — на уровне DaVinci Resolve (0% нагрузки на ПК/телефон).',
          'В «Стиль и шрифты» переключайте «Без подложки / Подложка / Под словом» и 6 казахских шрифтов.',
          'Галочка «Один стиль для всех субтитров» меняет оформление сразу на всём ролике в 1 клик, без наложений.'
        ]
      },
      {
        title: '6. ИИ-монтаж и экспорт до 4K',
        items: [
          'Вкладка «ИИ»: 3 сценария в 1 клик (офлайн), режим «Бесплатный чат» (ChatGPT / Gemini / Claude без ключа) или свой бесплатный API-ключ.',
          'На слабом ПК/телефоне выберите сверху Proxy «1/8» или «1/4» — превью будет летать даже с 4K.',
          'Во вкладке «Экспорт» доступны пресеты до 4K (16:9 и 9:16), H.264 MP4 через локальный FFmpeg и сохранение проекта (.rlproj).'
        ]
      }
    ]
  },

  kk: {
    title: 'Нұсқаулық — ResolveLite Studio',
    subtitle: 'Барлық негізгі мүмкіндіктер 6 қысқа карточкада. Тілді осында ауыстыра аласыз.',
    closeLabel: 'Жабу',
    hotkeysTitle: 'Жылдам пернелер',
    sections: [
      {
        title: '1. Қабаттау, PNG және анимация',
        items: [
          'Фото/видео карточкасындағы «V2» батырмасын басыңыз — ол негізгі кадрдың үстіне қойылады (PNG қиылмайды).',
          'Көбірек қабат керек пе? Таймлайн үстіндегі «+ Видео V» (V3, V4…) не «+ A» (A3, A4…) басыңыз.',
          '«Кілт» қойындысы — жасыл/көк фонды өшіру (GPU хромакей).',
          '«Аним.» қойындысы — жұмсақ тербеліс («Парение / Wiggle») және «Ease In-Out» пайда болуы.'
        ]
      },
      {
        title: '2. Кесу және өтулер',
        items: [
          'Жүгірткіні қойып, «Кесу» (не B) басыңыз. «Ripple» өшіргеннен кейін бос орынды өзі жабады.',
          '«Үзілістерді өшіру» батырмасы дыбыстағы үнсіздікті автоматты кеседі.',
          'CapCut сияқты: екі клиптің түйіскен жеріндегі қызғылт белгішені басыңыз — өтуді таңдау және «Барлық қиылысқа» ашылады.',
          'Premiere Pro сияқты: «Өту» қойындысынан өтуді түйіске не клипке сүйреңіз.'
        ]
      },
      {
        title: '3. Түс және өз .cube LUT-тарыңыз',
        items: [
          '«Қарапайым» режимінде дайын стильді 1 басумен таңдаңыз не «+ Өз LUT» басыңыз.',
          'Барлық .cube файлдарыңыз браузерде мәңгі сақталады (қаласаңыз өшіруге болады).',
          '«Pro» режимінде Lift/Gamma/Gain дөңгелектері, қисықтар және тірі Scopes ашылады.',
          '«Дейін/Кейін» салыстыру пердесін қосады, «Барлық клипке» түсті көшіреді.'
        ]
      },
      {
        title: '4. Дыбыс және Gostin Sound Pack (265 SFX)',
        items: [
          'Сол жақтағы «Дыбыс / SFX» ішінде санаттар мен іздеуі бар 265 дайын әсер бар (whoosh, вспышка, click…).',
          'Тыңдау үшін ▶, ал A2 жолағына қою үшін «+» басыңыз.',
          '«Дыбыс» бөлімінде 1 сырғытпамен шу басу және Auto-Ducking (дауыс кезінде музыканы бәсеңдету) бар.',
          '«Pro» режимінде 4-жолақты EQ, компрессор және -14 LUFS қолжетімді.'
        ]
      },
      {
        title: '5. Субтитрлер және қазақша дауыс',
        items: [
          'Титір → «Дауыс»: тілді (Қазақша / KZ+RU / РУС / EN) және тегін Groq Whisper Large v3, Gemini 2.5 Flash не Микрофонды таңдаңыз.',
          'Ә Ғ Қ Ң Ө Ұ Ү әріптері бар қазақ тілін тану сапасы DaVinci Resolve деңгейінде (ДК/телефонға жүктеме 0%).',
          '«Стиль және қаріп» бөлімінде «Фонсыз / Плашкамен / Сөз астында» және 6 қазақша қаріп бар.',
          '«Барлық субтитрге бір стиль» 1 басумен бүкіл видеоны біркелкі рәсімдейді (қабаттасусыз).'
        ]
      },
      {
        title: '6. ЖИ-монтаж және 4K экспорт',
        items: [
          '«ЖИ» бөлімі: 1 басумен дайын сценарийлер (офлайн), «Тегін чат» (кілтсіз ChatGPT / Gemini / Claude) не тегін API-кілт.',
          'Әлсіз ДК/телефонда жоғарыдан Proxy «1/8» не «1/4» таңдаңыз — 4K де жеңіл ойнатылады.',
          '«Экспорт» бөлімінде 4K дейінгі пресеттер (16:9 / 9:16), локалды FFmpeg арқылы H.264 MP4 және .rlproj сақтау бар.'
        ]
      }
    ]
  },

  en: {
    title: 'Quick Guide — ResolveLite Studio',
    subtitle: 'Everything you need in 6 short cards. Switch language anytime.',
    closeLabel: 'Close',
    hotkeysTitle: 'Shortcuts',
    sections: [
      {
        title: '1. Overlays, PNG & Animation',
        items: [
          'Click “V2” on any video/image card to place it on top (PNGs keep full uncropped framing).',
          'Need more layers? Click “+ V” (V3, V4…) or “+ A” (A3, A4…) on the timeline toolbar.',
          '“Key” tab: GPU Chroma Key to remove green/blue or custom backgrounds.',
          '“Anim” tab: subtle “Float / Wiggle” loop motions and smooth “Ease In-Out” entrances/exits.'
        ]
      },
      {
        title: '2. Cutting & Transitions',
        items: [
          'Move playhead and click “Split” (or press B). “Ripple” automatically closes gaps when deleting.',
          '“Cut Silence” removes quiet pauses from audio tracks automatically.',
          'CapCut-style: click the orange button right on the seam between clips to pick a transition or apply to all cuts.',
          'Premiere-style: drag any card from “Trans” directly onto a cut seam or clip.'
        ]
      },
      {
        title: '3. Color & Custom .cube LUTs',
        items: [
          'In “Simple” mode pick a 1-click film look or tap “+ My LUT”.',
          'Your custom .cube LUTs are saved permanently in IndexedDB (delete anytime via the trash icon).',
          'Switch to “Pro” for Lift/Gamma/Gain wheels, RGB/Luma Curves, and live Scopes.',
          '“Compare” toggles the Before/After wipe; “Copy to All” matches every video clip.'
        ]
      },
      {
        title: '4. Audio & Gostin Sound Pack (265 SFX)',
        items: [
          'Open “Audio / SFX” on the left for 265 categorized sound effects with instant search.',
          'Click ▶ to preview and “+” to drop the sound onto track A2.',
          'In “Audio” use 1-slider voice cleanup and music Auto-Ducking.',
          '“Pro” unlocks the 4-band parametric EQ, compressor presets, and -14 LUFS loudness.'
        ]
      },
      {
        title: '5. Subtitles & Speech Recognition',
        items: [
          'Titles → “Voice”: pick language (Қазақша / KZ+RU / RU / EN) and free Groq Whisper Large v3, Gemini 2.5 Flash, or Microphone.',
          'Near-100% Kazakh accuracy (Ә Ғ Қ Ң Ө Ұ Ү) with zero CPU load on weak PCs or phones.',
          'Switch “No BG / Box BG / Word BG” and pick from 6 Kazakh-native fonts.',
          'Keep “One style for all subtitles” enabled to update the whole video in 1 click without overlaps.'
        ]
      },
      {
        title: '6. Free AI Edit & 4K Export',
        items: [
          '“AI” tab: 1-click offline recipes, zero-key Free Chat (ChatGPT / Gemini / Claude), or direct free API key.',
          'Set Proxy to “1/8” or “1/4” in the top bar for smooth 4K playback on low-end devices.',
          '“Export” supports up to 4K (16:9 / 9:16), optional local FFmpeg H.264 MP4 conversion, and .rlproj saves.'
        ]
      }
    ]
  }
};

const ICONS = [Layers, Scissors, Palette, AudioLines, Type, Wand2];

export function GuideModal({ onClose }: { onClose: () => void }) {
  const lang = useEditorStore((s) => s.lang);
  const setLang = useEditorStore((s) => s.setLang);
  const c = GUIDE_CONTENT[lang] || GUIDE_CONTENT.ru;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="guide-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={c.title}>
      <div className="guide-modal" onClick={(e) => e.stopPropagation()}>
        <div className="guide-header">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>{c.title}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-dim)', marginTop: 2 }}>{c.subtitle}</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="pill-group">
              {(['kk', 'ru', 'en'] as AppLang[]).map((code) => (
                <button
                  key={code}
                  className={`pill-btn ${lang === code ? 'active' : ''}`}
                  onClick={() => setLang(code)}
                >
                  {LANG_LABELS[code]}
                </button>
              ))}
            </div>
            <button className="btn btn-icon btn-sm" onClick={onClose} title={c.closeLabel} aria-label={c.closeLabel}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="guide-body">
          <div className="guide-grid">
            {c.sections.map((sec, idx) => {
              const Icon = ICONS[idx % ICONS.length];
              return (
                <div key={sec.title} className="guide-card">
                  <div className="guide-card-title">
                    <Icon size={15} color="var(--accent)" />
                    <span>{sec.title}</span>
                  </div>
                  <ul className="guide-list">
                    {sec.items.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <div className="guide-hotkeys">
            <span style={{ fontWeight: 700, color: '#fff', fontSize: 11.5 }}>{c.hotkeysTitle}:</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Space</kbd> Play/Pause</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">B</kbd> Split</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Del</kbd> Delete</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Ctrl+A</kbd> Select All</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Ctrl+C/V</kbd> Copy/Paste</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Ctrl+D</kbd> Duplicate</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Ctrl+Z</kbd> Undo</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">ПКМ</kbd> Меню</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Ctrl+Колесо</kbd> Zoom</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">S</kbd> Snap</span>
            <span className="guide-kbd-item"><kbd className="guide-kbd">Shift+D</kbd> Bypass Color</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
