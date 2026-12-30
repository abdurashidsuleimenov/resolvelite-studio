import { create } from 'zustand';
import { DEFAULT_FREE_MODELS, type AiEditPlan } from '../engine/aiEditor';
import { tr, type AppLang } from '../i18n/translations';
import { createBuiltinLuts } from '../engine/cubeLutParser';
import { deleteCustomLutFromDb, loadCustomLutsFromDb, saveCustomLutToDb } from '../engine/lutStorage';
import { generateDemoMusicWav, mediaManager } from '../engine/mediaManager';
import {
  clearAppCacheStorage,
  getAllMediaRecordsFromDb,
  loadProjectFromDb,
  pruneUnusedMediaRecords,
  requestStoredHandlePermission,
  saveMediaBlobToDb,
  saveMediaHandleToDb,
  saveProjectToDb,
  type FileSystemFileHandleLike
} from '../engine/projectStorage';
import type { TranscribedCue } from '../engine/speechTranscriber';
import {
  buildDecorWaveform,
  getOrGenerateSfx,
  loadGostinSoundPack,
  pickGostinSfxForType,
  SFX_CATALOG,
  type GostinSfxItem
} from '../engine/sfxGenerator';
import { detectNonSilentRanges } from '../engine/silenceDetector';
import {
  COLOR_PRESET_DEFS,
  createDefaultAudioClip,
  createDefaultChromaKey,
  createDefaultClipAnimation,
  createDefaultColorGrade,
  createDefaultTitleStyle,
  createDefaultTracks,
  createDefaultTransform,
  createDefaultTrackAudio,
  detectAspectPreset,
  uid,
  type AiProviderConfig,
  type AspectPreset,
  type ChromaKeyConfig,
  type ClipAnimationConfig,
  type ColorGrade,
  type ColorPresetId,
  type LutDefinition,
  type MediaAsset,
  type ProjectSnapshot,
  type ProxyScale,
  type ScopeMode,
  type SfxPresetId,
  type SubtitleBgMode,
  type TimelineClip,
  type TitleStyle,
  type TrackAudioSettings,
  type TrackId,
  type TrackState,
  type TransformState,
  type TransitionConfig,
  type TransitionType,
  type UiMode,
  type WorkspacePage
} from '../types/project';

const AUTOSAVE_KEY = 'resolvelite_studio_autosave_v2';
const AI_CFG_KEY = 'resolvelite_ai_cfg_v2';
const LANG_KEY = 'resolvelite_lang_v1';
const MAX_HISTORY = 40;

interface HistoryEntry {
  snap: ProjectSnapshot;
  assets: MediaAsset[];
}

function loadLang(): AppLang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'kk' || v === 'ru' || v === 'en') return v;
  } catch {
    // ignore
  }
  return 'ru';
}

function loadAiConfig(): AiProviderConfig {
  try {
    const raw = localStorage.getItem(AI_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AiProviderConfig;
      if (parsed.provider === 'gemini' && (parsed.model === 'gemini-2.5-flash' || parsed.model === 'gemini-2.0-flash')) {
        parsed.model = DEFAULT_FREE_MODELS.gemini;
      }
      return parsed;
    }
  } catch {
    // ignore
  }
  return { provider: 'copyPaste', apiKey: '', model: DEFAULT_FREE_MODELS.gemini };
}

function parseSrtTime(t: string): number {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + parseInt(m[4], 10) / 1000;
}

/**
 * Guarantees subtitle clips on each T* track never overlap each other.
 */
function preventTitleOverlaps(clips: TimelineClip[]): TimelineClip[] {
  const nonTitles = clips.filter((c) => !c.trackId.startsWith('T'));
  const titleTracks = new Map<string, TimelineClip[]>();
  for (const c of clips) {
    if (!c.trackId.startsWith('T')) continue;
    const arr = titleTracks.get(c.trackId) || [];
    arr.push(c);
    titleTracks.set(c.trackId, arr);
  }
  const normalizedTitles: TimelineClip[] = [];
  titleTracks.forEach((arr) => {
    const sorted = [...arr].sort((a, b) => a.startTime - b.startTime);
    let cursor = 0;
    for (const c of sorted) {
      const start = Math.max(cursor, c.startTime);
      normalizedTitles.push(start !== c.startTime ? { ...c, startTime: start } : c);
      cursor = start + c.duration + 0.02;
    }
  });
  return [...nonTitles, ...normalizedTitles];
}

interface EditorStore {
  projectName: string;
  lang: AppLang;
  aspectPreset: AspectPreset;
  proxyScale: ProxyScale;
  activePage: WorkspacePage;
  uiMode: UiMode;
  showSafeZone: boolean;
  rippleEdit: boolean;
  autoDucking: boolean;
  toastMessage: string | null;

  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  timelineZoom: number;
  snapEnabled: boolean;
  compareMode: boolean;
  splitPos: number;
  globalBypassColor: boolean;
  scopeMode: ScopeMode;
  masterVolumeDb: number;

  aiConfig: AiProviderConfig;
  lastAiSummary: string | null;

  assets: MediaAsset[];
  tracks: Record<TrackId, TrackState>;
  trackOrder: TrackId[];
  clips: TimelineClip[];
  selectedClipId: string | null;
  selectedClipIds: string[];
  selectedAssetIds: string[];
  activeFocus: 'timeline' | 'media';
  clipboardClips: TimelineClip[];
  selectedTrackId: TrackId;
  luts: LutDefinition[];
  gostinSfx: GostinSfxItem[];
  gostinCategories: Array<{ name: string; count: number }>;

  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];

  saveStatus: 'saved' | 'saving' | 'error';
  projectHydrated: boolean;
  activeSnapTime: number | null;

  previewCanvas: HTMLCanvasElement | null;
  setPreviewCanvas: (canvas: HTMLCanvasElement | null) => void;
  setActiveSnapTime: (t: number | null) => void;

  showToast: (msg: string) => void;
  setLang: (lang: AppLang) => void;
  setUiMode: (mode: UiMode) => void;
  setRippleEdit: (v: boolean) => void;
  setAutoDucking: (v: boolean) => void;
  setAiConfig: (patch: Partial<AiProviderConfig>) => void;

  setProjectName: (name: string) => void;
  setAspectPreset: (preset: AspectPreset) => void;
  setProxyScale: (scale: ProxyScale) => void;
  setActivePage: (page: WorkspacePage) => void;
  setShowSafeZone: (v: boolean) => void;
  setCurrentTime: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setIsLooping: (loop: boolean) => void;
  setTimelineZoom: (z: number) => void;
  setSnapEnabled: (s: boolean) => void;
  setCompareMode: (c: boolean) => void;
  setSplitPos: (p: number) => void;
  setGlobalBypassColor: (b: boolean) => void;
  setScopeMode: (m: ScopeMode) => void;
  setMasterVolumeDb: (db: number) => void;

  setActiveFocus: (focus: 'timeline' | 'media') => void;
  selectClip: (id: string | null) => void;
  selectClips: (ids: string[]) => void;
  toggleClipSelection: (id: string) => void;
  selectAllClips: () => void;
  selectAsset: (id: string | null) => void;
  selectAssets: (ids: string[]) => void;
  toggleAssetSelection: (id: string) => void;
  selectAllAssets: () => void;
  selectTrack: (id: TrackId) => void;

  addMediaAsset: (asset: MediaAsset) => void;
  removeMediaAsset: (id: string) => void;
  removeMediaAssets: (ids: string[]) => void;
  addSelectedAssetsToTimeline: () => void;
  registerCustomLut: (lut: LutDefinition) => void;
  removeCustomLut: (id: string) => void;
  hydrateCustomLuts: () => Promise<void>;

  addClipFromAsset: (assetId: string, preferredTrack?: TrackId | 'overlay', explicitStartTime?: number) => void;
  addTrack: (kind: 'video' | 'audio' | 'title', skipHistory?: boolean) => TrackId;
  removeTrack: (trackId: TrackId) => void;
  applyTransitionToAllCuts: (trackId: TrackId, type: TransitionType, duration: number) => void;
  addSfxClip: (sfxId: SfxPresetId, startTime?: number) => void;
  addGostinSfxClip: (item: GostinSfxItem, startTime?: number) => void;
  hydrateGostinSfx: () => Promise<void>;
  addTitleClip: (style?: Partial<TitleStyle>, duration?: number) => void;
  generateSubtitleClips: (
    rawText: string,
    wordsPerClip: number,
    secPerClip: number,
    options?: { replaceExisting?: boolean; fitToTimeline?: boolean; bgMode?: SubtitleBgMode }
  ) => void;
  applyTitleStyleToAll: (sourceClipId: string) => void;
  applyTranscribedSubtitles: (
    cues: TranscribedCue[],
    options: { replaceExisting: boolean; bgMode: SubtitleBgMode; offsetSec?: number }
  ) => void;
  exportSrtSubtitles: () => string;
  importSrtSubtitles: (srtText: string) => number;
  splitClipAtPlayhead: () => void;
  deleteSelectedClip: (forceRipple?: boolean) => void;
  duplicateSelectedClip: () => void;
  copySelectedClips: () => void;
  pasteClipsAtPlayhead: (explicitTime?: number) => void;
  clearAllSubtitles: () => void;
  moveClip: (clipId: string, newStartTime: number, commit?: boolean, targetTrackId?: TrackId) => void;
  moveSelectedClips: (
    anchorClipId: string,
    newAnchorStart: number,
    origPositions: Record<string, number>,
    commit?: boolean,
    targetTrackId?: TrackId
  ) => void;
  trimClip: (clipId: string, edge: 'left' | 'right', deltaSec: number, commit?: boolean) => void;
  setClipSpeed: (clipId: string, speed: number) => void;
  setClipTransition: (clipId: string, side: 'in' | 'out', cfg: Partial<TransitionConfig>) => void;
  setClipAudio: (clipId: string, patch: Partial<TimelineClip['audio']>, commit?: boolean) => void;

  updateClipTransform: (clipId: string, patch: Partial<TransformState>, commit?: boolean) => void;
  updateClipAnimation: (clipId: string, patch: Partial<ClipAnimationConfig>, commit?: boolean) => void;
  resetClipTransform: (clipId: string) => void;
  updateClipChromaKey: (clipId: string, patch: Partial<ChromaKeyConfig>, commit?: boolean) => void;
  toggleKeyframeAtPlayhead: (
    clipId: string,
    prop: keyof Pick<TransformState, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>
  ) => void;

  updateClipColor: (clipId: string, patch: Partial<ColorGrade>, commit?: boolean) => void;
  applyColorPreset: (presetId: ColorPresetId, targetClipId?: string | 'all') => void;
  resetClipColor: (clipId: string) => void;
  copyGradeToAllClips: (sourceClipId: string) => void;

  applyVoiceCleanupPreset: (level: number) => void;
  autoCutSilence: () => number;

  updateClipTitle: (clipId: string, patch: Partial<TitleStyle>, commit?: boolean) => void;
  updateTitleStyleEverywhere: (
    clipId: string,
    patch: Partial<TitleStyle>,
    applyToAll: boolean,
    labelForToast?: string,
    commit?: boolean
  ) => void;
  updateTrackAudio: (trackId: TrackId, patch: Partial<TrackAudioSettings>, commit?: boolean) => void;
  toggleTrackHidden: (trackId: TrackId) => void;
  toggleTrackLocked: (trackId: TrackId) => void;

  applyAiEditPlan: (plan: AiEditPlan) => void;

  pushHistory: () => void;
  undo: (notifyEmpty?: boolean) => void;
  redo: () => void;
  getTotalDuration: () => number;
  loadDemoProject: () => void;
  createEmptyProject: () => void;
  clearAppCache: (includeLutsAndKeys: boolean) => Promise<void>;
  hydrateSavedProject: () => Promise<void>;
  saveProjectNow: () => Promise<void>;
  flushProjectSync: () => void;
  relinkMediaAsset: (assetId: string, file: File, handle?: FileSystemFileHandleLike) => Promise<void>;
  reconnectAllStoredHandles: () => Promise<number>;
  exportProjectJson: () => string;
  importProjectJson: (json: string) => boolean;
}

