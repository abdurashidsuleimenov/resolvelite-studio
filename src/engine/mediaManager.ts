import type { MediaAsset, ProceduralPreset, TimelineClip } from '../types/project';
import { audioEngine } from './audioEngine';

function dbToLinear(db: number): number {
  if (db <= -48) return 0;
  return Math.pow(10, db / 20);
}

/**
 * Generates an authentic chill lo-fi synth & pulse WAV Blob entirely in memory
 * so the demo project has real audio playback, waveforms, VU meters, EQ & export.
 */
export function generateDemoMusicWav(durationSec = 14): { url: string; waveform: number[] } {
  const sampleRate = 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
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
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const chords = [
    [220, 261.63, 329.63, 392.0], // Am7
    [174.61, 220, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 392.0], // G6
    [164.81, 196.0, 246.94, 329.63] // Em7
  ];

  const peaks: number[] = [];
  const peakBuckets = 120;
  const bucketSize = Math.floor(numSamples / peakBuckets);
  let bucketPeak = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / 3.5) % chords.length;
    const chord = chords[chordIdx];

    // Warm pad
    let pad = 0;
    for (let k = 0; k < chord.length; k++) {
      const f = chord[k];
      pad += Math.sin(2 * Math.PI * f * t) * (k === 0 ? 0.14 : 0.08);
      pad += Math.sin(2 * Math.PI * f * 1.003 * t) * 0.03;
    }

    // Soft kick every 0.58s
    const beatPos = t % 0.58;
    const kickEnv = Math.exp(-beatPos * 14);
    const kickFreq = 52 + 95 * Math.exp(-beatPos * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * beatPos) * kickEnv * 0.34;

    // Subtle shimmer arp
    const stepPos = t % 0.29;
    const note = chord[Math.floor(t / 0.29) % chord.length] * 2;
    const arp = Math.sin(2 * Math.PI * note * t) * Math.exp(-stepPos * 9) * 0.09;

    // Master fade in/out
    const env = Math.min(1, t / 0.8) * Math.min(1, (durationSec - t) / 1.2);
    const sample = Math.max(-0.98, Math.min(0.98, (pad + kick + arp) * env));

    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
    bucketPeak = Math.max(bucketPeak, Math.abs(sample));
    if ((i + 1) % bucketSize === 0) {
      peaks.push(Math.min(1, bucketPeak * 1.25));
      bucketPeak = 0;
    }
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return { url: URL.createObjectURL(blob), waveform: peaks };
}

/**
 * Draws rich, animated procedural frames for instant zero-CORS demo preview.
 */
