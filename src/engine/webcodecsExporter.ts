import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  CompressorPreset,
  ExportSettings,
  LutDefinition,
  MediaAsset,
  TimelineClip,
  TrackId,
  TrackState
} from '../types/project';
import type { ExportProgress, ExportResult } from './exporter';
import { mediaManager } from './mediaManager';
import { renderTitlesOverlay } from './titleRenderer';
import { WebGLVideoRenderer, type RenderLayerInput } from './webglRenderer';

export type BuildLayersFn = (
  clips: TimelineClip[],
  assetsMap: Map<string, MediaAsset>,
  tracks: Record<TrackId, TrackState>,
  luts: LutDefinition[],
  time: number,
  targetW: number,
  targetH: number,
  holdEndFrame?: boolean,
  overrideVideoMap?: Map<string, HTMLVideoElement>
) => RenderLayerInput[];

interface AudioEncoderPicked {
  codec: string;
  muxerCodec: 'aac' | 'opus';
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
}

export function isWebCodecsAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

function dbToLinear(db: number): number {
  if (db <= -48) return 0;
  return Math.pow(10, db / 20);
}

function evenDim(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2);
}

async function pickVideoEncoderConfig(
  width: number,
  height: number,
  fps: number,
  bitrateBps: number
): Promise<VideoEncoderConfig | null> {
  if (!isWebCodecsAvailable()) return null;
  const codecs = [
    'avc1.640033', // High@5.1 (4K)
    'avc1.64002a', // High@4.2 (1080p60)
    'avc1.4d002a', // Main@4.2
    'avc1.420028', // Baseline@4.0
    'avc1.42001f'  // Baseline@3.1
  ];
  const accelModes: HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];

  for (const hardwareAcceleration of accelModes) {
    for (const codec of codecs) {
      const cfg: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate: Math.round(bitrateBps),
        framerate: fps,
        hardwareAcceleration,
        avc: { format: 'avc' }
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) return res.config || cfg;
      } catch {
        // try next codec
      }
    }
  }
  return null;
}

async function pickAudioEncoderConfig(): Promise<AudioEncoderPicked | null> {
  if (
    typeof AudioEncoder === 'undefined' ||
    typeof AudioData === 'undefined' ||
    typeof OfflineAudioContext === 'undefined'
  ) {
    return null;
  }
  const candidates: AudioEncoderPicked[] = [
    { codec: 'mp4a.40.2', muxerCodec: 'aac', sampleRate: 48000, numberOfChannels: 2, bitrate: 192_000 },
    { codec: 'mp4a.40.2', muxerCodec: 'aac', sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 },
    { codec: 'opus', muxerCodec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 }
  ];
  for (const c of candidates) {
    try {
      const res = await AudioEncoder.isConfigSupported({
        codec: c.codec,
        sampleRate: c.sampleRate,
        numberOfChannels: c.numberOfChannels,
        bitrate: c.bitrate
      });
      if (res.supported) return c;
    } catch {
      // try next
    }
  }
  return null;
}

function applyOfflineCompressor(node: DynamicsCompressorNode, preset: CompressorPreset): void {
  switch (preset) {
    case 'voice':
      node.threshold.value = -20;
      node.knee.value = 14;
      node.ratio.value = 4;
      node.attack.value = 0.004;
      node.release.value = 0.14;
      break;
    case 'broadcast':
      node.threshold.value = -24;
      node.knee.value = 10;
      node.ratio.value = 6;
      node.attack.value = 0.003;
      node.release.value = 0.1;
      break;
    case 'punchy':
      node.threshold.value = -16;
      node.knee.value = 6;
      node.ratio.value = 3.2;
      node.attack.value = 0.015;
      node.release.value = 0.08;
      break;
    case 'off':
    default:
      node.threshold.value = 0;
      node.ratio.value = 1;
      break;
  }
}

