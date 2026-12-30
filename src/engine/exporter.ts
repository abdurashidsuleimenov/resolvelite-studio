import type {
  ExportSettings,
  LutDefinition,
  MediaAsset,
  TimelineClip,
  TrackId,
  TrackState
} from '../types/project';
import { audioEngine } from './audioEngine';
import { evaluateTransformAtTime } from './keyframes';
import { mediaManager } from './mediaManager';
import { renderTitlesOverlay } from './titleRenderer';
import { WebGLVideoRenderer, type RenderLayerInput } from './webglRenderer';

export interface ExportProgress {
  progress: number; // 0..1
  currentTime: number;
  totalDuration: number;
  status: string;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  filename: string;
  mimeType: string;
  engine?: 'webcodecs' | 'mediarecorder';
}

function pickBestMimeType(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' }
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

function resolveClipSource(
  clip: TimelineClip,
  assetsMap: Map<string, MediaAsset>,
  mediaTime: number,
  targetW: number,
  targetH: number,
  overrideVideoMap?: Map<string, HTMLVideoElement>
): { source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement; sw: number; sh: number } | null {
  if (!clip.assetId) return null;
  const asset = assetsMap.get(clip.assetId);
  if (!asset || asset.missing || (!asset.proceduralPreset && !asset.url)) return null;

  let sw = asset.width || targetW;
  let sh = asset.height || targetH;

  if (asset.kind === 'procedural' && asset.proceduralPreset) {
    const c = mediaManager.getProceduralCanvas(asset.proceduralPreset, targetW, targetH, mediaTime);
    return { source: c, sw: c.width, sh: c.height };
  }
  if (asset.kind === 'image') {
    const img = mediaManager.getOrCreateImage(asset);
    return { source: img, sw: img.naturalWidth || sw, sh: img.naturalHeight || sh };
  }
  if (asset.kind === 'video') {
    const v = overrideVideoMap?.get(clip.id) ?? mediaManager.getOrCreateVideo(clip.id, asset);
    return { source: v, sw: v.videoWidth || sw, sh: v.videoHeight || sh };
  }
  return null;
}

function trackNumber(id: string): number {
  const m = id.match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

export function buildRenderLayers(
  clips: TimelineClip[],
  assetsMap: Map<string, MediaAsset>,
  tracks: Record<TrackId, TrackState>,
  luts: LutDefinition[],
  time: number,
  targetW: number,
  targetH: number,
  holdEndFrame = true,
  overrideVideoMap?: Map<string, HTMLVideoElement>
): RenderLayerInput[] {
  // Bottom-to-top Z-order across all dynamic video tracks (V1 -> V2 -> V3 -> ...)
  const videoTracks = Object.values(tracks)
    .filter((tr) => tr.kind === 'video' && !tr.hidden)
    .sort((a, b) => trackNumber(a.id) - trackNumber(b.id));

  const layers: RenderLayerInput[] = [];

  for (const tr of videoTracks) {
    const tid = tr.id;
    let clip = clips.find(
      (c) => c.trackId === tid && time >= c.startTime && time < c.startTime + c.duration
    );
    let isHoldEnd = false;
    if (!clip && holdEndFrame) {
      const ending = clips
        .filter((c) => c.trackId === tid)
        .find((c) => Math.abs(time - (c.startTime + c.duration)) <= 0.05);
      if (ending) {
        clip = ending;
        isHoldEnd = true;
      }
    }
    if (!clip) continue;

    const localTime = isHoldEnd ? Math.max(0, clip.duration - 0.02) : Math.max(0, time - clip.startTime);
    const transInDur = clip.transitionIn.duration || 0;
    const inCrossTransition =
      clip.transitionIn.type !== 'none' &&
      clip.transitionIn.type !== 'fade' &&
      transInDur > 0.01 &&
      localTime < transInDur;

    // True A -> B cross-transition: render outgoing Clip A right underneath Clip B
    if (inCrossTransition) {
      const prevClip = clips
        .filter((c) => c.trackId === tid && c.id !== clip.id)
        .find((c) => Math.abs(c.startTime + c.duration - clip.startTime) < 0.35);
      if (prevClip) {
        const prevMediaTime = Math.max(0, prevClip.inPoint + Math.max(0, prevClip.duration - 0.02) * prevClip.speed);
        const prevRes = resolveClipSource(prevClip, assetsMap, prevMediaTime, targetW, targetH, overrideVideoMap);
        if (prevRes) {
          const prevLut =
            prevClip.colorGrade.lutId !== 'none'
              ? luts.find((l) => l.id === prevClip.colorGrade.lutId) || null
              : null;
          layers.push({
            source: prevRes.source,
            sourceWidth: prevRes.sw,
            sourceHeight: prevRes.sh,
            fitMode: prevClip.transform.fitMode ?? 'contain',
            transform: evaluateTransformAtTime(prevClip, prevClip.duration),
            colorGrade: prevClip.colorGrade,
            chromaKey: prevClip.chromaKey,
            lut: prevLut,
            transitionInType: 'none',
            transitionInProgress: 1,
            transitionOutType: 'none',
            transitionOutProgress: 1
          });
        }
      }
    }

    const mediaTime = clip.inPoint + localTime * clip.speed;
    const res = resolveClipSource(clip, assetsMap, mediaTime, targetW, targetH, overrideVideoMap);
    if (!res) continue;

    const transInProg =
      clip.transitionIn.type !== 'none' && clip.transitionIn.duration > 0.01
        ? Math.min(1, localTime / clip.transitionIn.duration)
        : 1;
    const rem = Math.max(0, clip.duration - localTime);
    const transOutProg =
      clip.transitionOut.type !== 'none' && clip.transitionOut.duration > 0.01
        ? Math.min(1, rem / clip.transitionOut.duration)
        : 1;

    const lut =
      clip.colorGrade.lutId !== 'none'
        ? luts.find((l) => l.id === clip.colorGrade.lutId) || null
        : null;

    layers.push({
      source: res.source,
      sourceWidth: res.sw,
      sourceHeight: res.sh,
      fitMode: clip.transform.fitMode ?? 'contain',
      transform: evaluateTransformAtTime(clip, localTime),
      colorGrade: clip.colorGrade,
      chromaKey: clip.chromaKey,
      lut,
      transitionInType: clip.transitionIn.type,
      transitionInProgress: transInProg,
      transitionOutType: isHoldEnd ? 'none' : clip.transitionOut.type,
      transitionOutProgress: isHoldEnd ? 1 : transOutProg
    });
  }

  return layers;
}

export async function exportTimelineVideo(params: {
  projectName: string;
  settings: ExportSettings;
  clips: TimelineClip[];
  assets: MediaAsset[];
  tracks: Record<TrackId, TrackState>;
  luts: LutDefinition[];
  totalDuration: number;
  autoDucking?: boolean;
  masterVolumeDb?: number;
  onProgress: (p: ExportProgress) => void;
  signal: AbortSignal;
}): Promise<ExportResult> {
  const {
    projectName,
    settings,
    clips,
    assets,
    tracks,
    luts,
    totalDuration,
    autoDucking = false,
    masterVolumeDb = 0,
    onProgress,
    signal
  } = params;
  const duration = Math.max(1, totalDuration);

  // Prefer frame-accurate WebCodecs H.264 MP4 when supported (lazy-loaded with mp4-muxer)
  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    try {
      const { exportTimelineWebCodecs } = await import('./webcodecsExporter');
      const wcResult = await exportTimelineWebCodecs({
        projectName,
        settings,
        clips,
        assets,
        tracks,
        luts,
        totalDuration: duration,
        autoDucking,
        masterVolumeDb,
        buildRenderLayers,
        onProgress,
        signal
      });
      if (wcResult) return wcResult;
    } catch (err) {
      if (signal.aborted) throw err instanceof Error ? err : new Error('Экспорт отменён');
      // Fall back to MediaRecorder if WebCodecs fails for this environment/codec
      console.warn('WebCodecs export unavailable, falling back to MediaRecorder:', err);
    }
  }

  const glCanvas = document.createElement('canvas');
  glCanvas.width = settings.width;
  glCanvas.height = settings.height;
  const renderer = new WebGLVideoRenderer(glCanvas);
  renderer.setSize(settings.width, settings.height);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = settings.width;
  outCanvas.height = settings.height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    renderer.dispose();
    throw new Error('Не удалось создать 2D-холст для экспорта');
  }

  const assetsMap = new Map(assets.map((a) => [a.id, a]));
  const { mimeType, ext } = pickBestMimeType();

  const videoStream = outCanvas.captureStream(settings.fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  if (settings.includeAudio) {
    const audioStream = audioEngine.getExportStream();
    if (audioStream) {
      audioStream.getAudioTracks().forEach((tr) => combinedTracks.push(tr));
    }
  }

  const recordStream = new MediaStream(combinedTracks);
  const recorder = new MediaRecorder(recordStream, {
    mimeType,
    videoBitsPerSecond: Math.round(settings.videoBitrateMbps * 1_000_000)
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('Ошибка кодирования MediaRecorder'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  audioEngine.syncTracks(tracks);
  recorder.start(250);

  const startWall = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal.aborted) {
        mediaManager.pauseAll();
        try {
          recorder.stop();
        } catch {
          // ignore
        }
        renderer.dispose();
        reject(new Error('Экспорт отменён'));
        return;
      }

      const elapsed = (performance.now() - startWall) / 1000;
      const t = Math.min(duration, elapsed);

      mediaManager.syncMediaPlayback(clips, assetsMap, t, true);
      const layers = buildRenderLayers(
        clips,
        assetsMap,
        tracks,
        luts,
        t,
        settings.width,
        settings.height,
        false
      );

      renderer.renderFrame(layers, {
        compareMode: false,
        splitPos: 0.5,
        globalBypass: false
      });

      outCtx.drawImage(glCanvas, 0, 0, settings.width, settings.height);
      const hiddenTitles = new Set(
        Object.values(tracks).filter((tr) => tr.kind === 'title' && tr.hidden).map((tr) => tr.id)
      );
      renderTitlesOverlay(outCtx, settings.width, settings.height, clips, t, false, hiddenTitles);

      onProgress({
        progress: Math.min(1, t / duration),
        currentTime: t,
        totalDuration: duration,
        status: `Рендер: ${t.toFixed(1)}с / ${duration.toFixed(1)}с`
      });

      if (elapsed >= duration) {
        mediaManager.pauseAll();
        try {
          recorder.stop();
        } catch {
          // ignore
        }
        resolve();
        return;
      }

      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  const blob = await stopPromise;
  renderer.dispose();

  const safeName = (projectName || 'resolvelite').replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_');
  const filename = `${safeName}_${settings.width}x${settings.height}.${ext}`;
  const url = URL.createObjectURL(blob);

  return { blob, url, filename, mimeType, engine: 'mediarecorder' };
}
