import { useRef, useState } from 'react';
import { Plus, Sparkles, Upload, Download, Trash2, Copy, Check, Mic, Square, ExternalLink } from 'lucide-react';
import { isAndroidOrCapacitor, saveBlobFile } from '../engine/fileDownload';
import {
  extractAudioWav16k,
  loadSavedSpeechKeys,
  saveSpeechKey,
  transcribeWithGeminiAudio,
  transcribeWithGroqWhisper,
  type SpeechEngineId,
  type SpeechLang
} from '../engine/speechTranscriber';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import {
  KAZAKH_SUBTITLE_FONTS,
  type SubtitleBgMode,
  type TitleAnimation,
  type TitleStyle
} from '../types/project';
import { StudioSlider } from './ui/StudioControls';
import { Viewer } from './Viewer';

const STYLE_PRESETS: Array<{
  id: string;
  label: string;
  sampleBg: string;
  sampleText: string;
  style: Partial<TitleStyle>;
}> = [
  {
    id: 'noBoxGlow',
    label: 'Без подложки Glow',
    sampleBg: 'transparent',
    sampleText: '#facc15',
    style: {
      presetId: 'noBoxGlow',
      fontFamily: "'Montserrat', 'Onest', sans-serif",
      fontWeight: 900,
      fontSize: 66,
      color: '#ffffff',
      highlightColor: '#facc15',
      strokeColor: '#000000',
      strokeWidth: 8,
      bgMode: 'none',
      bgOpacity: 0,
      shadow: true,
      animation: 'reelsHighlight',
      uppercase: true
    }
  },
  {
    id: 'wordPill',
    label: 'Плашка под словом',
    sampleBg: '#facc15',
    sampleText: '#090a0d',
    style: {
      presetId: 'wordPill',
      fontFamily: "'Onest', 'Manrope', sans-serif",
      fontWeight: 800,
      fontSize: 60,
      color: '#ffffff',
      highlightColor: '#facc15',
      strokeColor: '#000000',
      strokeWidth: 4,
      bgMode: 'wordBox',
      bgOpacity: 0,
      borderRadius: 12,
      shadow: true,
      animation: 'reelsHighlight',
      uppercase: true
    }
  },
  {
    id: 'darkBox',
    label: 'С подложкой',
    sampleBg: 'rgba(15,23,42,0.9)',
    sampleText: '#ffffff',
    style: {
      presetId: 'darkBox',
      fontFamily: "'Onest', 'Manrope', sans-serif",
      fontWeight: 700,
      fontSize: 48,
      color: '#ffffff',
      bgColor: '#090a0d',
      bgMode: 'box',
      bgOpacity: 0.72,
      strokeWidth: 0,
      borderRadius: 12,
      shadow: false,
      animation: 'fade',
      uppercase: false
    }
  },
  {
    id: 'cleanWhite',
    label: 'Чистый белый',
    sampleBg: 'transparent',
    sampleText: '#ffffff',
    style: {
      presetId: 'cleanWhite',
      fontFamily: "'Manrope', 'Onest', sans-serif",
      fontWeight: 800,
      fontSize: 56,
      color: '#f8fafc',
      strokeColor: '#000000',
      strokeWidth: 5,
      bgMode: 'none',
      bgOpacity: 0,
      shadow: true,
      animation: 'pop',
      uppercase: false
    }
  },
  {
    id: 'cinemaOswald',
    label: 'Кино Oswald',
    sampleBg: 'transparent',
    sampleText: '#f8fafc',
    style: {
      presetId: 'cinemaOswald',
      fontFamily: "'Oswald', 'Onest', sans-serif",
      fontWeight: 700,
      fontSize: 70,
      color: '#f8fafc',
      strokeColor: '#000000',
      strokeWidth: 4,
      bgMode: 'none',
      bgOpacity: 0,
      shadow: true,
      animation: 'slideUp',
      uppercase: true
    }
  }
];