function cloneSnapshot(state: {
  projectName: string;
  lang: AppLang;
  aspectPreset: AspectPreset;
  tracks: Record<TrackId, TrackState>;
  trackOrder?: TrackId[];
  clips: TimelineClip[];
}): ProjectSnapshot {
  return JSON.parse(
    JSON.stringify({
      projectName: state.projectName,
      aspectPreset: state.aspectPreset,
      tracks: state.tracks,
      trackOrder: state.trackOrder,
      clips: state.clips
    })
  );
}

function buildPersistableSnapshot(state: EditorStore): ProjectSnapshot {
  const activeDemoAssetIds = state.assets.filter((a) => a.isDemo).map((a) => a.id);
  const gostinAssets = state.assets
    .filter((a) => a.isSfx && (!a.url.startsWith('blob:') || a.id.startsWith('sfx_synth_')))
    .map((a) => ({
      ...a,
      url: a.url.startsWith('blob:') ? '' : a.url
    }));
  const assetsMeta = state.assets
    .filter((a) => !a.isDemo && !a.isSfx)
    .map((a) => ({
      ...a,
      url: '',
      thumbnails: a.thumbnails?.filter((u) => u.startsWith('data:'))
    }));

  return JSON.parse(
    JSON.stringify({
      projectName: state.projectName,
      aspectPreset: state.aspectPreset,
      tracks: state.tracks,
      trackOrder: state.trackOrder,
      clips: state.clips,
      activeDemoAssetIds,
      gostinAssets,
      assetsMeta,
      savedAt: Date.now()
    })
  );
}

function persistAutosave(state: EditorStore): void {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(buildPersistableSnapshot(state)));
  } catch {
    // ignore quota errors
  }
}

function buildDemoData(): {
  projectName: string;
  assets: MediaAsset[];
  clips: TimelineClip[];
  tracks: Record<TrackId, TrackState>;
} {
  const thumbSunset = mediaManager.generateProceduralThumbnail('sunsetRoad');
  const thumbNeon = mediaManager.generateProceduralThumbnail('neonPortrait');
  const thumbChart = mediaManager.generateProceduralThumbnail('colorChart');
  const thumbGreen = mediaManager.generateProceduralThumbnail('greenScreenHost');
  const music = generateDemoMusicWav(14);

  const assetSunset: MediaAsset = {
    id: 'demo_sunset',
    name: 'Sunset Road',
    kind: 'procedural',
    proceduralPreset: 'sunsetRoad',
    url: 'procedural://sunsetRoad',
    duration: 6,
    width: 1280,
    height: 720,
    thumbnails: [thumbSunset],
    isDemo: true
  };
  const assetNeon: MediaAsset = {
    id: 'demo_neon',
    name: 'Neon Portrait',
    kind: 'procedural',
    proceduralPreset: 'neonPortrait',
    url: 'procedural://neonPortrait',
    duration: 5.5,
    width: 1280,
    height: 720,
    thumbnails: [thumbNeon],
    isDemo: true
  };
  const assetGreen: MediaAsset = {
    id: 'demo_green',
    name: 'Хромакей Спикер',
    kind: 'procedural',
    proceduralPreset: 'greenScreenHost',
    url: 'procedural://greenScreenHost',
    duration: 5,
    width: 1280,
    height: 720,
    thumbnails: [thumbGreen],
    isDemo: true
  };
  const assetChart: MediaAsset = {
    id: 'demo_chart',
    name: 'Color Chart',
    kind: 'procedural',
    proceduralPreset: 'colorChart',
    url: 'procedural://colorChart',
    duration: 4,
    width: 1280,
    height: 720,
    thumbnails: [thumbChart],
    isDemo: true
  };
  const assetMusic: MediaAsset = {
    id: 'demo_music',
    name: 'Lo-Fi Pulse Beat',
    kind: 'audio',
    url: music.url,
    duration: 14,
    width: 0,
    height: 0,
    waveform: music.waveform,
    isDemo: true
  };

  const c1Color = createDefaultColorGrade();
  c1Color.lutId = 'teal-orange';
  c1Color.lutIntensity = 0.65;
  c1Color.contrast = 1.08;

  const c2Color = createDefaultColorGrade();
  c2Color.lutId = 'kodak-2383';
  c2Color.lutIntensity = 0.58;
  c2Color.vignette = 0.3;

  const clip1: TimelineClip = {
    id: 'clip_demo_1',
    trackId: 'V1',
    assetId: assetSunset.id,
    name: 'Sunset Road',
    startTime: 0,
    duration: 6,
    inPoint: 0,
    speed: 1,
    colorGrade: c1Color,
    chromaKey: createDefaultChromaKey(),
    transform: createDefaultTransform(),
    keyframes: [
      { id: 'kf_1', time: 0, easing: 'easeInOut', transform: { scale: 1.0 } },
      { id: 'kf_2', time: 5.5, easing: 'easeInOut', transform: { scale: 1.1 } }
    ],
    transitionIn: { type: 'fade', duration: 0.6 },
    transitionOut: { type: 'none', duration: 0.4 },
    audio: createDefaultAudioClip()
  };

  const clip2: TimelineClip = {
    id: 'clip_demo_2',
    trackId: 'V1',
    assetId: assetNeon.id,
    name: 'Neon Portrait',
    startTime: 6,
    duration: 5.5,
    inPoint: 0,
    speed: 1,
    colorGrade: c2Color,
    chromaKey: createDefaultChromaKey(),
    transform: createDefaultTransform(),
    keyframes: [],
    transitionIn: { type: 'whipSlide', duration: 0.45 },
    transitionOut: { type: 'fade', duration: 0.65 },
    audio: createDefaultAudioClip()
  };

  const clipAudio: TimelineClip = {
    id: 'clip_demo_a1',
    trackId: 'A1',
    assetId: assetMusic.id,
    name: 'Lo-Fi Pulse Beat',
    startTime: 0,
    duration: 11.5,
    inPoint: 0,
    speed: 1,
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    transform: createDefaultTransform(),
    keyframes: [],
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    audio: { volumeDb: -2, pan: 0, fadeIn: 0.6, fadeOut: 1.0, muted: false }
  };

  const title1: TimelineClip = {
    id: 'clip_demo_t1',
    trackId: 'T1',
    name: 'RESOLVE LITE',
    startTime: 0.4,
    duration: 4.0,
    inPoint: 0,
    speed: 1,
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    transform: { ...createDefaultTransform(), y: 0.56 },
    keyframes: [],
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    titleStyle: {
      ...createDefaultTitleStyle('RESOLVE LITE STUDIO'),
      animation: 'reelsHighlight',
      fontSize: 64,
      bgOpacity: 0.56,
      highlightColor: '#facc15'
    },
    audio: createDefaultAudioClip()
  };

  const title2: TimelineClip = {
    id: 'clip_demo_t2',
    trackId: 'T1',
    name: 'GPU ЦВЕТОКОР',
    startTime: 6.4,
    duration: 4.2,
    inPoint: 0,
    speed: 1,
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    transform: { ...createDefaultTransform(), y: 0.58 },
    keyframes: [],
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    titleStyle: {
      ...createDefaultTitleStyle('4K • ХРОМАКЕЙ • ИИ'),
      animation: 'pop',
      fontSize: 54,
      color: '#ffffff',
      bgColor: '#0c1118',
      bgOpacity: 0.68
    },
    audio: createDefaultAudioClip()
  };

  return {
    projectName: 'Demo Project',
    assets: [assetSunset, assetNeon, assetGreen, assetChart, assetMusic],
    clips: [clip1, clip2, clipAudio, title1, title2],
    tracks: createDefaultTracks()
  };
}

let toastTimer: number | null = null;
const initialLuts = createBuiltinLuts();
const initialDemo = buildDemoData();

