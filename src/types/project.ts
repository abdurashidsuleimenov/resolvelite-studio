export type WorkspacePage = 'edit' | 'color' | 'fairlight' | 'titles' | 'ai' | 'deliver';

export type UiMode = 'simple' | 'pro';

export type ProxyScale = 0.125 | 0.25 | 0.5 | 1;

export type AspectPreset = '16:9' | '9:16' | '1:1';

export type TrackId = string;

export type MediaKind = 'video' | 'image' | 'audio' | 'procedural';

export type ProceduralPreset = 'sunsetRoad' | 'neonPortrait' | 'colorChart' | 'greenScreenHost';

export type TransitionType =
  | 'none'
  | 'fade'
  | 'dissolve'
  | 'wipeLeft'
  | 'zoomIn'
  | 'zoomOut'
  | 'whipSlide'
  | 'glitchFlash';

export type EntranceAnimType =
  | 'none'
  | 'fadeEase'
  | 'popBounce'
  | 'slideUpEase'
  | 'slideDownEase'
  | 'slideLeftEase'
  | 'zoomEase';

export type LoopAnimType = 'none' | 'floatAir' | 'wiggle' | 'pendulum' | 'pulse' | 'shake';

export type ExitAnimType = 'none' | 'fadeEase' | 'slideDownEase' | 'zoomOutEase' | 'popOut';

export interface ClipAnimationConfig {
  entrance: EntranceAnimType;
  entranceDuration: number; // seconds
  loop: LoopAnimType;
  loopIntensity: number;    // 0.1..2.0 (default 0.4 = subtle!)
  loopSpeed: number;        // 0.3..3.0 (default 1.0)
  exit: ExitAnimType;
  exitDuration: number;     // seconds
}

export type TitleAnimation = 'none' | 'fade' | 'pop' | 'slideUp' | 'typewriter' | 'reelsHighlight';

export type SubtitleBgMode = 'none' | 'box' | 'wordBox';

export const KAZAKH_SUBTITLE_FONTS: Array<{
  id: string;
  label: string;
  family: string;
  weight: number;
  tag: string;
}> = [
  { id: 'onest', label: 'Onest', family: "'Onest', 'Manrope', sans-serif", weight: 800, tag: 'Чёткий' },
  { id: 'montserrat', label: 'Montserrat', family: "'Montserrat', 'Onest', sans-serif", weight: 900, tag: 'Reels Хит' },
  { id: 'rubik', label: 'Rubik', family: "'Rubik', 'Onest', sans-serif", weight: 800, tag: 'Мягкий' },
  { id: 'oswald', label: 'Oswald', family: "'Oswald', 'Onest', sans-serif", weight: 700, tag: 'Кино' },
  { id: 'exo2', label: 'Exo 2', family: "'Exo 2', 'Onest', sans-serif", weight: 800, tag: 'Динамика' },
  { id: 'manrope', label: 'Manrope', family: "'Manrope', 'Onest', sans-serif", weight: 800, tag: 'Чистый' }
];

export type CompressorPreset = 'off' | 'voice' | 'broadcast' | 'punchy';

export type ScopeMode = 'waveform' | 'parade' | 'histogram';

export type SfxPresetId =
  | 'whoosh'
  | 'pop'
  | 'click'
  | 'bassDrop'
  | 'riser'
  | 'subHit'
  | 'glitch'
  | 'ding';

export type ColorPresetId =
  | 'original'
  | 'tealOrange'
  | 'kodak'
  | 'cleanReels'
  | 'fuji'
  | 'warmGolden'
  | 'noir';

export type AiProviderId = 'copyPaste' | 'gemini' | 'groq' | 'openrouter';

export interface AiProviderConfig {
  provider: AiProviderId;
  apiKey: string;
  model: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  url: string;
  duration: number;
  width: number;
  height: number;
  proceduralPreset?: ProceduralPreset;
  thumbnails?: string[];
  waveform?: number[];
  sizeBytes?: number;
  isDemo?: boolean;
  isSfx?: boolean;
  sourceLabel?: string;
  missing?: boolean;
  needsPermission?: boolean;
  storageMode?: 'handle' | 'idb' | 'demo' | 'sfx' | 'session';
}