export function drawProceduralFrame(
  ctx: CanvasRenderingContext2D,
  preset: ProceduralPreset,
  width: number,
  height: number,
  t: number
): void {
  if (preset === 'sunsetRoad') {
    // Rich cinematic sunset gradient sky
    const sky = ctx.createLinearGradient(0, 0, 0, height * 0.62);
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.32, '#4c1d4f');
    sky.addColorStop(0.68, '#d9534f');
    sky.addColorStop(1, '#f59e0b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Moving clouds
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const cx = ((t * (18 + i * 6) + i * width * 0.24) % (width + 260)) - 130;
      const cy = height * (0.14 + (i % 3) * 0.08);
      ctx.fillStyle = `rgba(255, 198, 130, ${0.12 + (i % 2) * 0.06})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, width * 0.14, height * 0.032, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Glowing sun
    const sunX = width * 0.5 + Math.sin(t * 0.25) * width * 0.05;
    const sunY = height * 0.5 + Math.cos(t * 0.18) * height * 0.015;
    const sunR = Math.min(width, height) * 0.13;
    const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 2.4);
    glow.addColorStop(0, 'rgba(255, 245, 180, 1)');
    glow.addColorStop(0.35, 'rgba(251, 146, 60, 0.72)');
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Mountains silhouette
    ctx.fillStyle = '#1e1624';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.62);
    for (let x = 0; x <= width; x += width / 12) {
      const hOff = Math.sin(x * 0.008 + 1.1) * height * 0.09 + Math.cos(x * 0.02) * height * 0.035;
      ctx.lineTo(x, height * 0.56 - Math.abs(hOff));
    }
    ctx.lineTo(width, height * 0.62);
    ctx.closePath();
    ctx.fill();

    // Ground plane
    const ground = ctx.createLinearGradient(0, height * 0.62, 0, height);
    ground.addColorStop(0, '#1f2937');
    ground.addColorStop(1, '#0b0e14');
    ctx.fillStyle = ground;
    ctx.fillRect(0, height * 0.62, width, height * 0.38);

    // Perspective highway
    ctx.fillStyle = '#14161b';
    ctx.beginPath();
    ctx.moveTo(width * 0.46, height * 0.62);
    ctx.lineTo(width * 0.54, height * 0.62);
    ctx.lineTo(width * 0.92, height);
    ctx.lineTo(width * 0.08, height);
    ctx.closePath();
    ctx.fill();

    // Animated center dashed lines
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 8; i++) {
      const p = ((i / 8) + t * 0.65) % 1;
      const y1 = height * 0.62 + Math.pow(p, 2.1) * height * 0.38;
      const y2 = height * 0.62 + Math.pow(Math.min(1, p + 0.065), 2.1) * height * 0.38;
      const w1 = 2 + p * 12;
      ctx.fillRect(width * 0.5 - w1 * 0.5, y1, w1, Math.max(2, y2 - y1));
    }

    // Subtle film vignette frame text tag
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.font = `600 ${Math.max(10, Math.round(height * 0.025))}px monospace`;
    ctx.fillText('LOG-C DEMO • 24MM F/1.8', width * 0.04, height * 0.06);
    return;
  }

  if (preset === 'neonPortrait') {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#071a26');
    bg.addColorStop(0.5, '#111827');
    bg.addColorStop(1, '#2e1042');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Bokeh lights
    for (let i = 0; i < 12; i++) {
      const bx = width * (0.1 + ((i * 0.17 + Math.sin(t * 0.4 + i) * 0.04) % 0.85));
      const by = height * (0.15 + ((i * 0.23 + Math.cos(t * 0.35 + i) * 0.04) % 0.72));
      const br = Math.min(width, height) * (0.04 + (i % 3) * 0.03);
      const col = i % 2 === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(244, 114, 182, 0.2)';
      const g = ctx.createRadialGradient(bx, by, 2, bx, by, br);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stylized studio bust silhouette with cyan & warm rim lighting (great for skin/color grading!)
    const cx = width * 0.5;
    const cy = height * 0.5 + Math.sin(t * 1.1) * height * 0.01;
    const r = Math.min(width, height) * 0.15;

    // Shoulders
    const shGrad = ctx.createLinearGradient(cx - r * 2, cy, cx + r * 2, cy + r * 2);
    shGrad.addColorStop(0, '#0ea5e9');
    shGrad.addColorStop(0.35, '#1e293b');
    shGrad.addColorStop(0.75, '#334155');
    shGrad.addColorStop(1, '#f97316');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 1.95, r * 2.0, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head (skin tone gradient for checking color wheels / LUTs)
    const skin = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.2, r * 0.1, cx, cy, r * 1.1);
    skin.addColorStop(0, '#f3c6a5');
    skin.addColorStop(0.55, '#c98a63');
    skin.addColorStop(1, '#6b3e2e');
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.78, r * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting studio ring
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
    ctx.lineWidth = Math.max(2, height * 0.008);
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.45, r * 0.45, -0.25 + Math.sin(t * 0.6) * 0.15, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.font = `600 ${Math.max(10, Math.round(height * 0.025))}px monospace`;
    ctx.fillText('SKIN TONE & RIM LIGHT TEST', width * 0.04, height * 0.06);
    return;
  }

  if (preset === 'greenScreenHost') {
    // Classic bright chroma key green studio screen for instant 1-click GPU Chroma Key demo
    ctx.fillStyle = '#00d15b';
    ctx.fillRect(0, 0, width, height);

    const cx = width * 0.5;
    const cy = height * 0.46 + Math.sin(t * 2.2) * height * 0.012;
    const r = Math.min(width, height) * 0.16;

    // Dark jacket shoulders
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(cx, height * 0.98, r * 1.9, r * 1.55, 0, 0, Math.PI * 2);
    ctx.fill();

    // Accent shirt collar
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.55, height * 0.72);
    ctx.lineTo(cx, height * 0.9);
    ctx.lineTo(cx + r * 0.55, height * 0.72);
    ctx.closePath();
    ctx.fill();

    // Presenter head
    const skin = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.2, r * 0.08, cx, cy, r * 1.1);
    skin.addColorStop(0, '#f4c7a1');
    skin.addColorStop(0.6, '#c98860');
    skin.addColorStop(1, '#7a462f');
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.72, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Headphones
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(4, r * 0.13);
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.08, r * 0.82, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(cx - r * 0.92, cy - r * 0.12, r * 0.22, r * 0.44, 6);
      ctx.roundRect(cx + r * 0.7, cy - r * 0.12, r * 0.22, r * 0.44, 6);
      ctx.fill();
    } else {
      ctx.fillRect(cx - r * 0.92, cy - r * 0.12, r * 0.22, r * 0.44);
      ctx.fillRect(cx + r * 0.7, cy - r * 0.12, r * 0.22, r * 0.44);
    }

    return;
  }

  // Cinema Color Chart (SMPTE-inspired modern chart with smooth sweep bar)
  const bars = ['#e5e7eb', '#facc15', '#22d3ee', '#4ade80', '#e879f9', '#ef4444', '#3b82f6'];
  const bw = width / bars.length;
  bars.forEach((col, idx) => {
    ctx.fillStyle = col;
    ctx.fillRect(idx * bw, 0, bw + 1, height * 0.62);
  });

  // Grayscale ramp
  const ramp = ctx.createLinearGradient(0, 0, width, 0);
  ramp.addColorStop(0, '#000000');
  ramp.addColorStop(1, '#ffffff');
  ctx.fillStyle = ramp;
  ctx.fillRect(0, height * 0.62, width, height * 0.2);

  // Skin & color checker patches
  const patches = ['#735244', '#c29682', '#627a9d', '#576c43', '#8580b1', '#67bdaa', '#d67e2c', '#505ba6'];
  const pw = width / patches.length;
  patches.forEach((col, idx) => {
    ctx.fillStyle = col;
    ctx.fillRect(idx * pw, height * 0.82, pw + 1, height * 0.18);
  });

  // Animated sweep indicator
  const sx = ((t * 0.25) % 1) * width;
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(sx, 0, 4, height);
}

class MediaManager {
  private videoEls = new Map<string, HTMLVideoElement>();
  private audioEls = new Map<string, HTMLAudioElement>();
  private imageEls = new Map<string, HTMLImageElement>();
  private proceduralCanvases = new Map<string, HTMLCanvasElement>();
  private frameListeners = new Set<() => void>();

  public subscribeMediaFrame(cb: () => void): () => void {
    this.frameListeners.add(cb);
    return () => {
      this.frameListeners.delete(cb);
    };
  }

  private notifyMediaFrame(): void {
    this.frameListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    });
  }

  public getProceduralCanvas(preset: ProceduralPreset, width: number, height: number, time: number): HTMLCanvasElement {
    const key = preset;
    let c = this.proceduralCanvases.get(key);
    if (!c) {
      c = document.createElement('canvas');
      this.proceduralCanvases.set(key, c);
    }
    const tw = Math.max(160, Math.round(width));
    const th = Math.max(90, Math.round(height));
    if (c.width !== tw || c.height !== th) {
      c.width = tw;
      c.height = th;
    }
    const ctx = c.getContext('2d');
    if (ctx) {
      drawProceduralFrame(ctx, preset, tw, th, time);
    }
    return c;
  }

  public getOrCreateImage(asset: MediaAsset): HTMLImageElement {
    let img = this.imageEls.get(asset.id);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => this.notifyMediaFrame();
      this.imageEls.set(asset.id, img);
    }
    if (asset.url && !asset.missing && img.dataset.assetUrl !== asset.url) {
      img.dataset.assetUrl = asset.url;
      img.src = asset.url;
    }
    return img;
  }

  public getOrCreateVideo(clipId: string, asset: MediaAsset): HTMLVideoElement {
    let el = this.videoEls.get(clipId);
    if (!el) {
      el = document.createElement('video');
      el.playsInline = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.addEventListener('loadeddata', () => this.notifyMediaFrame());
      el.addEventListener('seeked', () => this.notifyMediaFrame());
      this.videoEls.set(clipId, el);
    }
    if (asset.url && !asset.missing && el.dataset.assetUrl !== asset.url) {
      el.dataset.assetUrl = asset.url;
      el.src = asset.url;
      el.load();
    }
    return el;
  }

  public getOrCreateAudio(clipId: string, asset: MediaAsset): HTMLAudioElement {
    let el = this.audioEls.get(clipId);
    if (!el) {
      el = document.createElement('audio');
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      this.audioEls.set(clipId, el);
    }
    if (asset.url && !asset.missing && el.dataset.assetUrl !== asset.url) {
      el.dataset.assetUrl = asset.url;
      el.src = asset.url;
      el.load();
    }
    return el;
  }

  public triggerFrameRefresh(): void {
    this.notifyMediaFrame();
  }

  public clearElementCachesForAsset(assetId?: string): void {
    if (!assetId) {
      this.imageEls.clear();
      this.videoEls.forEach((el) => {
        el.pause();
        el.removeAttribute('src');
        el.dataset.assetUrl = '';
      });
      this.videoEls.clear();
      this.audioEls.forEach((el) => {
        el.pause();
        el.removeAttribute('src');
        el.dataset.assetUrl = '';
      });
      this.audioEls.clear();
      return;
    }
    this.imageEls.delete(assetId);
    this.notifyMediaFrame();
  }

  public syncMediaPlayback(
    clips: TimelineClip[],
    assetsMap: Map<string, MediaAsset>,
    currentTime: number,
    isPlaying: boolean,
    autoDucking = false
  ): void {
    const activeIds = new Set<string>();
    const hasActiveVoice =
      autoDucking &&
      clips.some(
        (c) =>
          (c.trackId === 'A2' || c.trackId === 'T1') &&
          currentTime >= c.startTime &&
          currentTime < c.startTime + c.duration
      );

    for (const clip of clips) {
      if (!clip.assetId) continue;
      const asset = assetsMap.get(clip.assetId);
      if (!asset || !asset.url || asset.missing || (asset.kind !== 'video' && asset.kind !== 'audio')) continue;

      const isActive = currentTime >= clip.startTime && currentTime < clip.startTime + clip.duration;
      const el =
        asset.kind === 'video'
          ? this.getOrCreateVideo(clip.id, asset)
          : this.getOrCreateAudio(clip.id, asset);

      activeIds.add(clip.id);

      if (!isActive) {
        if (!el.paused) el.pause();
        continue;
      }

      const localTime = Math.max(0, currentTime - clip.startTime);
      const targetMediaTime = Math.max(
        0,
        Math.min(Math.max(0, asset.duration - 0.03), clip.inPoint + localTime * clip.speed)
      );

      // Connect to Fairlight Web Audio chain
      audioEngine.attachElementToTrack(el, clip.trackId);

      // Compute clip gain + fade in / fade out envelope
      let env = 1;
      if (clip.audio.fadeIn > 0.01 && localTime < clip.audio.fadeIn) {
        env *= Math.max(0, localTime / clip.audio.fadeIn);
      }
      const rem = clip.duration - localTime;
      if (clip.audio.fadeOut > 0.01 && rem < clip.audio.fadeOut) {
        env *= Math.max(0, rem / clip.audio.fadeOut);
      }
      const duckMul = hasActiveVoice && clip.trackId === 'A1' ? 0.34 : 1;
      const linearGain = clip.audio.muted ? 0 : dbToLinear(clip.audio.volumeDb) * env * duckMul;
      audioEngine.setClipGain(el, linearGain);

      el.playbackRate = Math.max(0.25, Math.min(4, clip.speed));

      if (isPlaying) {
        if (Math.abs(el.currentTime - targetMediaTime) > 0.22) {
          try {
            el.currentTime = targetMediaTime;
          } catch {
            // ignore seek error while loading
          }
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - targetMediaTime) > 0.04) {
          try {
            el.currentTime = targetMediaTime;
          } catch {
            // ignore
          }
        }
      }
    }

    // Pause elements belonging to removed clips
    this.videoEls.forEach((el, id) => {
      if (!activeIds.has(id) && !el.paused) el.pause();
    });
    this.audioEls.forEach((el, id) => {
      if (!activeIds.has(id) && !el.paused) el.pause();
    });
  }

  public pauseAll(): void {
    this.videoEls.forEach((el) => {
      if (!el.paused) el.pause();
    });
    this.audioEls.forEach((el) => {
      if (!el.paused) el.pause();
    });
  }

  public generateProceduralThumbnail(preset: ProceduralPreset): string {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d');
    if (ctx) drawProceduralFrame(ctx, preset, 160, 90, 2.4);
    return c.toDataURL('image/jpeg', 0.72);
  }

  public async probeLocalFile(file: File): Promise<MediaAsset> {
    const url = URL.createObjectURL(file);
    const id = `asset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const type = file.type;

    if (type.startsWith('image/')) {
      const info = await new Promise<{ w: number; h: number; thumb?: string }>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || 1280;
          const h = img.naturalHeight || 720;
          try {
            const c = document.createElement('canvas');
            c.width = 160;
            c.height = 90;
            const ctx = c.getContext('2d');
            if (ctx) {
              const scale = Math.min(160 / w, 90 / h);
              const dw = w * scale;
              const dh = h * scale;
              ctx.fillStyle = '#0c0d11';
              ctx.fillRect(0, 0, 160, 90);
              ctx.drawImage(img, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
              resolve({ w, h, thumb: c.toDataURL('image/jpeg', 0.72) });
              return;
            }
          } catch {
            // ignore canvas taint/error
          }
          resolve({ w, h });
        };
        img.onerror = () => resolve({ w: 1280, h: 720 });
        img.src = url;
      });
      return {
        id,
        name: file.name,
        kind: 'image',
        url,
        duration: 5,
        width: info.w,
        height: info.h,
        thumbnails: [info.thumb || url],
        sizeBytes: file.size
      };
    }

    if (type.startsWith('audio/')) {
      const duration = await new Promise<number>((resolve) => {
        const a = document.createElement('audio');
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : 10);
        a.onerror = () => resolve(10);
        a.src = url;
      });
      const waveform = await this.extractSafeWaveform(file);
      return {
        id,
        name: file.name,
        kind: 'audio',
        url,
        duration: Math.max(0.5, duration),
        width: 0,
        height: 0,
        waveform,
        sizeBytes: file.size
      };
    }

    // Video
    const meta = await new Promise<{ duration: number; w: number; h: number; thumb?: string }>((resolve) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.playsInline = true;
      v.src = url;
      v.onloadedmetadata = () => {
        const w = v.videoWidth || 1280;
        const h = v.videoHeight || 720;
        const dur = Number.isFinite(v.duration) ? v.duration : 5;
        const target = Math.min(0.5, dur * 0.2);
        v.currentTime = target;
        v.onseeked = () => {
          try {
            const c = document.createElement('canvas');
            c.width = 160;
            c.height = 90;
            const ctx = c.getContext('2d');
            if (ctx) {
              const scale = Math.min(160 / w, 90 / h);
              const dw = w * scale;
              const dh = h * scale;
              ctx.fillStyle = '#0c0d11';
              ctx.fillRect(0, 0, 160, 90);
              ctx.drawImage(v, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
              resolve({ duration: dur, w, h, thumb: c.toDataURL('image/jpeg', 0.68) });
              return;
            }
          } catch {
            // ignore
          }
          resolve({ duration: dur, w, h });
        };
      };
      v.onerror = () => resolve({ duration: 5, w: 1280, h: 720 });
    });

    const waveform = await this.extractSafeWaveform(file);

    return {
      id,
      name: file.name,
      kind: 'video',
      url,
      duration: Math.max(0.5, meta.duration),
      width: meta.w,
      height: meta.h,
      thumbnails: meta.thumb ? [meta.thumb] : undefined,
      waveform,
      sizeBytes: file.size
    };
  }

  private async extractSafeWaveform(file: File): Promise<number[] | undefined> {
    // Skip decoding giant files (>45 MB) to protect low-end PCs and mobile RAM
    if (file.size > 45 * 1024 * 1024) return undefined;
    try {
      const ab = await file.arrayBuffer();
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const audioBuf = await ctx.decodeAudioData(ab);
      const ch = audioBuf.getChannelData(0);
      const buckets = 100;
      const step = Math.max(1, Math.floor(ch.length / buckets));
      const peaks: number[] = [];
      for (let i = 0; i < buckets; i++) {
        let max = 0;
        const start = i * step;
        const end = Math.min(ch.length, start + step);
        for (let j = start; j < end; j += Math.max(1, Math.floor(step / 120))) {
          max = Math.max(max, Math.abs(ch[j]));
        }
        peaks.push(Math.min(1, max));
      }
      ctx.close().catch(() => {});
      return peaks;
    } catch {
      return undefined;
    }
  }
}

export const mediaManager = new MediaManager();