export function TitlesPage() {
  const assets = useEditorStore((s) => s.assets);
  const clips = useEditorStore((s) => s.clips);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectClip = useEditorStore((s) => s.selectClip);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const addTitleClip = useEditorStore((s) => s.addTitleClip);
  const updateClipTitle = useEditorStore((s) => s.updateClipTitle);
  const updateTitleStyleEverywhere = useEditorStore((s) => s.updateTitleStyleEverywhere);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const trimClip = useEditorStore((s) => s.trimClip);
  const deleteSelectedClip = useEditorStore((s) => s.deleteSelectedClip);
  const clearAllSubtitles = useEditorStore((s) => s.clearAllSubtitles);
  const applyTitleStyleToAll = useEditorStore((s) => s.applyTitleStyleToAll);
  const applyTranscribedSubtitles = useEditorStore((s) => s.applyTranscribedSubtitles);
  const generateSubtitleClips = useEditorStore((s) => s.generateSubtitleClips);
  const importSrtSubtitles = useEditorStore((s) => s.importSrtSubtitles);
  const exportSrtSubtitles = useEditorStore((s) => s.exportSrtSubtitles);
  const showToast = useEditorStore((s) => s.showToast);
  const { t, lang } = useT();

  const [leftTab, setLeftTab] = useState<'list' | 'voice' | 'gen'>('list');
  const [syncAllStyle, setSyncAllStyle] = useState(true);
  const [subText, setSubText] = useState(
    lang === 'kk'
      ? 'Қазақша субтитрлар әдемі көрінеді ә ғ қ ң ө ұ ү'
      : 'Этот редактор поддерживает казахские шрифты: Ә Ғ Қ Ң Ө Ұ Ү'
  );
  const [wordsPerClip, setWordsPerClip] = useState(2);
  const [secPerClip, setSecPerClip] = useState(1.6);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [fitToTimeline, setFitToTimeline] = useState(true);
  const [genBgMode, setGenBgMode] = useState<SubtitleBgMode>('none');
  const srtInputRef = useRef<HTMLInputElement>(null);

  // Voice Speech-to-Subtitles state
  const [speechLang, setSpeechLang] = useState<SpeechLang>('kk');
  const [speechEngine, setSpeechEngine] = useState<SpeechEngineId>('geminiAudio');
  const [savedKeys, setSavedKeys] = useState(() => loadSavedSpeechKeys());
  const [selectedSourceClipId, setSelectedSourceClipId] = useState<string>('');
  const [localVoiceFile, setLocalVoiceFile] = useState<File | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [micTranscript, setMicTranscript] = useState('');
  const micRecRef = useRef<{ stop: () => void } | null>(null);
  const voiceFileRef = useRef<HTMLInputElement>(null);
  const textEditCommittedRef = useRef<string | null>(null);

  const titleClips = clips
    .filter((c) => c.trackId.startsWith('T') && c.titleStyle)
    .sort((a, b) => a.startTime - b.startTime);

  const activeTitle =
    titleClips.find((c) => c.id === selectedClipId) ||
    titleClips.find((c) => currentTime >= c.startTime && currentTime < c.startTime + c.duration) ||
    titleClips[0] ||
    null;

  const activeBgMode: SubtitleBgMode = activeTitle?.titleStyle
    ? activeTitle.titleStyle.bgMode ?? (activeTitle.titleStyle.bgOpacity > 0.01 ? 'box' : 'none')
    : 'box';

  const activePresetId = activeTitle?.titleStyle?.presetId || '';

  const applyStylePatch = (patch: Partial<TitleStyle>, toastLabel?: string, commit = true) => {
    if (!activeTitle) return;
    updateTitleStyleEverywhere(activeTitle.id, patch, syncAllStyle, toastLabel, commit);
  };

  const handleSelectFont = (family: string, weight: number, label: string) => {
    if (!activeTitle) return;
    if (document.fonts && document.fonts.load) {
      document.fonts.load(`${weight} 48px ${family}`).catch(() => {});
    }
    applyStylePatch({ fontFamily: family, fontWeight: weight }, label);
  };

  const handleSetBgMode = (bgMode: SubtitleBgMode) => {
    if (!activeTitle) return;
    if (bgMode === 'none') {
      applyStylePatch(
        { bgMode: 'none', bgOpacity: 0, strokeWidth: Math.max(4, activeTitle.titleStyle?.strokeWidth || 6), shadow: true },
        lang === 'kk' ? 'Фонсыз' : 'Без подложки'
      );
    } else if (bgMode === 'box') {
      applyStylePatch(
        { bgMode: 'box', bgOpacity: Math.max(0.6, activeTitle.titleStyle?.bgOpacity || 0.7), strokeWidth: 0 },
        lang === 'kk' ? 'Плашкамен' : 'Подложка'
      );
    } else {
      applyStylePatch(
        { bgMode: 'wordBox', animation: 'reelsHighlight', bgOpacity: 0, strokeWidth: 4, shadow: true },
        lang === 'kk' ? 'Сөз астында' : 'Плашка под словом'
      );
    }
  };

  const handleExportSrt = async () => {
    const srt = exportSrtSubtitles();
    if (!srt.trim()) {
      showToast(lang === 'kk' ? 'Субтитр жоқ' : 'Нет субтитров для экспорта');
      return;
    }
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    try {
      const mode = await saveBlobFile(blob, 'subtitles.srt', 'text/plain');
      showToast(mode === 'capacitor' ? `${t('savedToDocs')} subtitles.srt` : 'Файл subtitles.srt скачан');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка сохранения .srt');
    }
  };

  const handleSrtUpload = async (file?: File) => {
    if (!file) return;
    const count = importSrtSubtitles(await file.text());
    if (count === 0) showToast('Не удалось распознать таймкоды в .srt файле');
  };

  const mediaClipsForVoice = clips.filter((c) => {
    if (!c.assetId) return false;
    const asset = assets.find((a) => a.id === c.assetId);
    return asset && (asset.kind === 'video' || asset.kind === 'audio');
  });

  const handleRunTranscribe = async () => {
    setVoiceError(null);
    setVoiceBusy(true);
    try {
      let source: string | File | null = localVoiceFile;
      let inPoint = 0;
      let dur: number | undefined;
      let offsetSec = 0;

      if (!source) {
        const picked =
          mediaClipsForVoice.find((c) => c.id === selectedSourceClipId) ||
          mediaClipsForVoice[0];
        if (!picked || !picked.assetId) {
          throw new Error('Загрузите видео/аудио с голосом или нажмите «Выбрать файл с устройства».');
        }
        const asset = assets.find((a) => a.id === picked.assetId);
        if (!asset) throw new Error('Файл клипа не найден.');
        source = asset.url;
        inPoint = picked.inPoint;
        dur = picked.duration * picked.speed;
        offsetSec = picked.startTime;
      }

      setVoiceStatus('1/2 Извлекаем лёгкий звук (16 кГц)...');
      const wavBlob = await extractAudioWav16k(source, inPoint, dur);

      setVoiceStatus(
        speechEngine === 'groqWhisper'
          ? '2/2 Whisper Large v3 распознаёт речь...'
          : '2/2 Gemini Flash распознаёт речь...'
      );

      const cues =
        speechEngine === 'groqWhisper'
          ? await transcribeWithGroqWhisper(wavBlob, savedKeys.groq, speechLang, wordsPerClip)
          : await transcribeWithGeminiAudio(wavBlob, savedKeys.gemini, speechLang, wordsPerClip);

      applyTranscribedSubtitles(cues, { replaceExisting, bgMode: genBgMode, offsetSec });
      setLeftTab('list');
      setVoiceStatus('');
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Ошибка распознавания');
      setVoiceStatus('');
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleToggleMic = () => {
    if (micActive && micRecRef.current) {
      micRecRef.current.stop();
      setMicActive(false);
      return;
    }
    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError('Живая диктовка поддерживается в Chrome / Edge / Safari.');
      return;
    }
    setVoiceError(null);
    const rec = new SR() as {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
      onerror: ((ev: { error: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.lang =
      speechLang === 'kk'
        ? 'kk-KZ'
        : speechLang === 'uz' || speechLang === 'uz_cyrl'
        ? 'uz-UZ'
        : speechLang === 'en'
        ? 'en-US'
        : 'ru-RU';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let full = '';
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0].transcript + ' ';
      }
      setMicTranscript(full.trim());
    };
    rec.onerror = (ev) => {
      setVoiceError(`Микрофон: ${ev.error}`);
      setMicActive(false);
    };
    rec.onend = () => setMicActive(false);
    micRecRef.current = rec;
    setMicActive(true);
    rec.start();
  };

  const lblList = lang === 'kk' ? 'Тізім' : lang === 'en' ? 'Cues' : 'Список';
  const lblVoice = lang === 'kk' ? 'Дауыс' : lang === 'en' ? 'Voice' : 'Голос';
  const lblGen = lang === 'kk' ? 'Мәтін' : lang === 'en' ? 'Text' : 'Текст';
  const lblApplyAll = lang === 'kk' ? 'Бәріне' : lang === 'en' ? 'Apply all' : 'Ко всем';
  const lblBgNone = lang === 'kk' ? 'Фонсыз' : lang === 'en' ? 'No BG' : 'Без подложки';
  const lblBgBox = lang === 'kk' ? 'Плашкамен' : lang === 'en' ? 'Box BG' : 'Подложка';
  const lblBgWord = lang === 'kk' ? 'Сөз астында' : lang === 'en' ? 'Word BG' : 'Под словом';

  return (
    <div className="titles-page">
      {/* LEFT PANEL: Cue List + Voice Auto-Subtitles + Text Splitter */}
      <aside className="panel">
        <div className="panel-header" style={{ padding: '6px 8px' }}>
          <div className="pill-group" style={{ width: '100%' }}>
            <button className={`pill-btn ${leftTab === 'list' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setLeftTab('list')}>
              {lblList} ({titleClips.length})
            </button>
            <button className={`pill-btn accent-active ${leftTab === 'voice' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 3 }} onClick={() => setLeftTab('voice')}>
              <Mic size={11} /> {lblVoice}
            </button>
            <button className={`pill-btn ${leftTab === 'gen' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setLeftTab('gen')}>
              {lblGen}
            </button>
          </div>
        </div>

        {leftTab === 'list' ? (
          <div className="panel-scroll" style={{ padding: 10 }}>
            <div style={{ display: 'flex', gap: 5, marginBottom: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-accent btn-sm" style={{ flex: 1 }} onClick={() => addTitleClip()}>
                <Plus size={12} /> {lang === 'kk' ? 'Титір' : lang === 'en' ? 'Add' : 'Титр'}
              </button>
              <button className="btn btn-sm" onClick={() => srtInputRef.current?.click()} title="Импорт .SRT">
                <Upload size={11} /> .SRT
              </button>
              <button className="btn btn-sm" onClick={handleExportSrt} title="Скачать .SRT">
                <Download size={11} />
              </button>
              <button
                className="btn btn-sm btn-danger"
                onClick={clearAllSubtitles}
                disabled={titleClips.length === 0}
                title={t('deleteAllSubtitles')}
              >
                <Trash2 size={11} />
              </button>
              <input ref={srtInputRef} type="file" accept={isAndroidOrCapacitor() ? undefined : '.srt,.vtt'} style={{ display: 'none' }} onChange={(e) => { handleSrtUpload(e.target.files?.[0]); e.target.value = ''; }} />
            </div>

            <div style={{ fontSize: 10.5, color: 'var(--emerald)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Check size={12} /> {lang === 'kk' ? 'Қабаттасу жоқ — таза ретпен тұрады' : 'Без наложений — клипы встают строго по очереди'}
            </div>

            {titleClips.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 12, textAlign: 'center', padding: '18px 8px' }}>
                {lang === 'kk' ? 'Субтитр жоқ.' : 'Субтитров пока нет. Нажмите «+ Титр» или откройте «Генератор».'}
              </div>
            ) : (
              titleClips.map((c) => {
                const isSel = activeTitle?.id === c.id;
                return (
                  <div
                    key={c.id}
                    className={`sub-cue-row ${isSel ? 'active' : ''}`}
                    onClick={() => {
                      selectClip(c.id);
                      setCurrentTime(c.startTime + 0.05);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: isSel ? 'var(--accent-hover)' : 'var(--text-muted)' }}>
                        {c.startTime.toFixed(1)}s — {(c.startTime + c.duration).toFixed(1)}s
                      </span>
                      <div style={{ display: 'flex', gap: 3 }}>
                        <button className="st-kf-btn" title="-0.2s" onClick={(e) => { e.stopPropagation(); trimClip(c.id, 'right', -0.2, true); }} style={{ width: 'auto', fontSize: 10, fontFamily: 'var(--font-mono)' }}>-0.2</button>
                        <button className="st-kf-btn" title="+0.2s" onClick={(e) => { e.stopPropagation(); trimClip(c.id, 'right', 0.2, true); }} style={{ width: 'auto', fontSize: 10, fontFamily: 'var(--font-mono)' }}>+0.2</button>
                        <button
                          className="st-kf-btn"
                          title="Удалить"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectClip(c.id);
                            deleteSelectedClip();
                          }}
                        >
                          <Trash2 size={11} color="#ef4444" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      className="st-input"
                      value={c.titleStyle?.text || ''}
                      onChange={(e) => {
                        const shouldCommit = textEditCommittedRef.current !== c.id;
                        if (shouldCommit) textEditCommittedRef.current = c.id;
                        updateClipTitle(c.id, { text: e.target.value }, shouldCommit);
                      }}
                      onBlur={() => {
                        textEditCommittedRef.current = null;
                      }}
                      onClick={(e) => e.stopPropagation()}
                      style={{ padding: '5px 7px', fontSize: 12, fontFamily: c.titleStyle?.fontFamily }}
                    />
                  </div>
                );
              })
            )}
          </div>
        ) : leftTab === 'voice' ? (
          <div className="panel-scroll" style={{ padding: 10 }}>
            <div className="card" style={{ padding: '9px 10px', marginBottom: 10, borderColor: 'rgba(56,189,248,0.35)', background: 'rgba(56,189,248,0.06)' }}>
              <div style={{ fontWeight: 700, fontSize: 12, color: '#e0f2fe', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Mic size={13} color="var(--cyan)" /> Авто-субтитры из голоса
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-dim)', marginTop: 2, lineHeight: 1.4 }}>
                Точность казахского, узбекского и русского, 100% бесплатно и 0% нагрузки на ПК/телефон.
              </div>
            </div>

            {/* Speech Language */}
            <div style={{ marginBottom: 9 }}>
              <div className="st-slider-label" style={{ marginBottom: 4 }}>Язык речи</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {([
                  { id: 'kk', label: 'Қазақша' },
                  { id: 'uz', label: "O'zb (Lat)" },
                  { id: 'uz_cyrl', label: 'Ўзб (Кир)' },
                  { id: 'auto', label: 'Авто' },
                  { id: 'ru', label: 'РУС' },
                  { id: 'en', label: 'EN' }
                ] as Array<{ id: SpeechLang; label: string }>).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className={`trans-card ${speechLang === l.id ? 'active' : ''}`}
                    style={{ padding: '5px 4px', fontSize: 10.5, fontWeight: 700, textAlign: 'center' }}
                    onClick={() => setSpeechLang(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Engine Selector */}
            <div style={{ marginBottom: 9 }}>
              <div className="st-slider-label" style={{ marginBottom: 4 }}>Движок (бесплатно)</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <button
                  className={`trans-card ${speechEngine === 'geminiAudio' ? 'active' : ''}`}
                  style={{ textAlign: 'left', padding: '7px 9px' }}
                  onClick={() => setSpeechEngine('geminiAudio')}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>Gemini Flash Audio (Топ: KZ / UZ / RU)</div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>Автоподбор актуальной модели · без 404 · лучше всех для KZ и UZ</div>
                </button>
                <button
                  className={`trans-card ${speechEngine === 'groqWhisper' ? 'active' : ''}`}
                  style={{ textAlign: 'left', padding: '7px 9px' }}
                  onClick={() => setSpeechEngine('groqWhisper')}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>Groq Whisper Large v3 (полная)</div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>32-слойная модель · таймкоды до слова</div>
                </button>
                <button
                  className={`trans-card ${speechEngine === 'microphone' ? 'active' : ''}`}
                  style={{ textAlign: 'left', padding: '7px 9px' }}
                  onClick={() => setSpeechEngine('microphone')}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>Микрофон (без ключа)</div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>Живая диктовка прямо в браузере (kk-KZ / uz-UZ / ru-RU)</div>
                </button>
              </div>
            </div>

            {speechEngine === 'microphone' ? (
              <div className="card" style={{ padding: 10 }}>
                <button
                  className={`btn ${micActive ? 'btn-danger' : 'btn-accent'}`}
                  style={{ width: '100%', marginBottom: 8 }}
                  onClick={handleToggleMic}
                >
                  {micActive ? <Square size={12} fill="currentColor" /> : <Mic size={13} />}
                  {micActive ? 'Остановить запись' : 'Начать диктовку'}
                </button>
                <textarea
                  rows={3}
                  className="st-textarea"
                  value={micTranscript}
                  onChange={(e) => setMicTranscript(e.target.value)}
                  placeholder="Наговорите текст — он появится здесь..."
                  style={{ marginBottom: 8 }}
                />
                <button
                  className="btn btn-ai"
                  style={{ width: '100%' }}
                  disabled={!micTranscript.trim()}
                  onClick={() => {
                    generateSubtitleClips(micTranscript, wordsPerClip, secPerClip, {
                      replaceExisting,
                      fitToTimeline: true,
                      bgMode: genBgMode
                    });
                    setMicTranscript('');
                    setLeftTab('list');
                  }}
                >
                  Создать субтитры на T1
                </button>
              </div>
            ) : (
              <>
                {/* API Key */}
                <div style={{ marginBottom: 9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span className="st-slider-label">
                      {speechEngine === 'groqWhisper' ? 'Бесплатный ключ Groq' : 'Ключ Google AI Studio'}
                    </span>
                    <a
                      href={speechEngine === 'groqWhisper' ? 'https://console.groq.com/keys' : 'https://aistudio.google.com/app/apikey'}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 10, color: 'var(--cyan)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                    >
                      Взять бесплатно <ExternalLink size={9} />
                    </a>
                  </div>
                  <input
                    type="password"
                    className="st-input"
                    placeholder={speechEngine === 'groqWhisper' ? 'gsk_...' : 'AIza...'}
                    value={speechEngine === 'groqWhisper' ? savedKeys.groq : savedKeys.gemini}
                    onChange={(e) => {
                      const val = e.target.value;
                      const k = speechEngine === 'groqWhisper' ? 'groq' : 'gemini';
                      setSavedKeys((prev) => ({ ...prev, [k]: val }));
                      saveSpeechKey(k, val);
                    }}
                  />
                </div>

                {/* Source selector */}
                <div style={{ marginBottom: 9 }}>
                  <div className="st-slider-label" style={{ marginBottom: 4 }}>Откуда взять голос</div>
                  <select
                    className="st-select"
                    value={localVoiceFile ? '__file__' : selectedSourceClipId || mediaClipsForVoice[0]?.id || ''}
                    onChange={(e) => {
                      setLocalVoiceFile(null);
                      setSelectedSourceClipId(e.target.value);
                    }}
                    style={{ marginBottom: 5, fontSize: 11.5 }}
                  >
                    {mediaClipsForVoice.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.trackId} · {c.name} ({c.duration.toFixed(1)}s)
                      </option>
                    ))}
                    {localVoiceFile && (
                      <option value="__file__">Файл: {localVoiceFile.name}</option>
                    )}
                  </select>
                  <button className="btn btn-sm" style={{ width: '100%' }} onClick={() => voiceFileRef.current?.click()}>
                    <Upload size={11} /> {localVoiceFile ? `Выбран: ${localVoiceFile.name}` : 'Выбрать видео/аудио с устройства'}
                  </button>
                  <input
                    ref={voiceFileRef}
                    type="file"
                    accept="video/*,audio/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setLocalVoiceFile(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                {/* Chunking + BG Mode */}
                <div style={{ marginBottom: 8 }}>
                  <div className="pill-group" style={{ width: '100%', marginBottom: 6 }}>
                    {[
                      { v: 2, label: '2 слова' },
                      { v: 3, label: '3 слова' },
                      { v: 0, label: 'Фразами' }
                    ].map((opt) => (
                      <button key={opt.v} className={`pill-btn ${wordsPerClip === opt.v ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setWordsPerClip(opt.v)}>
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="pill-group" style={{ width: '100%', marginBottom: 6 }}>
                    <button className={`pill-btn ${genBgMode === 'none' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('none')}>{lblBgNone}</button>
                    <button className={`pill-btn ${genBgMode === 'box' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('box')}>{lblBgBox}</button>
                    <button className={`pill-btn ${genBgMode === 'wordBox' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('wordBox')}>{lblBgWord}</button>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-dim)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting(e.target.checked)} />
                    Заменить старые субтитры на T1
                  </label>
                </div>

                <button className="btn btn-accent" style={{ width: '100%' }} disabled={voiceBusy} onClick={handleRunTranscribe}>
                  <Mic size={13} /> {voiceBusy ? voiceStatus || 'Распознавание...' : 'Распознать речь → T1'}
                </button>
              </>
            )}

            {voiceError && (
              <div style={{ marginTop: 9, padding: 8, borderRadius: 7, background: 'rgba(239,68,68,0.16)', border: '1px solid var(--red)', color: '#fecaca', fontSize: 11, lineHeight: 1.4 }}>
                {voiceError}
              </div>
            )}
          </div>
        ) : (
          <div className="panel-scroll" style={{ padding: 10 }}>
            <div className="ctrl-section-title">
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Sparkles size={12} color="var(--yellow)" /> {lang === 'kk' ? 'Мәтінді субтитрге бөлу' : 'Умная нарезка субтитров'}
              </span>
            </div>
            <textarea rows={4} className="st-textarea" value={subText} onChange={(e) => setSubText(e.target.value)} style={{ marginBottom: 8 }} />

            <div style={{ marginBottom: 8 }}>
              <div className="st-slider-label" style={{ marginBottom: 4 }}>{lang === 'kk' ? 'Бөлу тәсілі' : 'Как разбивать'}</div>
              <div className="pill-group" style={{ width: '100%' }}>
                {[
                  { v: 2, label: '2 слова' },
                  { v: 3, label: '3 слова' },
                  { v: 0, label: 'По строкам' }
                ].map((opt) => (
                  <button key={opt.v} className={`pill-btn ${wordsPerClip === opt.v ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setWordsPerClip(opt.v)}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: 8 }}>
              <div className="st-slider-label" style={{ marginBottom: 4 }}>{lang === 'kk' ? 'Фон стилі' : 'Стиль фона'}</div>
              <div className="pill-group" style={{ width: '100%' }}>
                <button className={`pill-btn ${genBgMode === 'none' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('none')}>{lblBgNone}</button>
                <button className={`pill-btn ${genBgMode === 'box' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('box')}>{lblBgBox}</button>
                <button className={`pill-btn ${genBgMode === 'wordBox' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setGenBgMode('wordBox')}>{lblBgWord}</button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10, fontSize: 11.5, color: 'var(--text-dim)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting(e.target.checked)} />
                {lang === 'kk' ? 'Ескі субтитрлерді ауыстыру' : 'Заменить старые субтитры'}
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={fitToTimeline} onChange={(e) => setFitToTimeline(e.target.checked)} />
                {lang === 'kk' ? 'Барлық видеоға тең бөлу' : 'Растянуть ровно на всё видео'}
              </label>
            </div>

            {!fitToTimeline && (
              <StudioSlider label="Длительность (с)" value={secPerClip} min={0.6} max={5} step={0.1} defaultValue={1.6} format={(v) => `${v.toFixed(1)}s`} onChange={setSecPerClip} recordHistory={false} />
            )}

            <button
              className="btn btn-accent"
              style={{ width: '100%' }}
              onClick={() => {
                generateSubtitleClips(subText, wordsPerClip, secPerClip, {
                  replaceExisting,
                  fitToTimeline,
                  bgMode: genBgMode
                });
                setLeftTab('list');
              }}
            >
              <Sparkles size={13} /> {lang === 'kk' ? 'Субтитр жасау' : 'Создать субтитры'}
            </button>
          </div>
        )}
      </aside>

      {/* CENTER: Live Viewer */}
      <Viewer />

      {/* RIGHT PANEL: Unmistakable 1-Click Style Picker */}
      <aside className="panel">
        <div className="panel-header">
          <span>{lang === 'kk' ? 'Стиль және қаріп' : 'Стиль и шрифты'}</span>
          {activeTitle && (
            <button
              className="btn btn-sm btn-ai"
              onClick={() => applyTitleStyleToAll(activeTitle.id)}
              title="Применить этот стиль ко всем субтитрам"
            >
              <Copy size={11} /> {lblApplyAll}
            </button>
          )}
        </div>

        <div className="panel-scroll" style={{ padding: 11 }}>
          {!activeTitle || !activeTitle.titleStyle ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Выберите или создайте титр слева.</div>
          ) : (
            <>
              {/* Default-ON Sync Toggle so 1 click updates the whole video uniformly */}
              <label
                className="card"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  marginBottom: 11,
                  cursor: 'pointer',
                  borderColor: syncAllStyle ? 'rgba(249,115,22,0.5)' : 'var(--border)'
                }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 700, color: syncAllStyle ? '#fdba74' : 'var(--text-dim)' }}>
                  {lang === 'kk' ? 'Барлық субтитрге бір стиль' : 'Один стиль для всех субтитров'}
                </span>
                <input
                  type="checkbox"
                  checked={syncAllStyle}
                  onChange={(e) => setSyncAllStyle(e.target.checked)}
                />
              </label>

              {/* 1-Click Visual Style Presets with Clear Orange Border + ✓ Badge */}
              <div className="ctrl-section">
                <div className="ctrl-section-title">
                  <span>{lang === 'kk' ? 'Стильді 1 басумен таңдаңыз' : 'Выберите стиль (1 клик)'}</span>
                </div>
                <div className="style-preset-grid">
                  {STYLE_PRESETS.map((p) => {
                    const isSelected = activePresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`style-preset-card ${isSelected ? 'active' : ''}`}
                        onClick={() => applyStylePatch({ ...p.style, presetId: p.id }, p.label)}
                      >
                        {isSelected && (
                          <span className="style-check-badge" aria-label="Выбран">
                            <Check size={10} strokeWidth={3.5} />
                          </span>
                        )}
                        <span
                          className="style-sample-pill"
                          style={{
                            fontFamily: p.style.fontFamily,
                            fontWeight: p.style.fontWeight,
                            background: p.sampleBg,
                            color: p.sampleText,
                            textShadow: p.sampleBg === 'transparent' ? '0 1px 4px #000' : 'none'
                          }}
                        >
                          АБВ ӘҒҚ
                        </span>
                        <span className="style-preset-name">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 1-Click Background Switch */}
              <div className="ctrl-section">
                <div className="ctrl-section-title"><span>{lang === 'kk' ? 'Артқы плашка' : 'Подложка'}</span></div>
                <div className="pill-group" style={{ width: '100%' }}>
                  <button className={`pill-btn accent-active ${activeBgMode === 'none' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => handleSetBgMode('none')}>
                    {lblBgNone}
                  </button>
                  <button className={`pill-btn accent-active ${activeBgMode === 'box' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => handleSetBgMode('box')}>
                    {lblBgBox}
                  </button>
                  <button className={`pill-btn accent-active ${activeBgMode === 'wordBox' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => handleSetBgMode('wordBox')}>
                    {lblBgWord}
                  </button>
                </div>
              </div>

              {/* 6 Kazakh-Native Font Gallery */}
              <div className="ctrl-section">
                <div className="ctrl-section-title">
                  <span>{lang === 'kk' ? 'Қазақша қаріптер (ӘҒҚҢӨҰҮ)' : 'Шрифты (ҚАЗ / РУС / ENG)'}</span>
                </div>
                <div className="font-gallery-grid">
                  {KAZAKH_SUBTITLE_FONTS.map((f) => {
                    const primaryFont = activeTitle.titleStyle!.fontFamily.split(',')[0] || '';
                    const isActive = primaryFont.includes(f.label);
                    return (
                      <button
                        key={f.id}
                        className={`font-card ${isActive ? 'active' : ''}`}
                        onClick={() => handleSelectFont(f.family, f.weight, f.label)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                          <span style={{ fontFamily: f.family, fontWeight: f.weight, fontSize: 13.5, color: '#fff' }}>
                            {f.label}
                          </span>
                          {isActive && <Check size={12} color="#f97316" strokeWidth={3} />}
                        </div>
                        <div style={{ fontFamily: f.family, fontWeight: f.weight, fontSize: 10, color: isActive ? '#fdba74' : 'var(--text-muted)' }}>
                          ӘҒҚҢӨҰҮ · {f.tag}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Position + Size / Stroke / BG */}
              <div className="ctrl-section" style={{ borderBottom: 'none' }}>
                <div className="ctrl-section-title"><span>{lang === 'kk' ? 'Орны мен баптау' : 'Позиция и тонкая настройка'}</span></div>
                <div className="pill-group" style={{ width: '100%', marginBottom: 10 }}>
                  <button className={`pill-btn ${activeTitle.transform.y < -0.3 ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => updateClipTransform(activeTitle.id, { y: -0.62 }, true)}>Сверху</button>
                  <button className={`pill-btn ${Math.abs(activeTitle.transform.y) <= 0.25 ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => updateClipTransform(activeTitle.id, { y: 0 }, true)}>Центр</button>
                  <button className={`pill-btn ${activeTitle.transform.y > 0.3 ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => updateClipTransform(activeTitle.id, { y: 0.56 }, true)}>Низ Reels</button>
                </div>

                <select
                  className="st-select"
                  value={activeTitle.titleStyle.animation}
                  onChange={(e) => applyStylePatch({ animation: e.target.value as TitleAnimation })}
                  style={{ marginBottom: 10 }}
                >
                  <option value="reelsHighlight">Подсветка активного слова</option>
                  <option value="pop">Pop Bounce</option>
                  <option value="slideUp">Slide Up</option>
                  <option value="fade">Плавное (Fade)</option>
                  <option value="typewriter">Печатная машинка</option>
                  <option value="none">Без анимации</option>
                </select>

                <StudioSlider label="Размер" value={activeTitle.titleStyle.fontSize} min={24} max={120} step={1} defaultValue={60} format={(v) => `${Math.round(v)}px`} onChange={(v) => applyStylePatch({ fontSize: Math.round(v) }, undefined, false)} />
                <StudioSlider label="Обводка" value={activeTitle.titleStyle.strokeWidth} min={0} max={14} step={1} defaultValue={4} format={(v) => `${Math.round(v)}px`} onChange={(v) => applyStylePatch({ strokeWidth: Math.round(v) }, undefined, false)} />
                {activeBgMode === 'box' && (
                  <>
                    <StudioSlider label="Плотность подложки" value={activeTitle.titleStyle.bgOpacity} min={0.1} max={1} step={0.05} defaultValue={0.68} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => applyStylePatch({ bgOpacity: v }, undefined, false)} />
                    <StudioSlider label="Скругление" value={activeTitle.titleStyle.borderRadius} min={0} max={36} step={1} defaultValue={14} format={(v) => `${Math.round(v)}px`} onChange={(v) => applyStylePatch({ borderRadius: Math.round(v) }, undefined, false)} />
                  </>
                )}

                <div style={{ display: 'flex', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 11, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    Текст <input type="color" value={activeTitle.titleStyle.color} onChange={(e) => applyStylePatch({ color: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    Акцент <input type="color" value={activeTitle.titleStyle.highlightColor} onChange={(e) => applyStylePatch({ highlightColor: e.target.value })} />
                  </label>
                  {activeBgMode === 'box' && (
                    <label style={{ fontSize: 11, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 5 }}>
                      Подложка <input type="color" value={activeTitle.titleStyle.bgColor} onChange={(e) => applyStylePatch({ bgColor: e.target.value })} />
                    </label>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                  <button className={`btn btn-sm ${activeTitle.titleStyle.uppercase ? 'btn-active' : ''}`} onClick={() => applyStylePatch({ uppercase: !activeTitle.titleStyle!.uppercase })}>
                    CAPS
                  </button>
                  <button className={`btn btn-sm ${activeTitle.titleStyle.shadow ? 'btn-active' : ''}`} onClick={() => applyStylePatch({ shadow: !activeTitle.titleStyle!.shadow })}>
                    Тень
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