export interface ColorWheelValues {
  r: number; // -1..1
  g: number; // -1..1
  b: number; // -1..1
  y: number; // -1..1 master luminance offset
}

export interface CurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface ColorCurves {
  master: CurvePoint[];
  r: CurvePoint[];
  g: CurvePoint[];
  b: CurvePoint[];
}

export interface ColorGrade {
  enabled: boolean;
  lift: ColorWheelValues;
  gamma: ColorWheelValues;
  gain: ColorWheelValues;
  exposure: number;    // -3..3 stops
  contrast: number;    // 0.2..2.0 (default 1)
  pivot: number;       // 0.1..0.9 (default 0.435)
  highlights: number;  // -1..1
  shadows: number;     // -1..1
  temperature: number; // -1..1
  tint: number;        // -1..1
  saturation: number;  // 0..2 (default 1)
  vibrance: number;    // -1..1
  sharpness: number;   // 0..1
  vignette: number;    // 0..1
  curves: ColorCurves;
  lutId: string;       // 'none' or built-in/custom LUT id
  lutIntensity: number;// 0..1
}

export interface ChromaKeyConfig {
  enabled: boolean;
  keyColor: string;         // hex e.g. '#00d15b'
  similarity: number;       // 0..1
  smoothness: number;       // 0..1
  spillSuppression: number; // 0..1
  bgBlur: number;           // 0..1 soft edge/vignette helper
}

export interface TransformState {
  x: number;          // -1..1 normalized offset
  y: number;          // -1..1 normalized offset
  scale: number;      // 0.1..4
  rotation: number;   // degrees -180..180
  opacity: number;    // 0..1
  cropTop: number;    // 0..0.45
  cropBottom: number; // 0..0.45
  cropLeft: number;   // 0..0.45
  cropRight: number;  // 0..0.45
  fitMode?: 'contain' | 'cover';
}

export interface Keyframe {
  id: string;
  time: number; // seconds relative to clip start
  easing: 'linear' | 'easeInOut';
  transform: Partial<Pick<TransformState, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>>;
}

export interface TitleStyle {
  text: string;
  presetId?: string;
  fontFamily: string;
  fontSize: number;     // reference px on 1080p height
  fontWeight: number;   // 400..900
  color: string;
  highlightColor: string;
  strokeColor: string;
  strokeWidth: number;  // 0..14
  bgColor: string;
  bgOpacity: number;    // 0..1
  bgMode?: SubtitleBgMode;
  shadow: boolean;
  align: 'left' | 'center' | 'right';
  animation: TitleAnimation;
  uppercase: boolean;
  paddingX: number;
  paddingY: number;
  borderRadius: number;
}

export interface TransitionConfig {
  type: TransitionType;
  duration: number; // seconds
}

export interface AudioClipSettings {
  volumeDb: number; // -48..+12
  pan: number;      // -1..1
  fadeIn: number;   // seconds
  fadeOut: number;  // seconds
  muted: boolean;
}

export interface EqSettings {
  lowGain: number;     // 80 Hz -12..+12 dB
  lowMidGain: number;  // 350 Hz -12..+12 dB
  highMidGain: number; // 2500 Hz -12..+12 dB
  highGain: number;    // 10000 Hz -12..+12 dB
}

export interface TrackAudioSettings {
  volumeDb: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  eq: EqSettings;
  highPassHz: 0 | 80 | 120;
  denoiseAmount: number; // 0..1
  compressorPreset: CompressorPreset;
  normalizeTargetLufs: -14 | -16 | null;
}

export interface TrackState {
  id: TrackId;
  name: string;
  kind: 'title' | 'video' | 'audio';
  hidden: boolean;
  locked: boolean;
  audio: TrackAudioSettings;
}