async function renderOfflineAudioMix(params: {
  clips: TimelineClip[];
  assetsMap: Map<string, MediaAsset>;
  tracks: Record<TrackId, TrackState>;
  duration: number;
  sampleRate: number;
  autoDucking: boolean;
  masterVolumeDb: number;
}): Promise<AudioBuffer | null> {
  const { clips, assetsMap, tracks, duration, sampleRate, autoDucking, masterVolumeDb } = params;
  const anySolo = Object.values(tracks).some((tr) => tr.audio.solo);

  const audibleClips = clips.filter((c) => {
    if (!c.assetId || c.audio.muted || c.trackId.startsWith('T')) return false;
    const tr = tracks[c.trackId];
    if (!tr) return false;
    if (tr.audio.muted || (anySolo && !tr.audio.solo)) return false;
    const asset = assetsMap.get(c.assetId);
    if (!asset || !asset.url || asset.missing) return false;
    if (asset.kind !== 'audio' && asset.kind !== 'video') return false;
    return c.startTime < duration && c.duration > 0.02;
  });

  if (audibleClips.length === 0) return null;

  const totalSamples = Math.max(1, Math.ceil(duration * sampleRate));
  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);

  const masterGain = offlineCtx.createGain();
  masterGain.gain.value = dbToLinear(masterVolumeDb);
  masterGain.connect(offlineCtx.destination);

  const trackInputs = new Map<TrackId, GainNode>();
  const getTrackInput = (trackId: TrackId): GainNode => {
    const existing = trackInputs.get(trackId);
    if (existing) return existing;

    const s = tracks[trackId].audio;
    const input = offlineCtx.createGain();

    const highPass = offlineCtx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = s.highPassHz > 0 ? s.highPassHz : 10;
    highPass.Q.value = 0.707;

    const eqLow = offlineCtx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 80;
    eqLow.gain.value = s.eq.lowGain;

    const eqLowMid = offlineCtx.createBiquadFilter();
    eqLowMid.type = 'peaking';
    eqLowMid.frequency.value = 350;
    eqLowMid.Q.value = 1.1;
    eqLowMid.gain.value = s.eq.lowMidGain;

    const eqHighMid = offlineCtx.createBiquadFilter();
    eqHighMid.type = 'peaking';
    eqHighMid.frequency.value = 2500;
    eqHighMid.Q.value = 1.1;
    eqHighMid.gain.value = s.eq.highMidGain;

    const eqHigh = offlineCtx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 10000;
    eqHigh.gain.value = s.eq.highGain;

    const denoiseLp = offlineCtx.createBiquadFilter();
    denoiseLp.type = 'lowpass';
    denoiseLp.frequency.value = Math.max(4000, s.denoiseAmount > 0 ? 18000 - s.denoiseAmount * 12500 : 20000);
    denoiseLp.Q.value = 0.7;

    const compressor = offlineCtx.createDynamicsCompressor();
    applyOfflineCompressor(compressor, s.compressorPreset);

    const normBoostDb = s.normalizeTargetLufs === -14 ? 4.5 : s.normalizeTargetLufs === -16 ? 2.8 : 0;
    const gain = offlineCtx.createGain();
    gain.gain.value = dbToLinear(s.volumeDb + normBoostDb);

    const panner = offlineCtx.createStereoPanner();
    panner.pan.value = s.pan;

    input.connect(highPass);
    highPass.connect(eqLow);
    eqLow.connect(eqLowMid);
    eqLowMid.connect(eqHighMid);
    eqHighMid.connect(eqHigh);
    eqHigh.connect(denoiseLp);
    denoiseLp.connect(compressor);
    compressor.connect(gain);
    gain.connect(panner);
    panner.connect(masterGain);

    trackInputs.set(trackId, input);
    return input;
  };

  // Decode each unique asset once
  const decodedCache = new Map<string, AudioBuffer | null>();
  for (const clip of audibleClips) {
    const asset = assetsMap.get(clip.assetId!)!;
    if (decodedCache.has(asset.id)) continue;
    try {
      const resp = await fetch(asset.url);
      const ab = await resp.arrayBuffer();
      const buf = await offlineCtx.decodeAudioData(ab.slice(0));
      decodedCache.set(asset.id, buf);
    } catch {
      decodedCache.set(asset.id, null);
    }
  }

  // Merge voice/title intervals for Auto-Ducking on A1
  const duckIntervals: Array<[number, number]> = [];
  if (autoDucking) {
    const activeVoice = clips
      .filter((c) => c.trackId === 'A2' || c.trackId === 'T1')
      .map((c) => [Math.max(0, c.startTime), Math.min(duration, c.startTime + c.duration)] as [number, number])
      .filter(([s, e]) => e > s)
      .sort((a, b) => a[0] - b[0]);
    for (const seg of activeVoice) {
      const prev = duckIntervals[duckIntervals.length - 1];
      if (prev && seg[0] <= prev[1] + 0.05) prev[1] = Math.max(prev[1], seg[1]);
      else duckIntervals.push([...seg]);
    }
  }

  let scheduledCount = 0;
  for (const clip of audibleClips) {
    const buf = decodedCache.get(clip.assetId!);
    if (!buf) continue;

    const src = offlineCtx.createBufferSource();
    src.buffer = buf;
    const rate = Math.max(0.25, Math.min(4, clip.speed));
    src.playbackRate.value = rate;

    const startOffset = Math.max(0, Math.min(Math.max(0, buf.duration - 0.01), clip.inPoint));
    const maxPlaySec = Math.max(0, (buf.duration - startOffset) / rate);
    const clipPlaySec = Math.min(clip.duration, duration - clip.startTime, maxPlaySec);
    if (clipPlaySec <= 0.01) continue;

    const clipGain = offlineCtx.createGain();
    const baseGain = dbToLinear(clip.audio.volumeDb);
    const fadeIn = Math.min(clip.audio.fadeIn || 0, clipPlaySec * 0.5);
    const fadeOut = Math.min(clip.audio.fadeOut || 0, clipPlaySec * 0.5);

    const t0 = Math.max(0, clip.startTime);
    const t1 = t0 + clipPlaySec;
    if (fadeIn > 0.01) {
      clipGain.gain.setValueAtTime(0, t0);
      clipGain.gain.linearRampToValueAtTime(baseGain, t0 + fadeIn);
    } else {
      clipGain.gain.setValueAtTime(baseGain, t0);
    }
    if (fadeOut > 0.01) {
      clipGain.gain.setValueAtTime(baseGain, Math.max(t0 + fadeIn, t1 - fadeOut));
      clipGain.gain.linearRampToValueAtTime(0, t1);
    }

    const clipPanner = offlineCtx.createStereoPanner();
    clipPanner.pan.value = clip.audio.pan || 0;

    // Auto-Ducking envelope node for A1 music track
    if (autoDucking && clip.trackId === 'A1' && duckIntervals.length > 0) {
      const duckGain = offlineCtx.createGain();
      duckGain.gain.setValueAtTime(1, 0);
      for (const [ds, de] of duckIntervals) {
        if (de <= t0 || ds >= t1) continue;
        const a = Math.max(t0, ds);
        const b = Math.min(t1, de);
        duckGain.gain.setValueAtTime(1, Math.max(0, a - 0.12));
        duckGain.gain.linearRampToValueAtTime(0.34, a);
        duckGain.gain.setValueAtTime(0.34, b);
        duckGain.gain.linearRampToValueAtTime(1, Math.min(duration, b + 0.18));
      }
      src.connect(clipGain);
      clipGain.connect(duckGain);
      duckGain.connect(clipPanner);
    } else {
      src.connect(clipGain);
      clipGain.connect(clipPanner);
    }

    clipPanner.connect(getTrackInput(clip.trackId));
    src.start(t0, startOffset, clipPlaySec * rate);
    scheduledCount++;
  }

  if (scheduledCount === 0) return null;
  try {
    return await offlineCtx.startRendering();
  } catch {
    return null;
  }
}

