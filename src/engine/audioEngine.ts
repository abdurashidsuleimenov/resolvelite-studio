import type { CompressorPreset, TrackAudioSettings, TrackId, TrackState } from '../types/project';

function dbToLinear(db: number): number {
  if (db <= -48) return 0;
  return Math.pow(10, db / 20);
}

interface TrackAudioChain {
  input: GainNode;
  gain: GainNode;
  panner: StereoPannerNode;
  highPass: BiquadFilterNode;
  denoiseLp: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqLowMid: BiquadFilterNode;
  eqHighMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
}

class FairlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterData: Uint8Array<ArrayBuffer> | null = null;
  private exportDest: MediaStreamAudioDestinationNode | null = null;
  private trackChains = new Map<TrackId, TrackAudioChain>();
  private elementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private connectedClipGains = new WeakMap<HTMLMediaElement, GainNode>();
  private connectedTrackIds = new WeakMap<HTMLMediaElement, TrackId>();

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 256;
      this.masterData = new Uint8Array(this.masterAnalyser.frequencyBinCount);

      this.exportDest = this.ctx.createMediaStreamDestination();

      this.masterGain.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);
      this.masterAnalyser.connect(this.exportDest);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getExportStream(): MediaStream | null {
    this.ensureContext();
    return this.exportDest ? this.exportDest.stream : null;
  }

  private getOrCreateTrackChain(trackId: TrackId): TrackAudioChain | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;
    const existing = this.trackChains.get(trackId);
    if (existing) return existing;

    const input = ctx.createGain();
    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 10;
    highPass.Q.value = 0.707;

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 80;

    const eqLowMid = ctx.createBiquadFilter();
    eqLowMid.type = 'peaking';
    eqLowMid.frequency.value = 350;
    eqLowMid.Q.value = 1.1;

    const eqHighMid = ctx.createBiquadFilter();
    eqHighMid.type = 'peaking';
    eqHighMid.frequency.value = 2500;
    eqHighMid.Q.value = 1.1;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 10000;

    const denoiseLp = ctx.createBiquadFilter();
    denoiseLp.type = 'lowpass';
    denoiseLp.frequency.value = 20000;
    denoiseLp.Q.value = 0.7;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = 0;
    compressor.ratio.value = 1;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    const data = new Uint8Array(analyser.frequencyBinCount);

    input.connect(highPass);
    highPass.connect(eqLow);
    eqLow.connect(eqLowMid);
    eqLowMid.connect(eqHighMid);
    eqHighMid.connect(eqHigh);
    eqHigh.connect(denoiseLp);
    denoiseLp.connect(compressor);
    compressor.connect(gain);
    gain.connect(panner);
    panner.connect(analyser);
    analyser.connect(this.masterGain);

    const chain: TrackAudioChain = {
      input,
      gain,
      panner,
      highPass,
      denoiseLp,
      eqLow,
      eqLowMid,
      eqHighMid,
      eqHigh,
      compressor,
      analyser,
      data
    };
    this.trackChains.set(trackId, chain);
    return chain;
  }

  public attachElementToTrack(el: HTMLMediaElement, trackId: TrackId): GainNode | null {
    const ctx = this.ensureContext();
    const chain = this.getOrCreateTrackChain(trackId);
    if (!ctx || !chain) return null;

    let src = this.elementSources.get(el);
    let clipGain = this.connectedClipGains.get(el);

    if (!src) {
      try {
        src = ctx.createMediaElementSource(el);
        clipGain = ctx.createGain();
        src.connect(clipGain);
        this.elementSources.set(el, src);
        this.connectedClipGains.set(el, clipGain);
      } catch {
        return null;
      }
    }

    if (clipGain && this.connectedTrackIds.get(el) !== trackId) {
      try {
        clipGain.disconnect();
      } catch {
        // ignore
      }
      clipGain.connect(chain.input);
      this.connectedTrackIds.set(el, trackId);
    }

    return clipGain || null;
  }

  public setClipGain(el: HTMLMediaElement, linearGain: number): void {
    const g = this.connectedClipGains.get(el);
    if (!g || !this.ctx) return;
    g.gain.setTargetAtTime(Math.max(0, Math.min(4, linearGain)), this.ctx.currentTime, 0.015);
  }

  private applyCompressorPreset(node: DynamicsCompressorNode, preset: CompressorPreset): void {
    const t = this.ctx?.currentTime ?? 0;
    switch (preset) {
      case 'voice':
        node.threshold.setTargetAtTime(-20, t, 0.02);
        node.knee.setTargetAtTime(14, t, 0.02);
        node.ratio.setTargetAtTime(4, t, 0.02);
        node.attack.setTargetAtTime(0.004, t, 0.02);
        node.release.setTargetAtTime(0.14, t, 0.02);
        break;
      case 'broadcast':
        node.threshold.setTargetAtTime(-24, t, 0.02);
        node.knee.setTargetAtTime(10, t, 0.02);
        node.ratio.setTargetAtTime(6, t, 0.02);
        node.attack.setTargetAtTime(0.003, t, 0.02);
        node.release.setTargetAtTime(0.1, t, 0.02);
        break;
      case 'punchy':
        node.threshold.setTargetAtTime(-16, t, 0.02);
        node.knee.setTargetAtTime(6, t, 0.02);
        node.ratio.setTargetAtTime(3.2, t, 0.02);
        node.attack.setTargetAtTime(0.015, t, 0.02);
        node.release.setTargetAtTime(0.08, t, 0.02);
        break;
      case 'off':
      default:
        node.threshold.setTargetAtTime(0, t, 0.02);
        node.ratio.setTargetAtTime(1, t, 0.02);
        break;
    }
  }

  public syncTracks(tracks: Record<TrackId, TrackState>, masterVolumeDb = 0): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(dbToLinear(masterVolumeDb), t, 0.02);

    const anySolo = Object.values(tracks).some((tr) => tr.audio.solo);

    (Object.keys(tracks) as TrackId[]).forEach((id) => {
      const tr = tracks[id];
      const chain = this.trackChains.get(id);
      if (!chain) return;

      const s: TrackAudioSettings = tr.audio;
      const audible = !s.muted && (!anySolo || s.solo);
      // Loudness normalize simulated boost for consistent speech/master level
      const normBoostDb = s.normalizeTargetLufs === -14 ? 4.5 : s.normalizeTargetLufs === -16 ? 2.8 : 0;
      const linearVol = audible ? dbToLinear(s.volumeDb + normBoostDb) : 0;

      chain.gain.gain.setTargetAtTime(linearVol, t, 0.02);
      chain.panner.pan.setTargetAtTime(s.pan, t, 0.02);
      chain.highPass.frequency.setTargetAtTime(s.highPassHz > 0 ? s.highPassHz : 10, t, 0.02);

      // Denoise rolls off high hiss smoothly
      const lpFreq = s.denoiseAmount > 0 ? 18000 - s.denoiseAmount * 12500 : 20000;
      chain.denoiseLp.frequency.setTargetAtTime(Math.max(4000, lpFreq), t, 0.03);

      chain.eqLow.gain.setTargetAtTime(s.eq.lowGain, t, 0.02);
      chain.eqLowMid.gain.setTargetAtTime(s.eq.lowMidGain, t, 0.02);
      chain.eqHighMid.gain.setTargetAtTime(s.eq.highMidGain, t, 0.02);
      chain.eqHigh.gain.setTargetAtTime(s.eq.highGain, t, 0.02);

      this.applyCompressorPreset(chain.compressor, s.compressorPreset);
    });
  }

  public getTrackLevel(trackId: TrackId | 'MASTER'): number {
    if (trackId === 'MASTER') {
      if (!this.masterAnalyser || !this.masterData) return 0;
      this.masterAnalyser.getByteTimeDomainData(this.masterData);
      return computePeakRms(this.masterData);
    }
    const chain = this.trackChains.get(trackId);
    if (!chain) return 0;
    chain.analyser.getByteTimeDomainData(chain.data);
    return computePeakRms(chain.data);
  }
}

function computePeakRms(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / data.length);
  return Math.min(1, rms * 2.8);
}

export const audioEngine = new FairlightAudioEngine();