export interface TimelineClip {
  id: string;
  trackId: TrackId;
  assetId?: string;
  name: string;
  startTime: number;
  duration: number;
  inPoint: number;
  speed: number;
  colorGrade: ColorGrade;
  chromaKey: ChromaKeyConfig;
  transform: TransformState;
  animation?: ClipAnimationConfig;
  keyframes: Keyframe[];
  transitionIn: TransitionConfig;
  transitionOut: TransitionConfig;
  titleStyle?: TitleStyle;
  audio: AudioClipSettings;
}

export interface LutDefinition {
  id: string;
  name: string;
  size: number;
  data: Uint8Array; // RGBA8: size * size * size * 4
  isCustom?: boolean;
  previewGradient?: string;
}

export interface ExportSettings {
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  videoBitrateMbps: number;
  includeAudio: boolean;
  presetName: string;
}

export interface ProjectSnapshot {
  projectName: string;
  aspectPreset: AspectPreset;
  tracks: Record<TrackId, TrackState>;
  trackOrder?: TrackId[];
  clips: TimelineClip[];
  assetsMeta?: MediaAsset[];
  activeDemoAssetIds?: string[];
  gostinAssets?: MediaAsset[];
  savedAt?: number;
}

export function createDefaultColorWheel(): ColorWheelValues {
  return { r: 0, g: 0, b: 0, y: 0 };
}

export function createDefaultCurves(): ColorCurves {
  return {
    master: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    b: [{ x: 0, y: 0 }, { x: 1, y: 1 }]
  };
}

export function createDefaultColorGrade(): ColorGrade {
  return {
    enabled: true,
    lift: createDefaultColorWheel(),
    gamma: createDefaultColorWheel(),
    gain: createDefaultColorWheel(),
    exposure: 0,
    contrast: 1,
    pivot: 0.435,
    highlights: 0,
    shadows: 0,
    temperature: 0,
    tint: 0,
    saturation: 1,
    vibrance: 0,
    sharpness: 0,
    vignette: 0,
    curves: createDefaultCurves(),
    lutId: 'none',
    lutIntensity: 1
  };
}

export function createDefaultChromaKey(): ChromaKeyConfig {
  return {
    enabled: false,
    keyColor: '#00d15b',
    similarity: 0.34,
    smoothness: 0.12,
    spillSuppression: 0.58,
    bgBlur: 0
  };
}

export function createDefaultTransform(): TransformState {
  return {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: 1,
    cropTop: 0,
    cropBottom: 0,
    cropLeft: 0,
    cropRight: 0
  };
}

export function createDefaultClipAnimation(): ClipAnimationConfig {
  return {
    entrance: 'none',
    entranceDuration: 0.45,
    loop: 'none',
    loopIntensity: 0.4,
    loopSpeed: 1.0,
    exit: 'none',
    exitDuration: 0.4
  };
}

export function createDefaultTitleStyle(text = 'НОВЫЙ ТИТР'): TitleStyle {
  return {
    text,
    fontFamily: "'Onest', 'Manrope', system-ui, sans-serif",
    fontSize: 64,
    fontWeight: 900,
    color: '#ffffff',
    highlightColor: '#facc15',
    strokeColor: '#000000',
    strokeWidth: 4,
    bgColor: '#0f172a',
    bgOpacity: 0.55,
    bgMode: 'box',
    shadow: true,
    align: 'center',
    animation: 'pop',
    uppercase: true,
    paddingX: 28,
    paddingY: 14,
    borderRadius: 16
  };
}

export function createDefaultAudioClip(): AudioClipSettings {
  return {
    volumeDb: 0,
    pan: 0,
    fadeIn: 0,
    fadeOut: 0,
    muted: false
  };
}