export const useEditorStore = create<EditorStore>((set, get) => ({
  projectName: initialDemo.projectName,
  lang: loadLang(),
  aspectPreset: '16:9',
  proxyScale: 0.5,
  activePage: 'edit',
  uiMode: 'simple',
  showSafeZone: false,
  rippleEdit: true,
  autoDucking: true,
  toastMessage: null,

  currentTime: 1.2,
  isPlaying: false,
  isLooping: true,
  timelineZoom: 82,
  snapEnabled: true,
  compareMode: false,
  splitPos: 0.5,
  globalBypassColor: false,
  scopeMode: 'parade',
  masterVolumeDb: 0,

  aiConfig: loadAiConfig(),
  lastAiSummary: null,

  assets: initialDemo.assets,
  tracks: initialDemo.tracks,
  trackOrder: ['T1', 'V2', 'V1', 'A1', 'A2'],
  clips: initialDemo.clips,
  selectedClipId: 'clip_demo_1',
  selectedClipIds: ['clip_demo_1'],
  selectedAssetIds: [],
  activeFocus: 'timeline',
  clipboardClips: [],
  selectedTrackId: 'V1',
  luts: initialLuts,
  gostinSfx: [],
  gostinCategories: [],

  historyPast: [],
  historyFuture: [],
  saveStatus: 'saved',
  projectHydrated: false,
  activeSnapTime: null,
  previewCanvas: null,

  setPreviewCanvas: (canvas) => set({ previewCanvas: canvas }),
  setActiveSnapTime: (activeSnapTime) => {
    if (get().activeSnapTime !== activeSnapTime) set({ activeSnapTime });
  },
  setLang: (lang) => {
    set({ lang });
    try {
      localStorage.setItem(LANG_KEY, lang);
      document.documentElement.lang = lang;
    } catch {
      // ignore
    }
  },
  showToast: (msg) => {
    set({ toastMessage: msg });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
    }, 3200);
  },
  setUiMode: (uiMode) => set({ uiMode }),
  setRippleEdit: (rippleEdit) => set({ rippleEdit }),
  setAutoDucking: (autoDucking) => set({ autoDucking }),
  setAiConfig: (patch) => {
    const next = { ...get().aiConfig, ...patch };
    set({ aiConfig: next });
    try {
      localStorage.setItem(AI_CFG_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  },

  setProjectName: (projectName) => set({ projectName }),
  setAspectPreset: (aspectPreset) => {
    if (aspectPreset !== get().aspectPreset) get().pushHistory();
    set({ aspectPreset, showSafeZone: false });
    persistAutosave(get());
  },
  setProxyScale: (proxyScale) => set({ proxyScale }),
  setActivePage: (activePage) => set({ activePage }),
  setShowSafeZone: (showSafeZone) => set({ showSafeZone }),
  setCurrentTime: (t) => {
    const dur = Math.max(2, get().getTotalDuration());
    set({ currentTime: Math.max(0, Math.min(dur, t)) });
  },
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  togglePlay: () => {
    const s = get();
    const dur = s.getTotalDuration();
    if (!s.isPlaying && s.currentTime >= dur - 0.05) {
      set({ currentTime: 0, isPlaying: true });
    } else {
      set({ isPlaying: !s.isPlaying });
    }
  },
  setIsLooping: (isLooping) => set({ isLooping }),
  setTimelineZoom: (z) => set({ timelineZoom: Math.max(24, Math.min(260, z)) }),
  setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
  setCompareMode: (compareMode) => set({ compareMode }),
  setSplitPos: (splitPos) => set({ splitPos: Math.max(0.05, Math.min(0.95, splitPos)) }),
  setGlobalBypassColor: (globalBypassColor) => set({ globalBypassColor }),
  setScopeMode: (scopeMode) => set({ scopeMode }),
  setMasterVolumeDb: (masterVolumeDb) => set({ masterVolumeDb }),

  setActiveFocus: (activeFocus) => set({ activeFocus }),
  selectClip: (id) => {
    const clip = id ? get().clips.find((c) => c.id === id) : null;
    set({
      selectedClipId: id,
      selectedClipIds: id ? [id] : [],
      activeFocus: id ? 'timeline' : get().activeFocus,
      selectedTrackId: clip ? clip.trackId : get().selectedTrackId
    });
  },
  selectClips: (ids) => {
    const validSet = new Set(get().clips.map((c) => c.id));
    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        deduped.push(id);
      }
    }
    const lastId = deduped.length > 0 ? deduped[deduped.length - 1] : null;
    const lastClip = lastId ? get().clips.find((c) => c.id === lastId) : null;
    set({
      selectedClipIds: deduped,
      selectedClipId: lastId,
      activeFocus: deduped.length > 0 ? 'timeline' : get().activeFocus,
      selectedTrackId: lastClip ? lastClip.trackId : get().selectedTrackId
    });
  },
  toggleClipSelection: (id) => {
    const s = get();
    const exists = s.selectedClipIds.includes(id);
    const next = exists
      ? s.selectedClipIds.filter((x) => x !== id)
      : [...s.selectedClipIds, id];
    const lastId = next.length > 0 ? next[next.length - 1] : null;
    const lastClip = lastId ? s.clips.find((c) => c.id === lastId) : null;
    set({
      selectedClipIds: next,
      selectedClipId: lastId,
      activeFocus: next.length > 0 ? 'timeline' : s.activeFocus,
      selectedTrackId: lastClip ? lastClip.trackId : s.selectedTrackId
    });
  },
  selectAllClips: () => {
    const s = get();
    const allIds = s.clips.filter((c) => !s.tracks[c.trackId]?.locked).map((c) => c.id);
    set({
      selectedClipIds: allIds,
      selectedClipId: allIds.length > 0 ? allIds[allIds.length - 1] : null,
      activeFocus: 'timeline'
    });
  },
  selectAsset: (id) => {
    set({
      selectedAssetIds: id ? [id] : [],
      activeFocus: id ? 'media' : 'timeline'
    });
  },
  selectAssets: (ids) => {
    const valid = new Set(get().assets.filter((a) => !a.isSfx).map((a) => a.id));
    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (valid.has(id) && !seen.has(id)) {
        seen.add(id);
        deduped.push(id);
      }
    }
    set({
      selectedAssetIds: deduped,
      activeFocus: deduped.length > 0 ? 'media' : 'timeline'
    });
  },
  toggleAssetSelection: (id) => {
    const s = get();
    const exists = s.selectedAssetIds.includes(id);
    const next = exists
      ? s.selectedAssetIds.filter((x) => x !== id)
      : [...s.selectedAssetIds, id];
    set({
      selectedAssetIds: next,
      activeFocus: next.length > 0 ? 'media' : s.activeFocus
    });
  },
  selectAllAssets: () => {
    const allIds = get().assets.filter((a) => !a.isSfx).map((a) => a.id);
    set({
      selectedAssetIds: allIds,
      activeFocus: 'media'
    });
  },
  selectTrack: (selectedTrackId) => set({ selectedTrackId }),

  addMediaAsset: (asset) => set((s) => ({ assets: [asset, ...s.assets] })),
  removeMediaAsset: (id) => {
    get().removeMediaAssets([id]);
  },
  removeMediaAssets: (ids) => {
    const s = get();
    if (!ids || ids.length === 0) return;
    const validSet = new Set(s.assets.filter((a) => ids.includes(a.id)).map((a) => a.id));
    if (validSet.size === 0) return;

    s.pushHistory();

    const nextAssets = s.assets.filter((a) => !validSet.has(a.id));
    const nextClips = s.clips.filter((c) => !c.assetId || !validSet.has(c.assetId));
    const remainingClipIds = new Set(nextClips.map((c) => c.id));
    const nextSelClips = s.selectedClipIds.filter((id) => remainingClipIds.has(id));
    const nextSelAssets = s.selectedAssetIds.filter((id) => !validSet.has(id));

    set({
      assets: nextAssets,
      clips: nextClips,
      selectedAssetIds: nextSelAssets,
      selectedClipIds: nextSelClips,
      selectedClipId: nextSelClips.length > 0 ? nextSelClips[nextSelClips.length - 1] : null
    });
    persistAutosave(get());
    s.showToast(validSet.size > 1 ? `${tr(s.lang, 'toastFilesDeleted')} ${validSet.size}` : tr(s.lang, 'toastFileDeleted'));
  },
  addSelectedAssetsToTimeline: () => {
    const s = get();
    const selSet = new Set(s.selectedAssetIds);
    const ordered = s.assets.filter((a) => !a.isSfx && selSet.has(a.id));
    if (ordered.length === 0) return;

    s.pushHistory();
    let vCursor = s.clips
      .filter((c) => c.trackId === 'V1')
      .reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
    let aCursor = s.clips
      .filter((c) => c.trackId === 'A1')
      .reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);

    const created: TimelineClip[] = [];
    for (const asset of ordered) {
      const targetTrack: TrackId = asset.kind === 'audio' ? 'A1' : 'V1';
      const startTime = targetTrack === 'A1' ? aCursor : vCursor;
      const dur = Math.max(0.5, asset.duration);
      const chroma = createDefaultChromaKey();
      if (asset.proceduralPreset === 'greenScreenHost') {
        chroma.enabled = true;
        chroma.keyColor = '#00d15b';
      }
      created.push({
        id: uid('clip'),
        trackId: targetTrack,
        assetId: asset.id,
        name: asset.name.replace(/\.[^/.]+$/, ''),
        startTime,
        duration: dur,
        inPoint: 0,
        speed: 1,
        colorGrade: createDefaultColorGrade(),
        chromaKey: chroma,
        transform: createDefaultTransform(),
        keyframes: [],
        transitionIn: { type: 'none', duration: 0.4 },
        transitionOut: { type: 'none', duration: 0.4 },
        audio: createDefaultAudioClip()
      });
      if (targetTrack === 'A1') aCursor += dur;
      else vCursor += dur;
    }

    const newIds = created.map((c) => c.id);
    const v1WasEmpty = !s.clips.some((c) => c.trackId === 'V1');
    const firstVisual = v1WasEmpty
      ? ordered.find((a) => (a.kind === 'video' || a.kind === 'image') && a.width > 0 && a.height > 0)
      : undefined;
    const autoAspect = firstVisual ? detectAspectPreset(firstVisual.width, firstVisual.height) : s.aspectPreset;
    const firstV1 = v1WasEmpty ? created.find((c) => c.trackId === 'V1') : undefined;
    set({
      aspectPreset: autoAspect,
      clips: [...s.clips, ...created],
      selectedClipIds: newIds,
      selectedClipId: newIds[newIds.length - 1] ?? null,
      activeFocus: 'timeline',
      ...(firstV1 ? { currentTime: firstV1.startTime } : {})
    });
    persistAutosave(get());
    s.showToast(
      autoAspect !== s.aspectPreset
        ? `${tr(s.lang, 'toastAutoAspect')} ${autoAspect}`
        : `${tr(s.lang, 'toastAddedToTimeline')} ${created.length}`
    );
  },
  registerCustomLut: (lut) => {
    set((s) => ({
      luts: [...s.luts.filter((x) => x.id !== lut.id), lut]
    }));
    saveCustomLutToDb(lut).catch(() => {});
  },
  removeCustomLut: (id) => {
    set((s) => ({
      luts: s.luts.filter((x) => x.id !== id),
      clips: s.clips.map((c) =>
        c.colorGrade.lutId === id ? { ...c, colorGrade: { ...c.colorGrade, lutId: 'none' } } : c
      )
    }));
    deleteCustomLutFromDb(id).catch(() => {});
  },
  hydrateCustomLuts: async () => {
    const saved = await loadCustomLutsFromDb();
    if (saved.length === 0) return;
    set((s) => {
      const existingIds = new Set(s.luts.map((l) => l.id));
      const fresh = saved.filter((l) => !existingIds.has(l.id));
      return fresh.length > 0 ? { luts: [...s.luts, ...fresh] } : s;
    });
  },

  pushHistory: () => {
    const s = get();
    const entry: HistoryEntry = {
      snap: cloneSnapshot(s),
      assets: [...s.assets]
    };
    set({
      historyPast: [...s.historyPast.slice(-(MAX_HISTORY - 1)), entry],
      historyFuture: []
    });
  },

  undo: (notifyEmpty = false) => {
    const s = get();
    if (s.historyPast.length === 0) {
      if (notifyEmpty) s.showToast(tr(s.lang, 'toastNothingToUndo'));
      return;
    }
    const prevEntry = s.historyPast[s.historyPast.length - 1];
    const prev = prevEntry.snap;
    const currentEntry: HistoryEntry = {
      snap: cloneSnapshot(s),
      assets: [...s.assets]
    };
    const validClipIds = new Set(prev.clips.map((c) => c.id));
    const nextSelectedIds = s.selectedClipIds.filter((id) => validClipIds.has(id));
    const validAssetIds = new Set(prevEntry.assets.map((a) => a.id));
    const nextSelectedAssetIds = s.selectedAssetIds.filter((id) => validAssetIds.has(id));
    set({
      projectName: prev.projectName,
      aspectPreset: prev.aspectPreset,
      tracks: prev.tracks,
      trackOrder: prev.trackOrder ?? s.trackOrder,
      clips: prev.clips,
      assets: prevEntry.assets,
      selectedClipIds: nextSelectedIds,
      selectedClipId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
      selectedAssetIds: nextSelectedAssetIds,
      historyPast: s.historyPast.slice(0, -1),
      historyFuture: [currentEntry, ...s.historyFuture.slice(0, MAX_HISTORY - 1)]
    });
    persistAutosave(get());
    s.showToast(tr(s.lang, 'toastUndone'));
  },

  redo: () => {
    const s = get();
    if (s.historyFuture.length === 0) return;
    const nextEntry = s.historyFuture[0];
    const next = nextEntry.snap;
    const currentEntry: HistoryEntry = {
      snap: cloneSnapshot(s),
      assets: [...s.assets]
    };
    const validClipIds = new Set(next.clips.map((c) => c.id));
    const nextSelectedIds = s.selectedClipIds.filter((id) => validClipIds.has(id));
    const validAssetIds = new Set(nextEntry.assets.map((a) => a.id));
    const nextSelectedAssetIds = s.selectedAssetIds.filter((id) => validAssetIds.has(id));
    set({
      projectName: next.projectName,
      aspectPreset: next.aspectPreset,
      tracks: next.tracks,
      trackOrder: next.trackOrder ?? s.trackOrder,
      clips: next.clips,
      assets: nextEntry.assets,
      selectedClipIds: nextSelectedIds,
      selectedClipId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
      selectedAssetIds: nextSelectedAssetIds,
      historyPast: [...s.historyPast.slice(-(MAX_HISTORY - 1)), currentEntry],
      historyFuture: s.historyFuture.slice(1)
    });
    persistAutosave(get());
    s.showToast(tr(s.lang, 'toastRedone'));
  },

  addTrack: (kind, skipHistory = false) => {
    const s = get();
    if (!skipHistory) s.pushHistory();
    const prefix = kind === 'video' ? 'V' : kind === 'audio' ? 'A' : 'T';
    const existingNums = Object.keys(s.tracks)
      .filter((k) => k.startsWith(prefix))
      .map((k) => parseInt(k.slice(1), 10) || 0);
    const nextNum = Math.max(kind === 'video' ? 2 : kind === 'audio' ? 2 : 1, ...existingNums) + 1;
    const newId = `${prefix}${nextNum}`;
    const label =
      kind === 'video'
        ? `${newId} Наложение`
        : kind === 'audio'
        ? `${newId} Аудио`
        : `${newId} Титры`;
    const newTrack: TrackState = {
      id: newId,
      name: label,
      kind,
      hidden: false,
      locked: false,
      audio: createDefaultTrackAudio()
    };

    const nextOrder = [...s.trackOrder];
    if (kind === 'title') {
      nextOrder.unshift(newId);
    } else if (kind === 'video') {
      const firstV = nextOrder.findIndex((id) => id.startsWith('V'));
      nextOrder.splice(firstV >= 0 ? firstV : 0, 0, newId);
    } else {
      nextOrder.push(newId);
    }

    set({
      tracks: { ...s.tracks, [newId]: newTrack },
      trackOrder: nextOrder,
      selectedTrackId: newId
    });
    persistAutosave(get());
    s.showToast(`Добавлена дорожка ${newId}`);
    return newId;
  },

  removeTrack: (trackId) => {
    if (trackId === 'T1' || trackId === 'V1' || trackId === 'A1') return;
    const s = get();
    if (!s.tracks[trackId]) return;
    s.pushHistory();
    const nextTracks = { ...s.tracks };
    delete nextTracks[trackId];
    set({
      tracks: nextTracks,
      trackOrder: s.trackOrder.filter((id) => id !== trackId),
      clips: s.clips.filter((c) => c.trackId !== trackId),
      selectedTrackId: s.selectedTrackId === trackId ? 'V1' : s.selectedTrackId
    });
    s.showToast(`Дорожка ${trackId} удалена`);
  },

  applyTransitionToAllCuts: (trackId, type, duration) => {
    const s = get();
    s.pushHistory();
    const dur = Math.max(0.1, Math.min(2, duration));
    const sorted = s.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.startTime - b.startTime);
    const idsAfterFirst = new Set(sorted.slice(1).map((c) => c.id));
    set({
      clips: s.clips.map((c) =>
        idsAfterFirst.has(c.id) ? { ...c, transitionIn: { type, duration: dur } } : c
      )
    });
    persistAutosave(get());
    s.showToast(`Переход применён ко всем склейкам на ${trackId}`);
  },

  addClipFromAsset: (assetId, preferredTrack, explicitStartTime) => {
    const s = get();
    const asset = s.assets.find((a) => a.id === assetId);
    if (!asset) return;
    s.pushHistory();

    let targetTrack: TrackId;
    if (preferredTrack === 'overlay') {
      const overlayTracks = s.trackOrder.filter((id) => s.tracks[id]?.kind === 'video' && id !== 'V1').reverse();
      const freeOverlay = overlayTracks.find(
        (id) => !s.tracks[id]?.locked && !s.clips.some((c) => c.trackId === id && s.currentTime >= c.startTime && s.currentTime < c.startTime + c.duration)
      );
      targetTrack = freeOverlay || s.addTrack('video', true);
    } else {
      targetTrack =
        preferredTrack ||
        (asset.kind === 'audio'
          ? 'A2'
          : asset.proceduralPreset === 'greenScreenHost'
          ? 'V2'
          : s.tracks[s.selectedTrackId]?.kind === 'video' && s.selectedTrackId !== 'V1'
          ? s.selectedTrackId
          : 'V1');
    }

    const trackClips = s.clips.filter((c) => c.trackId === targetTrack);
    const trackEnd = trackClips.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
    const startTime =
      explicitStartTime !== undefined
        ? Math.max(0, explicitStartTime)
        : targetTrack !== 'V1' && targetTrack !== 'A1'
        ? s.currentTime
        : trackEnd;

    const chroma = createDefaultChromaKey();
    if (asset.proceduralPreset === 'greenScreenHost') {
      chroma.enabled = true;
      chroma.keyColor = '#00d15b';
    }

    const newClip: TimelineClip = {
      id: uid('clip'),
      trackId: targetTrack,
      assetId: asset.id,
      name: asset.name.replace(/\.[^/.]+$/, ''),
      startTime,
      duration: Math.max(0.5, asset.duration),
      inPoint: 0,
      speed: 1,
      colorGrade: createDefaultColorGrade(),
      chromaKey: chroma,
      transform:
        targetTrack === 'V2' && asset.proceduralPreset === 'greenScreenHost'
          ? { ...createDefaultTransform(), scale: 0.72, x: 0.25, y: 0.14 }
          : targetTrack === 'V2'
          ? { ...createDefaultTransform(), scale: 0.45, x: 0.42, y: -0.42 }
          : createDefaultTransform(),
      keyframes: [],
      transitionIn: { type: 'none', duration: 0.4 },
      transitionOut: { type: 'none', duration: 0.4 },
      audio: createDefaultAudioClip()
    };

    const v1WasEmpty = !s.clips.some((c) => c.trackId === 'V1');
    const shouldAutoAspect =
      v1WasEmpty &&
      targetTrack === 'V1' &&
      (asset.kind === 'video' || asset.kind === 'image') &&
      asset.width > 0 &&
      asset.height > 0;
    const autoAspect = shouldAutoAspect ? detectAspectPreset(asset.width, asset.height) : s.aspectPreset;

    set({
      aspectPreset: autoAspect,
      clips: [...s.clips, newClip],
      selectedClipId: newClip.id,
      selectedClipIds: [newClip.id],
      activeFocus: 'timeline',
      selectedTrackId: targetTrack,
      ...(shouldAutoAspect ? { currentTime: newClip.startTime } : {})
    });
    persistAutosave(get());
    s.showToast(
      autoAspect !== s.aspectPreset
        ? `${tr(s.lang, 'toastAutoAspect')} ${autoAspect}`
        : asset.proceduralPreset === 'greenScreenHost'
        ? 'Спикер добавлен на V2 с включённым Хромакеем'
        : `Добавлен «${newClip.name}» на ${targetTrack}`
    );
  },

  hydrateGostinSfx: async () => {
    const manifest = await loadGostinSoundPack();
    if (!manifest) return;
    set({ gostinSfx: manifest.items, gostinCategories: manifest.categories });
  },

  addGostinSfxClip: (item, startTime) => {
    const s = get();
    const assetId = item.id;
    let assets = s.assets;
    if (!assets.some((a) => a.id === assetId)) {
      const seed = parseInt(item.id.replace(/\D/g, ''), 10) || 1;
      assets = [
        ...assets,
        {
          id: assetId,
          name: item.name,
          kind: 'audio',
          url: item.url,
          duration: Math.max(0.25, item.duration),
          width: 0,
          height: 0,
          waveform: buildDecorWaveform(seed),
          isSfx: true,
          sourceLabel: item.category
        }
      ];
    }

    s.pushHistory();
    const clip: TimelineClip = {
      id: uid('gsfx'),
      trackId: 'A2',
      assetId,
      name: item.name.slice(0, 24),
      startTime: startTime !== undefined ? Math.max(0, startTime) : s.currentTime,
      duration: Math.max(0.25, item.duration),
      inPoint: 0,
      speed: 1,
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      transform: createDefaultTransform(),
      keyframes: [],
      transitionIn: { type: 'none', duration: 0 },
      transitionOut: { type: 'none', duration: 0 },
      audio: { volumeDb: 0, pan: 0, fadeIn: 0, fadeOut: 0.04, muted: false }
    };
    set({ assets, clips: [...s.clips, clip], selectedClipId: clip.id, selectedClipIds: [clip.id], selectedTrackId: 'A2' });
    s.showToast(`Gostin SFX «${item.name.slice(0, 22)}» → A2`);
  },

  addSfxClip: (sfxId, startTime) => {
    const s = get();
    if (s.gostinSfx.length > 0) {
      const picked = pickGostinSfxForType(sfxId, s.gostinSfx);
      if (picked) {
        s.addGostinSfxClip(picked, startTime);
        return;
      }
    }
    const meta = SFX_CATALOG.find((m) => m.id === sfxId) || SFX_CATALOG[0];
    const generated = getOrGenerateSfx(sfxId);
    const assetId = `sfx_${sfxId}`;

    let assets = s.assets;
    if (!assets.some((a) => a.id === assetId)) {
      assets = [
        ...assets,
        {
          id: assetId,
          name: `SFX: ${meta.name}`,
          kind: 'audio',
          url: generated.url,
          duration: generated.duration,
          width: 0,
          height: 0,
          waveform: generated.waveform,
          isSfx: true
        }
      ];
    }

    s.pushHistory();
    const clip: TimelineClip = {
      id: uid('sfx'),
      trackId: 'A2',
      assetId,
      name: `SFX ${meta.name}`,
      startTime: startTime !== undefined ? Math.max(0, startTime) : s.currentTime,
      duration: generated.duration,
      inPoint: 0,
      speed: 1,
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      transform: createDefaultTransform(),
      keyframes: [],
      transitionIn: { type: 'none', duration: 0 },
      transitionOut: { type: 'none', duration: 0 },
      audio: { volumeDb: 0, pan: 0, fadeIn: 0, fadeOut: 0.05, muted: false }
    };
    set({ assets, clips: [...s.clips, clip], selectedClipId: clip.id, selectedClipIds: [clip.id], selectedTrackId: 'A2' });
    s.showToast(`SFX «${meta.name}» добавлен на дорожку A2`);
  },

  addTitleClip: (stylePatch, duration = 2.6) => {
    const s = get();
    s.pushHistory();
    const style = { ...createDefaultTitleStyle('НОВЫЙ ТИТР'), ...stylePatch };

    // Avoid overlapping existing T1 subtitles: place right after any occupying clip or at end
    const t1 = s.clips.filter((c) => c.trackId === 'T1').sort((a, b) => a.startTime - b.startTime);
    let startTime = s.currentTime;
    const collides = (st: number, dur: number) =>
      t1.some((c) => st < c.startTime + c.duration && st + dur > c.startTime);
    if (collides(startTime, duration)) {
      const afterLast = t1.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
      startTime = afterLast + 0.05;
    }

    const newClip: TimelineClip = {
      id: uid('title'),
      trackId: 'T1',
      name: style.text.slice(0, 18) || 'Титр',
      startTime,
      duration,
      inPoint: 0,
      speed: 1,
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      transform: { ...createDefaultTransform(), y: 0.56 },
      keyframes: [],
      transitionIn: { type: 'none', duration: 0 },
      transitionOut: { type: 'none', duration: 0 },
      titleStyle: style,
      audio: createDefaultAudioClip()
    };
    set({
      clips: preventTitleOverlaps([...s.clips, newClip]),
      selectedClipId: newClip.id,
      selectedClipIds: [newClip.id],
      selectedTrackId: 'T1',
      currentTime: startTime + 0.05
    });
    persistAutosave(get());
    s.showToast('Новый титр добавлен без наложений');
  },

  generateSubtitleClips: (rawText, wordsPerClip, secPerClip, options) => {
    const s = get();
    const cleaned = rawText.trim();
    if (!cleaned) return;
    s.pushHistory();

    const lines = cleaned.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const chunks: string[] = [];
    if (wordsPerClip <= 0) {
      chunks.push(...lines);
    } else {
      const words = cleaned.replace(/\n+/g, ' ').split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i += wordsPerClip) {
        chunks.push(words.slice(i, i + wordsPerClip).join(' '));
      }
    }
    if (chunks.length === 0) return;

    const replaceExisting = options?.replaceExisting ?? false;
    const baseClips = replaceExisting ? s.clips.filter((c) => !c.trackId.startsWith('T')) : s.clips;
    const startOffset = replaceExisting ? 0.2 : s.currentTime;
    const videoDur = baseClips
      .filter((c) => c.trackId === 'V1')
      .reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 10);
    const perClip = options?.fitToTimeline
      ? Math.max(0.6, (videoDur - startOffset) / chunks.length)
      : Math.max(0.5, secPerClip);

    const bgMode: SubtitleBgMode = options?.bgMode ?? 'box';
    let cursor = startOffset;
    const created: TimelineClip[] = chunks.map((text) => {
      const c: TimelineClip = {
        id: uid('sub'),
        trackId: 'T1',
        name: text.slice(0, 18),
        startTime: cursor,
        duration: perClip,
        inPoint: 0,
        speed: 1,
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        transform: { ...createDefaultTransform(), y: 0.56 },
        keyframes: [],
        transitionIn: { type: 'none', duration: 0 },
        transitionOut: { type: 'none', duration: 0 },
        titleStyle: {
          ...createDefaultTitleStyle(text),
          fontSize: 60,
          animation: bgMode === 'wordBox' ? 'reelsHighlight' : 'pop',
          color: '#ffffff',
          highlightColor: '#facc15',
          bgMode,
          bgOpacity: bgMode === 'none' ? 0 : 0.62,
          strokeWidth: bgMode === 'none' ? 7 : 3
        },
        audio: createDefaultAudioClip()
      };
      cursor += perClip;
      return c;
    });

    set({
      clips: preventTitleOverlaps([...baseClips, ...created]),
      selectedClipId: created[0]?.id ?? null,
      selectedClipIds: created[0]?.id ? [created[0].id] : [],
      selectedTrackId: 'T1',
      currentTime: startOffset + 0.05
    });
    persistAutosave(get());
    s.showToast(`Создано ${created.length} субтитров без наложений`);
  },

  applyTranscribedSubtitles: (cues, options) => {
    const s = get();
    if (!cues || cues.length === 0) return;
    s.pushHistory();

    const existingSample = s.clips.find((c) => c.trackId.startsWith('T') && c.titleStyle)?.titleStyle;
    const baseStyle: TitleStyle = existingSample
      ? { ...existingSample }
      : createDefaultTitleStyle('');

    const bgMode = options.bgMode;
    const stylePatch: Partial<TitleStyle> = {
      bgMode,
      bgOpacity: bgMode === 'box' ? Math.max(0.62, baseStyle.bgOpacity || 0.68) : 0,
      strokeWidth: bgMode === 'none' ? Math.max(6, baseStyle.strokeWidth || 7) : bgMode === 'wordBox' ? 4 : 0,
      animation: bgMode === 'wordBox' ? 'reelsHighlight' : baseStyle.animation
    };

    const offset = options.offsetSec ?? 0;
    const baseClips = options.replaceExisting ? s.clips.filter((c) => !c.trackId.startsWith('T')) : s.clips;
    const created: TimelineClip[] = cues.map((cue) => ({
      id: uid('asr'),
      trackId: 'T1',
      name: cue.text.slice(0, 18),
      startTime: Math.max(0, offset + cue.start),
      duration: Math.max(0.35, cue.end - cue.start),
      inPoint: 0,
      speed: 1,
      colorGrade: createDefaultColorGrade(),
      chromaKey: createDefaultChromaKey(),
      transform: { ...createDefaultTransform(), y: 0.56 },
      keyframes: [],
      transitionIn: { type: 'none', duration: 0 },
      transitionOut: { type: 'none', duration: 0 },
      titleStyle: { ...baseStyle, ...stylePatch, text: cue.text },
      audio: createDefaultAudioClip()
    }));

    set({
      clips: preventTitleOverlaps([...baseClips, ...created]),
      selectedClipId: created[0]?.id ?? null,
      selectedClipIds: created[0]?.id ? [created[0].id] : [],
      selectedTrackId: 'T1',
      currentTime: created[0].startTime + 0.05
    });
    persistAutosave(get());
    s.showToast(`Распознано ${created.length} субтитров — готово на T1!`);
  },

  applyTitleStyleToAll: (sourceClipId) => {
    const s = get();
    const src = s.clips.find((c) => c.id === sourceClipId && c.titleStyle);
    if (!src || !src.titleStyle) return;
    s.pushHistory();
    const { text: _ignore, ...styleWithoutText } = src.titleStyle;
    const targetY = src.transform.y;
    set({
      clips: s.clips.map((c) => {
        if (!c.trackId.startsWith('T') || !c.titleStyle) return c;
        return {
          ...c,
          transform: { ...c.transform, y: targetY },
          titleStyle: { ...styleWithoutText, text: c.titleStyle.text }
        };
      })
    });
    persistAutosave(get());
    s.showToast('Стиль применён ко всем субтитрам');
  },

  exportSrtSubtitles: () => {
    const subs = get()
      .clips.filter((c) => c.trackId.startsWith('T') && c.titleStyle)
      .sort((a, b) => a.startTime - b.startTime);
    const fmt = (sec: number) => {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = Math.floor(sec % 60);
      const ms = Math.floor((sec % 1) * 1000);
      const p = (n: number, len = 2) => String(n).padStart(len, '0');
      return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
    };
    return subs
      .map((c, idx) => `${idx + 1}\n${fmt(c.startTime)} --> ${fmt(c.startTime + c.duration)}\n${c.titleStyle!.text}\n`)
      .join('\n');
  },

  importSrtSubtitles: (srtText) => {
    const blocks = srtText.trim().split(/\r?\n\s*\r?\n/);
    const created: TimelineClip[] = [];
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx < 0) continue;
      const [startStr, endStr] = lines[timeIdx].split('-->');
      const start = parseSrtTime(startStr);
      const end = parseSrtTime(endStr);
      const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (!text || end <= start) continue;
      created.push({
        id: uid('srt'),
        trackId: 'T1',
        name: text.slice(0, 16),
        startTime: start,
        duration: Math.max(0.35, end - start),
        inPoint: 0,
        speed: 1,
        colorGrade: createDefaultColorGrade(),
        chromaKey: createDefaultChromaKey(),
        transform: { ...createDefaultTransform(), y: 0.58 },
        keyframes: [],
        transitionIn: { type: 'none', duration: 0 },
        transitionOut: { type: 'none', duration: 0 },
        titleStyle: {
          ...createDefaultTitleStyle(text),
          fontSize: 54,
          animation: 'reelsHighlight',
          bgOpacity: 0.58
        },
        audio: createDefaultAudioClip()
      });
    }
    if (created.length > 0) {
      get().pushHistory();
      set((s) => ({ clips: [...s.clips, ...created], selectedClipId: created[0].id, selectedTrackId: 'T1' }));
      get().showToast(`Импортировано ${created.length} субтитров из .srt`);
    }
    return created.length;
  },

  splitClipAtPlayhead: () => {
    const s = get();
    const t = s.currentTime;
    let target = s.selectedClipId ? s.clips.find((c) => c.id === s.selectedClipId) : null;
    if (target && s.tracks[target.trackId]?.locked) {
      target = null;
    }
    if (!target || t <= target.startTime + 0.08 || t >= target.startTime + target.duration - 0.08) {
      target = s.clips.find((c) => !s.tracks[c.trackId]?.locked && t > c.startTime + 0.08 && t < c.startTime + c.duration - 0.08) || null;
    }
    if (!target) {
      const overLocked = s.clips.some((c) => s.tracks[c.trackId]?.locked && t > c.startTime + 0.08 && t < c.startTime + c.duration - 0.08);
      s.showToast(overLocked ? 'Дорожка заблокирована' : 'Наведите плейхед внутрь клипа, чтобы разрезать');
      return;
    }

    s.pushHistory();
    const leftDur = t - target.startTime;
    const rightDur = target.duration - leftDur;

    const leftClip: TimelineClip = { ...target, duration: leftDur };
    const rightClip: TimelineClip = {
      ...JSON.parse(JSON.stringify(target)),
      id: uid('clip'),
      startTime: t,
      duration: rightDur,
      inPoint: target.inPoint + leftDur * target.speed,
      keyframes: target.keyframes
        .filter((k) => k.time >= leftDur)
        .map((k) => ({ ...k, id: uid('kf'), time: k.time - leftDur }))
    };

    set({
      clips: s.clips.flatMap((c) => (c.id === target!.id ? [leftClip, rightClip] : [c])),
      selectedClipId: rightClip.id,
      selectedClipIds: [rightClip.id],
      activeFocus: 'timeline'
    });
    persistAutosave(get());
    s.showToast('Клип разрезан');
  },

  deleteSelectedClip: (forceRipple) => {
    const s = get();
    const ids =
      s.selectedClipIds.length > 0
        ? s.selectedClipIds
        : s.selectedClipId
        ? [s.selectedClipId]
        : [];
    if (ids.length === 0) return;
    const victimIds = new Set(ids);
    const allMatched = s.clips.filter((c) => victimIds.has(c.id));
    if (allMatched.length === 0) return;
    const victims = allMatched.filter((c) => !s.tracks[c.trackId]?.locked);
    if (victims.length === 0) {
      s.showToast(tr(s.lang, 'toastTrackLocked'));
      return;
    }

    const useRipple = forceRipple !== undefined ? forceRipple : s.rippleEdit;
    const unlockedVictimIds = new Set(victims.map((v) => v.id));

    s.pushHistory();

    const victimsByTrack = new Map<TrackId, TimelineClip[]>();
    for (const v of victims) {
      const arr = victimsByTrack.get(v.trackId) || [];
      arr.push(v);
      victimsByTrack.set(v.trackId, arr);
    }

    const remaining = s.clips
      .filter((c) => !unlockedVictimIds.has(c.id))
      .map((c) => {
        if (!useRipple || s.tracks[c.trackId]?.locked) return c;
        const trackVictims = victimsByTrack.get(c.trackId);
        if (!trackVictims) return c;
        const shift = trackVictims
          .filter((v) => v.startTime < c.startTime)
          .reduce((sum, v) => sum + v.duration, 0);
        return shift > 0 ? { ...c, startTime: Math.max(0, c.startTime - shift) } : c;
      });

    set({ clips: remaining, selectedClipId: null, selectedClipIds: [] });
    persistAutosave(get());
    if (victims.length > 1) {
      s.showToast(`${tr(s.lang, 'toastClipsDeleted')} ${victims.length}`);
    } else {
      s.showToast(useRipple ? tr(s.lang, 'toastClipDeletedRipple') : tr(s.lang, 'toastClipDeleted'));
    }
  },

  duplicateSelectedClip: () => {
    const s = get();
    const ids =
      s.selectedClipIds.length > 0
        ? s.selectedClipIds
        : s.selectedClipId
        ? [s.selectedClipId]
        : [];
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const sources = s.clips.filter((c) => idSet.has(c.id) && !s.tracks[c.trackId]?.locked);
    if (sources.length === 0) {
      s.showToast('Дорожка заблокирована');
      return;
    }
    s.pushHistory();
    const minStart = Math.min(...sources.map((c) => c.startTime));
    const maxEnd = Math.max(...sources.map((c) => c.startTime + c.duration));
    const groupOffset = maxEnd - minStart + 0.05;
    const copies: TimelineClip[] = sources.map((src) => ({
      ...JSON.parse(JSON.stringify(src)),
      id: uid('clip'),
      startTime: src.startTime + groupOffset
    }));
    const newIds = copies.map((c) => c.id);
    set({
      clips: preventTitleOverlaps([...s.clips, ...copies]),
      selectedClipIds: newIds,
      selectedClipId: newIds[newIds.length - 1] ?? null,
      activeFocus: 'timeline'
    });
    persistAutosave(get());
    if (copies.length > 1) s.showToast(`${tr(s.lang, 'toastClipsDuplicated')} ${copies.length}`);
  },

  copySelectedClips: () => {
    const s = get();
    const ids =
      s.selectedClipIds.length > 0
        ? s.selectedClipIds
        : s.selectedClipId
        ? [s.selectedClipId]
        : [];
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const matched = s.clips
      .filter((c) => idSet.has(c.id))
      .sort((a, b) => a.startTime - b.startTime);
    if (matched.length === 0) return;
    const cloned = JSON.parse(JSON.stringify(matched)) as TimelineClip[];
    set({ clipboardClips: cloned });
    s.showToast(`${tr(s.lang, 'toastClipsCopied')} ${cloned.length}`);
  },

  pasteClipsAtPlayhead: (explicitTime) => {
    const s = get();
    if (s.clipboardClips.length === 0) return;
    const eligible = s.clipboardClips.filter((c) => s.tracks[c.trackId] && !s.tracks[c.trackId].locked);
    if (eligible.length === 0) {
      s.showToast('Дорожка заблокирована');
      return;
    }
    s.pushHistory();
    const baseTime = explicitTime !== undefined ? Math.max(0, explicitTime) : s.currentTime;
    const minStart = Math.min(...eligible.map((c) => c.startTime));
    const pasted: TimelineClip[] = eligible.map((src) => ({
      ...JSON.parse(JSON.stringify(src)),
      id: uid('clip'),
      startTime: Math.max(0, baseTime + (src.startTime - minStart))
    }));
    const newIds = pasted.map((c) => c.id);
    set({
      clips: preventTitleOverlaps([...s.clips, ...pasted]),
      selectedClipIds: newIds,
      selectedClipId: newIds[newIds.length - 1] ?? null,
      activeFocus: 'timeline'
    });
    persistAutosave(get());
    s.showToast(`${tr(s.lang, 'toastClipsPasted')} ${pasted.length}`);
  },

  clearAllSubtitles: () => {
    const s = get();
    const removable = s.clips.filter((c) => c.trackId.startsWith('T') && !s.tracks[c.trackId]?.locked);
    if (removable.length === 0) return;
    s.pushHistory();
    const removeSet = new Set(removable.map((c) => c.id));
    const nextClips = s.clips.filter((c) => !removeSet.has(c.id));
    const nextSelIds = s.selectedClipIds.filter((id) => !removeSet.has(id));
    set({
      clips: nextClips,
      selectedClipIds: nextSelIds,
      selectedClipId: nextSelIds.length > 0 ? nextSelIds[nextSelIds.length - 1] : null
    });
    persistAutosave(get());
    s.showToast(tr(s.lang, 'toastAllSubsDeleted'));
  },

  moveClip: (clipId, newStartTime, commit = false, targetTrackId) => {
    const s = get();
    const selfClip = s.clips.find((c) => c.id === clipId);
    if (!selfClip || s.tracks[selfClip.trackId]?.locked) return;
    if (commit) s.pushHistory();
    let targetStart = Math.max(0, newStartTime);
    let snappedAt: number | null = null;
    if (s.snapEnabled) {
      const snapPoints = [0, s.currentTime];
      s.clips.forEach((c) => {
        if (c.id !== clipId) snapPoints.push(c.startTime, c.startTime + c.duration);
      });
      const dur = selfClip.duration ?? 0;
      for (const sp of snapPoints) {
        if (Math.abs(targetStart - sp) < 0.18) {
          targetStart = sp;
          snappedAt = sp;
          break;
        }
        if (Math.abs(targetStart + dur - sp) < 0.18) {
          targetStart = Math.max(0, sp - dur);
          snappedAt = sp;
          break;
        }
      }
    }
    set({
      activeSnapTime: snappedAt,
      clips: preventTitleOverlaps(s.clips.map((c) => {
        if (c.id !== clipId) return c;
        let nextTrack = c.trackId;
        if (
          targetTrackId &&
          s.tracks[targetTrackId] &&
          !s.tracks[targetTrackId].locked &&
          s.tracks[c.trackId]?.kind === s.tracks[targetTrackId].kind
        ) {
          nextTrack = targetTrackId;
        }
        return { ...c, startTime: targetStart, trackId: nextTrack };
      }))
    });
    if (commit) persistAutosave(get());
  },

  moveSelectedClips: (anchorClipId, newAnchorStart, origPositions, commit = false, targetTrackId) => {
    const s = get();
    const activeIds = (s.selectedClipIds.includes(anchorClipId)
      ? s.selectedClipIds
      : [anchorClipId]
    ).filter((id) => {
      const c = s.clips.find((x) => x.id === id);
      return c && !s.tracks[c.trackId]?.locked;
    });
    if (activeIds.length === 0) return;
    if (activeIds.length === 1) {
      s.moveClip(activeIds[0], newAnchorStart, commit, targetTrackId);
      return;
    }
    if (commit) s.pushHistory();
    const anchorOrig =
      origPositions[anchorClipId] ??
      s.clips.find((c) => c.id === anchorClipId)?.startTime ??
      0;
    let delta = newAnchorStart - anchorOrig;
    let minStart = Infinity;
    for (const id of activeIds) {
      const orig = origPositions[id] ?? s.clips.find((c) => c.id === id)?.startTime ?? 0;
      if (orig < minStart) minStart = orig;
    }
    if (minStart !== Infinity && minStart + delta < 0) {
      delta = -minStart;
    }
    const activeSet = new Set(activeIds);
    set({
      clips: preventTitleOverlaps(
        s.clips.map((c) => {
          if (!activeSet.has(c.id)) return c;
          const orig = origPositions[c.id] ?? c.startTime;
          return { ...c, startTime: Math.max(0, orig + delta) };
        })
      )
    });
    if (commit) persistAutosave(get());
  },

  trimClip: (clipId, edge, deltaSec, commit = false) => {
    const s = get();
    const selfClip = s.clips.find((c) => c.id === clipId);
    if (!selfClip || s.tracks[selfClip.trackId]?.locked) return;
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId) return c;
        if (edge === 'right') {
          return { ...c, duration: Math.max(0.25, c.duration + deltaSec) };
        }
        const clampedDelta = Math.max(-c.startTime, Math.min(c.duration - 0.25, deltaSec));
        return {
          ...c,
          startTime: c.startTime + clampedDelta,
          duration: c.duration - clampedDelta,
          inPoint: Math.max(0, c.inPoint + clampedDelta * c.speed)
        };
      })
    });
    if (commit) persistAutosave(get());
  },

  setClipSpeed: (clipId, speed) => {
    const s = get();
    s.pushHistory();
    const clamped = Math.max(0.25, Math.min(4, speed));
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId) return c;
        const origContent = c.duration * c.speed;
        return { ...c, speed: clamped, duration: Math.max(0.25, origContent / clamped) };
      })
    });
    persistAutosave(get());
  },

  setClipTransition: (clipId, side, cfg) => {
    const s = get();
    s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId) return c;
        return side === 'in'
          ? { ...c, transitionIn: { ...c.transitionIn, ...cfg } }
          : { ...c, transitionOut: { ...c.transitionOut, ...cfg } };
      })
    });
    persistAutosave(get());
  },

  setClipAudio: (clipId, patch, commit = false) => {
    if (commit) get().pushHistory();
    set((s) => ({
      clips: s.clips.map((c) => (c.id === clipId ? { ...c, audio: { ...c.audio, ...patch } } : c))
    }));
    if (commit) persistAutosave(get());
  },

  updateClipTransform: (clipId, patch, commit = false) => {
    const s = get();
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId) return c;
        const updatedTransform = { ...c.transform, ...patch };
        const localTime = Math.max(0, s.currentTime - c.startTime);
        const nearIdx = c.keyframes.findIndex((k) => Math.abs(k.time - localTime) <= 0.1);
        let nextKfs = c.keyframes;
        if (nearIdx >= 0) {
          const kfPatch: Partial<Pick<TransformState, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>> = {};
          (['x', 'y', 'scale', 'rotation', 'opacity'] as const).forEach((k) => {
            if (patch[k] !== undefined) kfPatch[k] = patch[k];
          });
          if (Object.keys(kfPatch).length > 0) {
            nextKfs = c.keyframes.map((k, idx) =>
              idx === nearIdx ? { ...k, transform: { ...k.transform, ...kfPatch } } : k
            );
          }
        }
        return { ...c, transform: updatedTransform, keyframes: nextKfs };
      })
    });
    if (commit) persistAutosave(get());
  },

  resetClipTransform: (clipId) => {
    const s = get();
    s.pushHistory();
    set({
      clips: s.clips.map((c) =>
        c.id === clipId ? { ...c, transform: createDefaultTransform(), keyframes: [] } : c
      )
    });
    persistAutosave(get());
  },

  updateClipChromaKey: (clipId, patch, commit = false) => {
    const s = get();
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) =>
        c.id === clipId ? { ...c, chromaKey: { ...c.chromaKey, ...patch } } : c
      )
    });
    if (commit) persistAutosave(get());
  },

  updateClipAnimation: (clipId, patch, commit = false) => {
    const s = get();
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) =>
        c.id === clipId
          ? { ...c, animation: { ...createDefaultClipAnimation(), ...(c.animation || {}), ...patch } }
          : c
      )
    });
    if (commit) persistAutosave(get());
  },

  toggleKeyframeAtPlayhead: (clipId, prop) => {
    const s = get();
    s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId) return c;
        const localTime = Math.max(0, Math.min(c.duration, s.currentTime - c.startTime));
        const idx = c.keyframes.findIndex((k) => Math.abs(k.time - localTime) <= 0.08);
        if (idx >= 0) {
          const existing = c.keyframes[idx];
          if (existing.transform[prop] !== undefined) {
            const rest = { ...existing.transform };
            delete rest[prop];
            if (Object.keys(rest).length === 0) {
              return { ...c, keyframes: c.keyframes.filter((_, i) => i !== idx) };
            }
            return { ...c, keyframes: c.keyframes.map((k, i) => (i === idx ? { ...k, transform: rest } : k)) };
          }
          return {
            ...c,
            keyframes: c.keyframes.map((k, i) =>
              i === idx ? { ...k, transform: { ...k.transform, [prop]: c.transform[prop] } } : k
            )
          };
        }
        return {
          ...c,
          keyframes: [
            ...c.keyframes,
            {
              id: uid('kf'),
              time: localTime,
              easing: 'easeInOut' as const,
              transform: { [prop]: c.transform[prop] }
            }
          ].sort((a, b) => a.time - b.time)
        };
      })
    });
    persistAutosave(get());
  },

  updateClipColor: (clipId, patch, commit = false) => {
    const s = get();
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) =>
        c.id === clipId ? { ...c, colorGrade: { ...c.colorGrade, ...patch } } : c
      )
    });
    if (commit) persistAutosave(get());
  },

  applyColorPreset: (presetId, targetClipId) => {
    const s = get();
    const def = COLOR_PRESET_DEFS.find((p) => p.id === presetId);
    if (!def) return;
    s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (!c.trackId.startsWith('V')) return c;
        if (targetClipId && targetClipId !== 'all' && c.id !== targetClipId) return c;
        return { ...c, colorGrade: { ...createDefaultColorGrade(), ...def.patch } };
      })
    });
    persistAutosave(get());
    s.showToast(`Стиль «${def.label}» применён`);
  },

  resetClipColor: (clipId) => {
    const s = get();
    s.pushHistory();
    set({
      clips: s.clips.map((c) => (c.id === clipId ? { ...c, colorGrade: createDefaultColorGrade() } : c))
    });
    persistAutosave(get());
  },

  copyGradeToAllClips: (sourceClipId) => {
    const s = get();
    const src = s.clips.find((c) => c.id === sourceClipId);
    if (!src) return;
    s.pushHistory();
    set({
      clips: s.clips.map((c) =>
        c.trackId.startsWith('V')
          ? { ...c, colorGrade: JSON.parse(JSON.stringify(src.colorGrade)) }
          : c
      )
    });
    persistAutosave(get());
    s.showToast('Цветокор скопирован на все видеоклипы');
  },

  applyVoiceCleanupPreset: (level) => {
    const lv = Math.max(0, Math.min(1, level));
    set((s) => ({
      tracks: {
        ...s.tracks,
        A2: {
          ...s.tracks.A2,
          audio: {
            ...s.tracks.A2.audio,
            denoiseAmount: lv,
            highPassHz: lv > 0.2 ? 80 : 0,
            compressorPreset: lv > 0.55 ? 'voice' : lv > 0.15 ? 'punchy' : 'off',
            normalizeTargetLufs: lv > 0.35 ? -14 : null,
            eq: {
              lowGain: -2 * lv,
              lowMidGain: -1.5 * lv,
              highMidGain: 4.5 * lv,
              highGain: 2.5 * lv
            }
          }
        },
        V1: {
          ...s.tracks.V1,
          audio: {
            ...s.tracks.V1.audio,
            denoiseAmount: lv,
            highPassHz: lv > 0.2 ? 80 : 0,
            compressorPreset: lv > 0.55 ? 'voice' : 'off'
          }
        }
      }
    }));
  },

  autoCutSilence: () => {
    const s = get();
    const assetsMap = new Map(s.assets.map((a) => [a.id, a]));
    let removedSec = 0;
    const nextClips: TimelineClip[] = [];
    let changed = false;

    for (const clip of s.clips) {
      if (clip.trackId.startsWith('T')) {
        nextClips.push(clip);
        continue;
      }
      const asset = clip.assetId ? assetsMap.get(clip.assetId) : undefined;
      if (!asset?.waveform || asset.waveform.length === 0) {
        nextClips.push(clip);
        continue;
      }
      const ranges = detectNonSilentRanges(clip, asset);
      if (!ranges || (ranges.length === 1 && ranges[0].endOffset - ranges[0].startOffset >= clip.duration - 0.15)) {
        nextClips.push(clip);
        continue;
      }
      changed = true;
      let cursor = clip.startTime;
      for (const r of ranges) {
        const dur = Math.max(0.25, r.endOffset - r.startOffset);
        nextClips.push({
          ...JSON.parse(JSON.stringify(clip)),
          id: uid('cut'),
          startTime: cursor,
          duration: dur,
          inPoint: clip.inPoint + r.startOffset * clip.speed
        });
        cursor += dur;
      }
      removedSec += Math.max(0, clip.duration - (cursor - clip.startTime));
    }

    if (changed) {
      s.pushHistory();
      set({ clips: nextClips });
      s.showToast(`Удалено ${removedSec.toFixed(1)} сек пауз тишины`);
    } else {
      s.showToast('Длинных пауз тишины не найдено (загрузите аудио/голос)');
    }
    return removedSec;
  },

  updateClipTitle: (clipId, patch, commit = false) => {
    const s = get();
    if (commit) s.pushHistory();
    set({
      clips: s.clips.map((c) => {
        if (c.id !== clipId || !c.titleStyle) return c;
        const nextStyle = { ...c.titleStyle, ...patch };
        return {
          ...c,
          name: patch.text !== undefined ? patch.text.slice(0, 18) || 'Титр' : c.name,
          titleStyle: nextStyle
        };
      })
    });
    if (commit) persistAutosave(get());
  },

  updateTitleStyleEverywhere: (clipId, patch, applyToAll, labelForToast, commit = true) => {
    const s = get();
    if (commit) s.pushHistory();
    const { text: _ignore, ...stylePatch } = patch;
    set({
      clips: s.clips.map((c) => {
        if (!c.titleStyle) return c;
        if (applyToAll ? !c.trackId.startsWith('T') : c.id !== clipId) return c;
        return {
          ...c,
          titleStyle: { ...c.titleStyle, ...stylePatch, text: c.titleStyle.text }
        };
      })
    });
    if (commit) persistAutosave(get());
    if (labelForToast) {
      s.showToast(
        applyToAll
          ? `Выбран стиль «${labelForToast}» для всех субтитров`
          : `Выбран стиль «${labelForToast}»`
      );
    }
  },

  updateTrackAudio: (trackId, patch, commit = false) => {
    if (commit) get().pushHistory();
    set((s) => ({
      tracks: {
        ...s.tracks,
        [trackId]: {
          ...s.tracks[trackId],
          audio: { ...s.tracks[trackId].audio, ...patch }
        }
      }
    }));
    if (commit) persistAutosave(get());
  },

  toggleTrackHidden: (trackId) => {
    set((s) => ({
      tracks: {
        ...s.tracks,
        [trackId]: { ...s.tracks[trackId], hidden: !s.tracks[trackId].hidden }
      }
    }));
  },

  toggleTrackLocked: (trackId) => {
    const s = get();
    const track = s.tracks[trackId];
    if (!track) return;
    const nextLocked = !track.locked;
    const nextTracks = {
      ...s.tracks,
      [trackId]: { ...track, locked: nextLocked }
    };
    let nextSelIds = s.selectedClipIds;
    let nextSelId = s.selectedClipId;
    if (nextLocked) {
      const lockedClipIds = new Set(s.clips.filter((c) => c.trackId === trackId).map((c) => c.id));
      nextSelIds = s.selectedClipIds.filter((id) => !lockedClipIds.has(id));
      nextSelId = nextSelIds.length > 0 ? nextSelIds[nextSelIds.length - 1] : null;
    }
    set({
      tracks: nextTracks,
      selectedClipIds: nextSelIds,
      selectedClipId: nextSelId
    });
    s.showToast(nextLocked ? `${trackId}: ${tr(s.lang, 'toastTrackLocked')}` : `${trackId}: ${tr(s.lang, 'toastTrackUnlocked')}`);
  },

  applyAiEditPlan: (plan) => {
    const s = get();
    s.pushHistory();

    for (const action of plan.actions) {
      const cur = get();
      if (action.type === 'set_aspect' && action.aspect) {
        set({ aspectPreset: action.aspect, showSafeZone: false });
      } else if (action.type === 'set_color_preset' && action.preset) {
        const def = COLOR_PRESET_DEFS.find((p) => p.id === action.preset);
        if (def) {
          set({
            clips: cur.clips.map((c) =>
              c.trackId === 'V1' || c.trackId === 'V2'
                ? { ...c, colorGrade: { ...createDefaultColorGrade(), ...def.patch } }
                : c
            )
          });
        }
      } else if (action.type === 'set_transitions' && action.transitionType) {
        const dur = Math.max(0.15, Math.min(1.5, action.transitionDuration ?? 0.45));
        set({
          clips: cur.clips.map((c) =>
            c.trackId === 'V1'
              ? { ...c, transitionIn: { type: action.transitionType!, duration: dur } }
              : c
          )
        });
      } else if (action.type === 'add_sfx_on_cuts' && action.sfxId) {
        const v1 = cur.clips.filter((c) => c.trackId === 'V1').sort((a, b) => a.startTime - b.startTime);
        v1.forEach((c, idx) => {
          if (idx > 0 || action.sfxId === 'subHit') {
            get().addSfxClip(action.sfxId!, Math.max(0, c.startTime - 0.12));
          }
        });
      } else if (action.type === 'set_voice_cleanup') {
        get().applyVoiceCleanupPreset(action.cleanupLevel ?? 0.75);
        if (action.autoDucking !== undefined) set({ autoDucking: action.autoDucking });
      } else if (action.type === 'remove_silence') {
        get().autoCutSilence();
      } else if (action.type === 'set_speed' && action.speed) {
        const spd = Math.max(0.5, Math.min(3, action.speed));
        set({
          clips: cur.clips.map((c) =>
            c.trackId === 'V1' ? { ...c, speed: spd, duration: Math.max(0.3, (c.duration * c.speed) / spd) } : c
          )
        });
      } else if (action.type === 'auto_pace_cuts' && action.beatSec) {
        const beat = Math.max(1, action.beatSec);
        const expanded: TimelineClip[] = [];
        for (const c of cur.clips) {
          if (c.trackId !== 'V1' || c.duration <= beat * 1.45) {
            expanded.push(c);
            continue;
          }
          let offset = 0;
          while (offset < c.duration - 0.4) {
            const d = Math.min(beat, c.duration - offset);
            expanded.push({
              ...JSON.parse(JSON.stringify(c)),
              id: uid('beat'),
              startTime: c.startTime + offset,
              duration: d,
              inPoint: c.inPoint + offset * c.speed
            });
            offset += d;
          }
        }
        set({ clips: expanded });
      } else if (action.type === 'add_subtitles' && Array.isArray(action.subtitles)) {
        const subs: TimelineClip[] = action.subtitles.map((sub) => ({
          id: uid('aisub'),
          trackId: 'T1',
          name: sub.text.slice(0, 16),
          startTime: Math.max(0, sub.startTime),
          duration: Math.max(0.5, sub.duration || 2),
          inPoint: 0,
          speed: 1,
          colorGrade: createDefaultColorGrade(),
          chromaKey: createDefaultChromaKey(),
          transform: { ...createDefaultTransform(), y: 0.56 },
          keyframes: [],
          transitionIn: { type: 'none', duration: 0 },
          transitionOut: { type: 'none', duration: 0 },
          titleStyle: {
            ...createDefaultTitleStyle(sub.text),
            animation: sub.highlight !== false ? 'reelsHighlight' : 'pop',
            fontSize: 60
          },
          audio: createDefaultAudioClip()
        }));
        set({ clips: [...get().clips, ...subs] });
      }
    }

    set({ lastAiSummary: plan.summary });
    persistAutosave(get());
    get().showToast('ИИ-монтаж применён! Ctrl+Z — отменить всё');
  },

  getTotalDuration: () => {
    const clips = get().clips;
    if (clips.length === 0) return 10;
    return Math.max(2, clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0));
  },

  loadDemoProject: () => {
    const demo = buildDemoData();
    mediaManager.clearElementCachesForAsset();
    set({
      projectName: demo.projectName,
      assets: demo.assets,
      clips: demo.clips,
      tracks: demo.tracks,
      trackOrder: ['T1', 'V2', 'V1', 'A1', 'A2'],
      currentTime: 1.2,
      isPlaying: false,
      selectedClipId: 'clip_demo_1',
      selectedClipIds: ['clip_demo_1'],
      selectedAssetIds: [],
      activeFocus: 'timeline',
      clipboardClips: [],
      selectedTrackId: 'V1',
      historyPast: [],
      historyFuture: [],
      lastAiSummary: null
    });
    pruneUnusedMediaRecords([]).catch(() => {});
    void get().saveProjectNow();
    get().showToast(tr(get().lang, 'toastDemoProjectLoaded'));
  },

  createEmptyProject: () => {
    mediaManager.pauseAll();
    mediaManager.clearElementCachesForAsset();
    set({
      projectName: 'Новый проект',
      assets: [],
      clips: [],
      tracks: createDefaultTracks(),
      trackOrder: ['T1', 'V2', 'V1', 'A1', 'A2'],
      currentTime: 0,
      isPlaying: false,
      selectedClipId: null,
      selectedClipIds: [],
      selectedAssetIds: [],
      activeFocus: 'timeline',
      clipboardClips: [],
      selectedTrackId: 'V1',
      historyPast: [],
      historyFuture: [],
      lastAiSummary: null,
      activeSnapTime: null
    });
    pruneUnusedMediaRecords([]).catch(() => {});
    void get().saveProjectNow();
    get().showToast(tr(get().lang, 'toastEmptyProjectCreated'));
  },

  clearAppCache: async (includeLutsAndKeys) => {
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    set({ projectHydrated: false });
    mediaManager.pauseAll();
    mediaManager.clearElementCachesForAsset();

    await clearAppCacheStorage({ includeLutsAndKeys });

    const demo = buildDemoData();
    const patch: Partial<EditorStore> = {
      projectName: demo.projectName,
      aspectPreset: '16:9',
      assets: demo.assets,
      clips: demo.clips,
      tracks: demo.tracks,
      trackOrder: ['T1', 'V2', 'V1', 'A1', 'A2'],
      currentTime: 1.2,
      isPlaying: false,
      selectedClipId: 'clip_demo_1',
      selectedClipIds: ['clip_demo_1'],
      selectedAssetIds: [],
      activeFocus: 'timeline',
      clipboardClips: [],
      selectedTrackId: 'V1',
      historyPast: [],
      historyFuture: [],
      lastAiSummary: null,
      activeSnapTime: null,
      saveStatus: 'saved'
    };
    if (includeLutsAndKeys) {
      patch.luts = createBuiltinLuts();
      patch.aiConfig = { provider: 'copyPaste', apiKey: '', model: DEFAULT_FREE_MODELS.gemini };
    }
    set(patch);
    prevAutosaveRefs = {
      projectName: demo.projectName,
      aspectPreset: '16:9',
      tracks: demo.tracks,
      trackOrder: ['T1', 'V2', 'V1', 'A1', 'A2'],
      clips: demo.clips,
      assets: demo.assets
    };
    set({ projectHydrated: true });
    get().showToast(tr(get().lang, 'toastCacheCleared'));
  },

  flushProjectSync: () => {
    if (!get().projectHydrated) return;
    persistAutosave(get());
  },

  saveProjectNow: async () => {
    const snap = buildPersistableSnapshot(get());
    set({ saveStatus: 'saving' });
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(snap));
    } catch {
      // ignore localStorage quota errors; IndexedDB still saves full snapshot
    }
    try {
      await saveProjectToDb(snap);
      set({ saveStatus: 'saved' });
    } catch {
      set({ saveStatus: 'error' });
    }
  },

  hydrateSavedProject: async () => {
    if (get().projectHydrated) return;
    let snap: ProjectSnapshot | null = await loadProjectFromDb();
    if (!snap) {
      try {
        const raw = localStorage.getItem(AUTOSAVE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as ProjectSnapshot;
          if (parsed && Array.isArray(parsed.clips) && parsed.tracks) {
            snap = parsed;
          }
        }
      } catch {
        snap = null;
      }
    }

    if (!snap || !Array.isArray(snap.clips) || !snap.tracks) {
      set({ projectHydrated: true, saveStatus: 'saved' });
      return;
    }

    const demoPool = buildDemoData().assets;
    const restoredAssets: MediaAsset[] = [];

    if (Array.isArray(snap.activeDemoAssetIds)) {
      const keep = new Set(snap.activeDemoAssetIds);
      for (const d of demoPool) {
        if (keep.has(d.id)) restoredAssets.push({ ...d, storageMode: 'demo' });
      }
    } else {
      // Legacy snapshot fallback: keep demo assets referenced by clips
      const usedIds = new Set(snap.clips.map((c) => c.assetId).filter(Boolean));
      for (const d of demoPool) {
        if (usedIds.has(d.id)) restoredAssets.push({ ...d, storageMode: 'demo' });
      }
    }

    if (Array.isArray(snap.gostinAssets)) {
      for (const sfx of snap.gostinAssets) {
        if (sfx.id.startsWith('sfx_synth_')) {
          const sfxId = sfx.id.replace('sfx_synth_', '') as SfxPresetId;
          try {
            const gen = getOrGenerateSfx(sfxId);
            restoredAssets.push({
              ...sfx,
              url: gen.url,
              waveform: gen.waveform,
              duration: gen.duration,
              missing: false,
              needsPermission: false,
              storageMode: 'sfx'
            });
          } catch {
            // ignore unknown synth SFX
          }
        } else if (sfx.url && !sfx.url.startsWith('blob:')) {
          restoredAssets.push({
            ...sfx,
            url: sfx.url.startsWith('/sfx/') ? `.${sfx.url}` : sfx.url,
            missing: false,
            needsPermission: false,
            storageMode: 'sfx'
          });
        }
      }
    }

    let offlineCount = 0;
    let needsPermCount = 0;
    if (Array.isArray(snap.assetsMeta) && snap.assetsMeta.length > 0) {
      const records = await getAllMediaRecordsFromDb();
      for (const meta of snap.assetsMeta) {
        const rec = records.get(meta.id);
        if (rec?.mode === 'handle' && rec.handle) {
          let perm: 'granted' | 'denied' | 'prompt' = 'prompt';
          try {
            perm = (await rec.handle.queryPermission?.({ mode: 'read' })) ?? 'prompt';
          } catch {
            perm = 'prompt';
          }
          if (perm === 'granted') {
            try {
              const file = await rec.handle.getFile();
              const url = URL.createObjectURL(file);
              restoredAssets.push({
                ...meta,
                url,
                missing: false,
                needsPermission: false,
                storageMode: 'handle',
                sizeBytes: file.size
              });
              continue;
            } catch {
              // file moved or inaccessible
            }
          }
          offlineCount++;
          needsPermCount++;
          restoredAssets.push({
            ...meta,
            url: '',
            missing: true,
            needsPermission: true,
            storageMode: 'handle'
          });
        } else if (rec?.mode === 'blob' && rec.blob) {
          const url = URL.createObjectURL(rec.blob);
          restoredAssets.push({
            ...meta,
            url,
            missing: false,
            needsPermission: false,
            storageMode: 'idb'
          });
        } else {
          offlineCount++;
          restoredAssets.push({
            ...meta,
            url: '',
            missing: true,
            needsPermission: false,
            storageMode: 'session'
          });
        }
      }
    }

    const rawTracks = snap.tracks && Object.keys(snap.tracks).length > 0 ? snap.tracks : createDefaultTracks();
    const tracks: Record<TrackId, TrackState> = {};
    for (const [k, v] of Object.entries(rawTracks)) {
      tracks[k] = { ...v, audio: v.audio || createDefaultTrackAudio(), locked: Boolean(v.locked), hidden: Boolean(v.hidden) };
    }
    const trackOrder = Array.isArray(snap.trackOrder) && snap.trackOrder.length > 0
      ? snap.trackOrder.filter((id) => Boolean(tracks[id]))
      : Object.keys(tracks);
    for (const k of Object.keys(tracks)) {
      if (!trackOrder.includes(k)) trackOrder.push(k);
    }

    const clips: TimelineClip[] = snap.clips.map((c) => ({
      ...c,
      chromaKey: c.chromaKey || createDefaultChromaKey(),
      audio: c.audio || createDefaultAudioClip(),
      transitionIn: c.transitionIn || { type: 'none', duration: 0.4 },
      transitionOut: c.transitionOut || { type: 'none', duration: 0.4 },
      transform: c.transform || createDefaultTransform(),
      colorGrade: c.colorGrade || createDefaultColorGrade(),
      keyframes: Array.isArray(c.keyframes) ? c.keyframes : []
    }));

    set({
      projectName: snap.projectName || 'Проект',
      aspectPreset: snap.aspectPreset || '16:9',
      tracks,
      trackOrder,
      clips,
      assets: restoredAssets,
      currentTime: 0,
      isPlaying: false,
      selectedClipId: clips[0]?.id ?? null,
      selectedClipIds: clips[0]?.id ? [clips[0].id] : [],
      selectedAssetIds: [],
      selectedTrackId: trackOrder.includes('V1') ? 'V1' : trackOrder[0] || 'V1',
      historyPast: [],
      historyFuture: [],
      projectHydrated: true,
      saveStatus: 'saved'
    });

    if (offlineCount > 0) {
      get().showToast(
        needsPermCount > 0
          ? `${tr(get().lang, 'toastProjectRestoredPerm')} (${needsPermCount})`
          : `${tr(get().lang, 'toastProjectRestoredOffline')} ${offlineCount}`
      );
    }
  },

  relinkMediaAsset: async (assetId, file, handle) => {
    const s = get();
    const existing = s.assets.find((a) => a.id === assetId);
    if (!existing) return;
    if (existing.url && existing.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(existing.url); } catch { /* ignore */ }
    }
    const url = URL.createObjectURL(file);
    let storageMode: MediaAsset['storageMode'] = 'session';
    if (handle) {
      storageMode = await saveMediaHandleToDb(assetId, file, handle);
    } else {
      storageMode = await saveMediaBlobToDb(assetId, file);
    }
    set((st) => ({
      assets: st.assets.map((a) =>
        a.id === assetId
          ? {
              ...a,
              url,
              missing: false,
              needsPermission: false,
              storageMode,
              sizeBytes: file.size
            }
          : a
      )
    }));
    mediaManager.clearElementCachesForAsset(assetId);
    void get().saveProjectNow();
    get().showToast(`${tr(get().lang, 'toastFileLinked')} ${file.name}`);
  },

  reconnectAllStoredHandles: async () => {
    const targets = get().assets.filter((a) => a.needsPermission);
    let reconnected = 0;
    const updates = new Map<string, { url: string; sizeBytes: number }>();
    for (const asset of targets) {
      const file = await requestStoredHandlePermission(asset.id);
      if (file) {
        if (asset.url && asset.url.startsWith('blob:')) {
          try { URL.revokeObjectURL(asset.url); } catch { /* ignore */ }
        }
        updates.set(asset.id, { url: URL.createObjectURL(file), sizeBytes: file.size });
        reconnected++;
      }
    }
    if (reconnected > 0) {
      set((st) => ({
        assets: st.assets.map((a) => {
          const u = updates.get(a.id);
          return u
            ? { ...a, url: u.url, sizeBytes: u.sizeBytes, missing: false, needsPermission: false, storageMode: 'handle' }
            : a;
        })
      }));
      updates.forEach((_v, id) => mediaManager.clearElementCachesForAsset(id));
      void get().saveProjectNow();
      get().showToast(`${tr(get().lang, 'toastHandlesReconnected')} ${reconnected}`);
    } else if (targets.length > 0) {
      get().showToast(tr(get().lang, 'toastHandlesDenied'));
    }
    return reconnected;
  },

  exportProjectJson: () => {
    const s = get();
    return JSON.stringify({ version: 2, ...cloneSnapshot(s) }, null, 2);
  },

  importProjectJson: (json) => {
    try {
      const parsed = JSON.parse(json) as Partial<ProjectSnapshot>;
      if (!parsed || !Array.isArray(parsed.clips) || !parsed.tracks) return false;
      set({
        projectName: parsed.projectName || 'Импортированный проект',
        aspectPreset: parsed.aspectPreset || '16:9',
        tracks: parsed.tracks,
        clips: parsed.clips.map((c) => ({
          ...c,
          chromaKey: c.chromaKey || createDefaultChromaKey()
        })),
        currentTime: 0,
        isPlaying: false,
        selectedClipId: parsed.clips[0]?.id ?? null,
        selectedClipIds: parsed.clips[0]?.id ? [parsed.clips[0].id] : []
      });
      get().showToast('Проект успешно открыт');
      return true;
    } catch {
      return false;
    }
  }
}));