async function waitVideoReady(video: HTMLVideoElement, timeoutMs = 5000): Promise<void> {
  if (video.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', done);
      video.removeEventListener('canplay', done);
      video.removeEventListener('error', done);
      resolve();
    };
    const timer = window.setTimeout(done, timeoutMs);
    video.addEventListener('loadeddata', done);
    video.addEventListener('canplay', done);
    video.addEventListener('error', done);
  });
}

async function seekVideoExact(video: HTMLVideoElement, targetSec: number): Promise<void> {
  const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? Math.max(0, video.duration - 0.02) : targetSec;
  const clamped = Math.max(0, Math.min(maxDur, targetSec));
  if (video.readyState >= 2 && Math.abs(video.currentTime - clamped) < 0.004) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', done);
      resolve();
    };
    const timer = window.setTimeout(done, 350);
    video.addEventListener('seeked', done);
    try {
      video.currentTime = clamped;
    } catch {
      done();
    }
  });
}

async function waitForQueue(getSize: () => number, limit: number, signal: AbortSignal): Promise<void> {
  while (getSize() > limit) {
    if (signal.aborted) return;
    await new Promise<void>((r) => window.setTimeout(r, 8));
  }
}

export async function exportTimelineWebCodecs(params: {
  projectName: string;
  settings: ExportSettings;
  clips: TimelineClip[];
  assets: MediaAsset[];
  tracks: Record<TrackId, TrackState>;
  luts: LutDefinition[];
  totalDuration: number;
  autoDucking?: boolean;
  masterVolumeDb?: number;
  buildRenderLayers: BuildLayersFn;
  onProgress: (p: ExportProgress) => void;
  signal: AbortSignal;
}): Promise<ExportResult | null> {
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
    buildRenderLayers,
    onProgress,
    signal
  } = params;

  const width = evenDim(settings.width);
  const height = evenDim(settings.height);
  const fps = settings.fps;
  const duration = Math.max(0.5, totalDuration);
  const bitrateBps = Math.round(settings.videoBitrateMbps * 1_000_000);

  const videoCfg = await pickVideoEncoderConfig(width, height, fps, bitrateBps);
  if (!videoCfg) return null;

  const audioCfg = settings.includeAudio ? await pickAudioEncoderConfig() : null;
  const assetsMap = new Map(assets.map((a) => [a.id, a]));

  // Render Fairlight audio offline before starting video encoding
  let audioBuffer: AudioBuffer | null = null;
  if (audioCfg) {
    onProgress({
      progress: 0.02,
      currentTime: 0,
      totalDuration: duration,
      status: 'Сведение аудио (Fairlight)...'
    });
    audioBuffer = await renderOfflineAudioMix({
      clips,
      assetsMap,
      tracks,
      duration,
      sampleRate: audioCfg.sampleRate,
      autoDucking,
      masterVolumeDb
    });
  }

  if (signal.aborted) {
    throw new Error('Экспорт отменён');
  }

  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  const renderer = new WebGLVideoRenderer(glCanvas);
  renderer.setSize(width, height);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    renderer.dispose();
    throw new Error('Не удалось создать 2D-холст для экспорта');
  }

  const exportVideos = new Map<string, HTMLVideoElement>();
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let fatalError: Error | null = null;

  try {
    // Preload dedicated video elements for deterministic frame-accurate seeking
    for (const clip of clips) {
      if (!clip.assetId || !clip.trackId.startsWith('V')) continue;
      const asset = assetsMap.get(clip.assetId);
      if (!asset || !asset.url || asset.missing) continue;
      if (asset.kind === 'video') {
        const v = document.createElement('video');
        v.src = asset.url;
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.crossOrigin = 'anonymous';
        exportVideos.set(clip.id, v);
      } else if (asset.kind === 'image') {
        const img = mediaManager.getOrCreateImage(asset);
        if (!img.complete) {
          await new Promise<void>((r) => {
            img.addEventListener('load', () => r(), { once: true });
            img.addEventListener('error', () => r(), { once: true });
            window.setTimeout(r, 3000);
          });
        }
      }
    }
    await Promise.all(Array.from(exportVideos.values()).map((v) => waitVideoReady(v)));

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height
      },
      audio: audioBuffer && audioCfg
        ? {
            codec: audioCfg.muxerCodec,
            numberOfChannels: 2,
            sampleRate: audioCfg.sampleRate
          }
        : undefined,
      fastStart: 'in-memory'
    });

    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        fatalError = err instanceof Error ? err : new Error(String(err));
      }
    });
    videoEncoder.configure(videoCfg);

    // Encode offline Fairlight audio track first so timestamps align cleanly
    if (audioBuffer && audioCfg) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          fatalError = err instanceof Error ? err : new Error(String(err));
        }
      });
      audioEncoder.configure({
        codec: audioCfg.codec,
        sampleRate: audioCfg.sampleRate,
        numberOfChannels: 2,
        bitrate: audioCfg.bitrate
      });

      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
      const chunkFrames = 1024;
      const totalSamples = audioBuffer.length;

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        if (signal.aborted) throw new Error('Экспорт отменён');
        if (fatalError) throw fatalError;
        const count = Math.min(chunkFrames, totalSamples - offset);
        const planar = new Float32Array(count * 2);
        planar.set(ch0.subarray(offset, offset + count), 0);
        planar.set(ch1.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audioCfg.sampleRate,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / audioCfg.sampleRate) * 1_000_000),
          data: planar
        });
        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 8) {
          await waitForQueue(() => audioEncoder?.encodeQueueSize ?? 0, 4, signal);
        }
      }
      await audioEncoder.flush();
    }

    const hiddenTitles = new Set(
      Object.values(tracks)
        .filter((tr) => tr.kind === 'title' && tr.hidden)
        .map((tr) => tr.id)
    );

    const totalFrames = Math.max(1, Math.ceil(duration * fps));
    const frameDurUs = Math.round(1_000_000 / fps);
    const keyframeInterval = fps * 2;

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new Error('Экспорт отменён');
      if (fatalError) throw fatalError;

      const t = i / fps;

      // Exact frame seek for all active video clips & outgoing cross-transition clip
      const seekPromises: Promise<void>[] = [];
      for (const clip of clips) {
        const v = exportVideos.get(clip.id);
        if (!v) continue;
        const tr = tracks[clip.trackId];
        if (!tr || tr.hidden) continue;

        if (t >= clip.startTime && t < clip.startTime + clip.duration) {
          const localTime = Math.max(0, t - clip.startTime);
          seekPromises.push(seekVideoExact(v, clip.inPoint + localTime * clip.speed));
          // Check outgoing clip under cross-transition
          const transInDur = clip.transitionIn.duration || 0;
          if (
            clip.transitionIn.type !== 'none' &&
            clip.transitionIn.type !== 'fade' &&
            transInDur > 0.01 &&
            localTime < transInDur
          ) {
            const prevClip = clips
              .filter((c) => c.trackId === clip.trackId && c.id !== clip.id)
              .find((c) => Math.abs(c.startTime + c.duration - clip.startTime) < 0.35);
            if (prevClip) {
              const pv = exportVideos.get(prevClip.id);
              if (pv) {
                seekPromises.push(
                  seekVideoExact(pv, prevClip.inPoint + Math.max(0, prevClip.duration - 0.02) * prevClip.speed)
                );
              }
            }
          }
        }
      }
      if (seekPromises.length > 0) await Promise.all(seekPromises);

      const layers = buildRenderLayers(
        clips,
        assetsMap,
        tracks,
        luts,
        t,
        width,
        height,
        false,
        exportVideos
      );

      renderer.renderFrame(layers, {
        compareMode: false,
        splitPos: 0.5,
        globalBypass: false
      });

      outCtx.drawImage(glCanvas, 0, 0, width, height);
      renderTitlesOverlay(outCtx, width, height, clips, t, false, hiddenTitles);

      const frame = new VideoFrame(outCanvas, {
        timestamp: Math.round(i * (1_000_000 / fps)),
        duration: frameDurUs
      });
      videoEncoder.encode(frame, { keyFrame: i % keyframeInterval === 0 });
      frame.close();

      if (videoEncoder.encodeQueueSize > 6) {
        await waitForQueue(() => videoEncoder?.encodeQueueSize ?? 0, 3, signal);
      }

      if (i % 2 === 0 || i === totalFrames - 1) {
        const pct = (i + 1) / totalFrames;
        onProgress({
          progress: 0.04 + pct * 0.96,
          currentTime: Math.min(duration, t),
          totalDuration: duration,
          status: `MP4 (WebCodecs): ${i + 1}/${totalFrames} кадров`
        });
        await new Promise<void>((r) => window.setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    if (fatalError) throw fatalError;

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const safeName = (projectName || 'resolvelite').replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_');
    const filename = `${safeName}_${width}x${height}.mp4`;
    const url = URL.createObjectURL(blob);

    return {
      blob,
      url,
      filename,
      mimeType: 'video/mp4',
      engine: 'webcodecs'
    };
  } finally {
    if (videoEncoder && videoEncoder.state !== 'closed') {
      try { videoEncoder.close(); } catch { /* ignore */ }
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
      try { audioEncoder.close(); } catch { /* ignore */ }
    }
    exportVideos.forEach((v) => {
      v.pause();
      v.removeAttribute('src');
    });
    exportVideos.clear();
    renderer.dispose();
  }
}