export function createDefaultTrackAudio(): TrackAudioSettings {
  return {
    volumeDb: 0,
    pan: 0,
    muted: false,
    solo: false,
    eq: { lowGain: 0, lowMidGain: 0, highMidGain: 0, highGain: 0 },
    highPassHz: 0,
    denoiseAmount: 0,
    compressorPreset: 'off',
    normalizeTargetLufs: null
  };
}

export function createDefaultTracks(): Record<TrackId, TrackState> {
  return {
    T1: { id: 'T1', name: 'T1 Титры', kind: 'title', hidden: false, locked: false, audio: createDefaultTrackAudio() },
    V2: { id: 'V2', name: 'V2 Оверлей', kind: 'video', hidden: false, locked: false, audio: createDefaultTrackAudio() },
    V1: { id: 'V1', name: 'V1 Видео', kind: 'video', hidden: false, locked: false, audio: createDefaultTrackAudio() },
    A1: { id: 'A1', name: 'A1 Музыка', kind: 'audio', hidden: false, locked: false, audio: createDefaultTrackAudio() },
    A2: { id: 'A2', name: 'A2 Голос / SFX', kind: 'audio', hidden: false, locked: false, audio: createDefaultTrackAudio() }
  };
}

export function getAspectDimensions(preset: AspectPreset): { width: number; height: number } {
  switch (preset) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function detectAspectPreset(width: number, height: number): AspectPreset {
  if (width <= 0 || height <= 0) return '16:9';
  const ratio = width / height;
  if (ratio < 0.82) return '9:16';
  if (ratio <= 1.18) return '1:1';
  return '16:9';
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export const COLOR_PRESET_DEFS: Array<{
  id: ColorPresetId;
  label: string;
  gradient: string;
  patch: Partial<ColorGrade>;
}> = [
  {
    id: 'original',
    label: 'Оригинал',
    gradient: 'linear-gradient(135deg, #272a33, #4c5263)',
    patch: { lutId: 'none', lutIntensity: 0, contrast: 1, saturation: 1, exposure: 0, temperature: 0, vignette: 0, highlights: 0, shadows: 0 }
  },
  {
    id: 'tealOrange',
    label: 'Teal & Orange',
    gradient: 'linear-gradient(135deg, #0b4f60, #1c7c8c, #f97316)',
    patch: { lutId: 'teal-orange', lutIntensity: 0.78, contrast: 1.09, saturation: 1.08, temperature: 0.06, vignette: 0.22 }
  },
  {
    id: 'kodak',
    label: 'Kodak 2383',
    gradient: 'linear-gradient(135deg, #2a1810, #9a4b26, #fde68a)',
    patch: { lutId: 'kodak-2383', lutIntensity: 0.72, contrast: 1.06, saturation: 1.05, shadows: 0.05, vignette: 0.3 }
  },
  {
    id: 'cleanReels',
    label: 'Сочный Reels',
    gradient: 'linear-gradient(135deg, #1d4ed8, #ec4899, #fbbf24)',
    patch: { lutId: 'rec709-punch', lutIntensity: 0.8, contrast: 1.12, vibrance: 0.32, sharpness: 0.22, exposure: 0.08 }
  },
  {
    id: 'fuji',
    label: 'Мягкий Fuji',
    gradient: 'linear-gradient(135deg, #2d4240, #6a8d73, #efe5dc)',
    patch: { lutId: 'fuji-eterna', lutIntensity: 0.78, contrast: 0.96, highlights: -0.1, shadows: 0.14 }
  },
  {
    id: 'warmGolden',
    label: 'Тёплое золото',
    gradient: 'linear-gradient(135deg, #451a03, #d97706, #fef08a)',
    patch: { lutId: 'warm-golden', lutIntensity: 0.75, temperature: 0.18, contrast: 1.05, vignette: 0.18 }
  },
  {
    id: 'noir',
    label: 'Ч/Б Нуар',
    gradient: 'linear-gradient(135deg, #09090b, #52525b, #f4f4f5)',
    patch: { lutId: 'noir-contrast', lutIntensity: 0.95, contrast: 1.24, vignette: 0.42 }
  }
];