// Module-level debounced autosave (650ms) watching core project state only after hydration
let autosaveTimer: number | null = null;
let prevAutosaveRefs: {
  projectName: string;
  aspectPreset: AspectPreset;
  tracks: Record<TrackId, TrackState>;
  trackOrder: TrackId[];
  clips: TimelineClip[];
  assets: MediaAsset[];
} | null = null;

useEditorStore.subscribe((state) => {
  if (!state.projectHydrated) {
    prevAutosaveRefs = null;
    return;
  }
  if (!prevAutosaveRefs) {
    prevAutosaveRefs = {
      projectName: state.projectName,
      aspectPreset: state.aspectPreset,
      tracks: state.tracks,
      trackOrder: state.trackOrder,
      clips: state.clips,
      assets: state.assets
    };
    return;
  }
  const changed =
    prevAutosaveRefs.projectName !== state.projectName ||
    prevAutosaveRefs.aspectPreset !== state.aspectPreset ||
    prevAutosaveRefs.tracks !== state.tracks ||
    prevAutosaveRefs.trackOrder !== state.trackOrder ||
    prevAutosaveRefs.clips !== state.clips ||
    prevAutosaveRefs.assets !== state.assets;
  if (!changed) return;

  prevAutosaveRefs = {
    projectName: state.projectName,
    aspectPreset: state.aspectPreset,
    tracks: state.tracks,
    trackOrder: state.trackOrder,
    clips: state.clips,
    assets: state.assets
  };

  if (state.saveStatus !== 'saving') {
    useEditorStore.setState({ saveStatus: 'saving' });
  }
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    autosaveTimer = null;
    void useEditorStore.getState().saveProjectNow();
  }, 650);
});
