import { useEffect, useState } from 'react';
import { Volume2, Play, Pause, Sparkles, AudioWaveform } from 'lucide-react';
import { audioEngine } from '../engine/audioEngine';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { CompressorPreset, EqSettings, TrackId } from '../types/project';
import { StudioSlider } from './ui/StudioControls';

const MIXER_TRACKS: TrackId[] = ['V1', 'V2', 'A1', 'A2'];

const EQ_PRESETS: Array<{ label: string; eq: EqSettings }> = [
  { label: 'Flat', eq: { lowGain: 0, lowMidGain: 0, highMidGain: 0, highGain: 0 } },
  { label: 'Голос', eq: { lowGain: -3, lowMidGain: -2, highMidGain: 4.5, highGain: 3 } },
  { label: 'Тёплый бас', eq: { lowGain: 5.5, lowMidGain: 1.5, highMidGain: -1, highGain: 1 } },
  { label: 'Подкаст', eq: { lowGain: -6, lowMidGain: 2.5, highMidGain: 5, highGain: -2 } }
];

function EqCurveSvg({ eq, highPassHz }: { eq: EqSettings; highPassHz: number }) {
  const W = 320;
  const H = 112;
  const pts: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const freq = Math.pow(10, 1.6 + t * 2.7);
    let db = 0;
    db += eq.lowGain * Math.exp(-Math.pow((Math.log10(freq) - Math.log10(80)) / 0.45, 2));
    db += eq.lowMidGain * Math.exp(-Math.pow((Math.log10(freq) - Math.log10(350)) / 0.35, 2));
    db += eq.highMidGain * Math.exp(-Math.pow((Math.log10(freq) - Math.log10(2500)) / 0.35, 2));
    db += eq.highGain * Math.exp(-Math.pow((Math.log10(freq) - Math.log10(10000)) / 0.45, 2));
    if (highPassHz > 0 && freq < highPassHz * 1.4) {
      db -= Math.min(18, Math.pow(Math.max(0, 1 - freq / (highPassHz * 1.4)), 2) * 18);
    }
    const x = t * W;
    const y = Math.max(4, Math.min(H - 4, H * 0.5 - (db / 14) * (H * 0.42)));
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 112, background: '#0b0d12', borderRadius: 8, border: '1px solid var(--border)' }}>
      <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="rgba(255,255,255,0.14)" strokeDasharray="3 3" />
      <path d={pts.join(' ')} fill="none" stroke="var(--cyan)" strokeWidth={2.4} />
      <text x={8} y={H - 6} fill="#64748b" fontSize={9}>80Hz</text>
      <text x={W * 0.34} y={H - 6} fill="#64748b" fontSize={9}>350Hz</text>
      <text x={W * 0.63} y={H - 6} fill="#64748b" fontSize={9}>2.5kHz</text>
      <text x={W - 32} y={H - 6} fill="#64748b" fontSize={9}>10kHz</text>
    </svg>
  );
}

export function FairlightPage() {
  const uiMode = useEditorStore((s) => s.uiMode);
  const tracks = useEditorStore((s) => s.tracks);
  const trackOrder = useEditorStore((s) => s.trackOrder);
  const mixerTrackIds = trackOrder.filter((id) => tracks[id]?.kind !== 'title');
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);
  const selectTrack = useEditorStore((s) => s.selectTrack);
  const updateTrackAudio = useEditorStore((s) => s.updateTrackAudio);
  const masterVolumeDb = useEditorStore((s) => s.masterVolumeDb);
  const setMasterVolumeDb = useEditorStore((s) => s.setMasterVolumeDb);
  const autoDucking = useEditorStore((s) => s.autoDucking);
  const setAutoDucking = useEditorStore((s) => s.setAutoDucking);
  const applyVoiceCleanupPreset = useEditorStore((s) => s.applyVoiceCleanupPreset);
  const autoCutSilence = useEditorStore((s) => s.autoCutSilence);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const clips = useEditorStore((s) => s.clips);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setClipAudio = useEditorStore((s) => s.setClipAudio);
  const { t } = useT();

  const [cleanupLevel, setCleanupLevel] = useState(0.5);
  const [levels, setLevels] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!isPlaying) {
      setLevels({});
      return;
    }
    let rafId = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last > 60) {
        last = now;
        const next: Record<string, number> = { MASTER: audioEngine.getTrackLevel('MASTER') };
        Object.keys(useEditorStore.getState().tracks).forEach((tid) => {
          next[tid] = audioEngine.getTrackLevel(tid);
        });
        setLevels(next);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const activeTrackId: TrackId = mixerTrackIds.includes(selectedTrackId) ? selectedTrackId : (mixerTrackIds[0] || 'A1');
  const activeTrack = tracks[activeTrackId];
  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;

  return (
    <div className="fairlight-page">
      <section className="panel">
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Volume2 size={14} color="var(--emerald)" /> {t('audioMixer')}
          </span>
          <button className="btn btn-sm btn-accent" onClick={togglePlay}>
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            {isPlaying ? t('pause') : t('listen')}
          </button>
        </div>

        <div className="mixer-grid">
          {mixerTrackIds.map((tid) => {
            const tr = tracks[tid];
            const lvl = Math.min(100, Math.round((levels[tid] || 0) * 100));
            return (
              <div
                key={tid}
                className={`channel-strip ${activeTrackId === tid ? 'selected' : ''}`}
                onClick={() => selectTrack(tid)}
              >
                <div style={{ fontSize: 11, fontWeight: 700, textAlign: 'center' }}>{tr.name}</div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className="btn btn-sm"
                    style={{
                      padding: '2px 7px',
                      background: tr.audio.muted ? 'var(--red)' : undefined,
                      color: tr.audio.muted ? '#fff' : undefined
                    }}
                    onClick={(e) => { e.stopPropagation(); updateTrackAudio(tid, { muted: !tr.audio.muted }, true); }}
                  >
                    M
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{
                      padding: '2px 7px',
                      background: tr.audio.solo ? 'var(--yellow)' : undefined,
                      color: tr.audio.solo ? '#111' : undefined
                    }}
                    onClick={(e) => { e.stopPropagation(); updateTrackAudio(tid, { solo: !tr.audio.solo }, true); }}
                  >
                    S
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="vu-meter"><div className="vu-fill" style={{ height: `${lvl}%` }} /></div>
                  <div className="fader-wrap">
                    <input
                      type="range"
                      className="fader-vertical"
                      min={-36}
                      max={12}
                      step={0.5}
                      value={tr.audio.volumeDb}
                      onPointerDown={() => useEditorStore.getState().pushHistory()}
                      onChange={(e) => updateTrackAudio(tid, { volumeDb: parseFloat(e.target.value) })}
                    />
                  </div>
                </div>
                <span className="st-slider-val">
                  {tr.audio.volumeDb >= 0 ? '+' : ''}{tr.audio.volumeDb.toFixed(1)} dB
                </span>
              </div>
            );
          })}

          <div className="channel-strip" style={{ borderColor: 'rgba(249,115,22,0.45)' }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent)' }}>MASTER</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Выход</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <div className="vu-meter">
                <div className="vu-fill" style={{ height: `${Math.min(100, Math.round((levels.MASTER || 0) * 100))}%` }} />
              </div>
              <div className="fader-wrap">
                <input
                  type="range"
                  className="fader-vertical"
                  min={-36}
                  max={12}
                  step={0.5}
                  value={masterVolumeDb}
                  onChange={(e) => setMasterVolumeDb(parseFloat(e.target.value))}
                />
              </div>
            </div>
            <span className="st-slider-val">
              {masterVolumeDb >= 0 ? '+' : ''}{masterVolumeDb.toFixed(1)} dB
            </span>
          </div>
        </div>
      </section>

      <aside className="panel">
        <div className="panel-header"><span>{t('voicePanel')}</span></div>
        <div className="panel-scroll">
          {/* Beginner-friendly 1-slider Noise Removal card */}
          <div className="card" style={{ marginBottom: 14, borderColor: 'rgba(56,189,248,0.35)' }}>
            <div style={{ fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <Sparkles size={14} color="var(--cyan)" /> {t('voiceCardTitle')}
            </div>
            <StudioSlider
              label={t('denoiseSlider')}
              value={cleanupLevel}
              min={0}
              max={1}
              step={0.05}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => { setCleanupLevel(v); applyVoiceCleanupPreset(v); }}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <button
                className={`btn btn-sm ${autoDucking ? 'btn-active' : ''}`}
                onClick={() => setAutoDucking(!autoDucking)}
              >
                {t('autoDucking')}: {autoDucking ? t('on') : t('off')}
              </button>
              <button className="btn btn-sm btn-ai" onClick={autoCutSilence}>
                <AudioWaveform size={12} /> {t('cutSilence')}
              </button>
            </div>
          </div>

          {uiMode === 'pro' && (
            <>
              <div className="ctrl-section">
                <div className="ctrl-section-title"><span>4-Band EQ ({activeTrack.name})</span></div>
                <EqCurveSvg eq={activeTrack.audio.eq} highPassHz={activeTrack.audio.highPassHz} />
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', margin: '8px 0 10px' }}>
                  {EQ_PRESETS.map((p) => (
                    <button key={p.label} className="btn btn-sm" onClick={() => updateTrackAudio(activeTrackId, { eq: { ...p.eq } }, true)}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <StudioSlider label="Low (80Hz)" value={activeTrack.audio.eq.lowGain} min={-12} max={12} step={0.5} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`} onChange={(v) => updateTrackAudio(activeTrackId, { eq: { ...activeTrack.audio.eq, lowGain: v } })} />
                <StudioSlider label="LowMid (350Hz)" value={activeTrack.audio.eq.lowMidGain} min={-12} max={12} step={0.5} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`} onChange={(v) => updateTrackAudio(activeTrackId, { eq: { ...activeTrack.audio.eq, lowMidGain: v } })} />
                <StudioSlider label="Presence (2.5k)" value={activeTrack.audio.eq.highMidGain} min={-12} max={12} step={0.5} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`} onChange={(v) => updateTrackAudio(activeTrackId, { eq: { ...activeTrack.audio.eq, highMidGain: v } })} />
                <StudioSlider label="Air (10kHz)" value={activeTrack.audio.eq.highGain} min={-12} max={12} step={0.5} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`} onChange={(v) => updateTrackAudio(activeTrackId, { eq: { ...activeTrack.audio.eq, highGain: v } })} />
              </div>

              <div className="ctrl-section">
                <div className="ctrl-section-title"><span>Динамика и громкость</span></div>
                <div className="pill-group" style={{ marginBottom: 8 }}>
                  {([0, 80, 120] as const).map((hz) => (
                    <button key={hz} className={`pill-btn ${activeTrack.audio.highPassHz === hz ? 'active' : ''}`} onClick={() => updateTrackAudio(activeTrackId, { highPassHz: hz }, true)}>
                      {hz === 0 ? 'Без HPF' : `${hz} Hz`}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
                  {([
                    { id: 'off', label: 'Выкл' },
                    { id: 'voice', label: 'Голос' },
                    { id: 'broadcast', label: 'Эфир' },
                    { id: 'punchy', label: 'Панч' }
                  ] as Array<{ id: CompressorPreset; label: string }>).map((p) => (
                    <button key={p.id} className={`btn btn-sm ${activeTrack.audio.compressorPreset === p.id ? 'btn-active' : ''}`} onClick={() => updateTrackAudio(activeTrackId, { compressorPreset: p.id }, true)}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="pill-group">
                  {([
                    { v: null, label: 'Без норм.' },
                    { v: -16, label: '-16 LUFS' },
                    { v: -14, label: '-14 LUFS' }
                  ] as const).map((opt) => (
                    <button key={String(opt.v)} className={`pill-btn ${activeTrack.audio.normalizeTargetLufs === opt.v ? 'active' : ''}`} onClick={() => updateTrackAudio(activeTrackId, { normalizeTargetLufs: opt.v }, true)}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {selectedClip && !selectedClip.trackId.startsWith('T') && (
            <div className="ctrl-section" style={{ borderBottom: 'none' }}>
              <div className="ctrl-section-title"><span>Плавные фейды: {selectedClip.name}</span></div>
              <StudioSlider label="Fade In" value={selectedClip.audio.fadeIn} min={0} max={3} step={0.1} defaultValue={0} format={(v) => `${v.toFixed(1)}с`} onChange={(v) => setClipAudio(selectedClip.id, { fadeIn: v })} />
              <StudioSlider label="Fade Out" value={selectedClip.audio.fadeOut} min={0} max={3} step={0.1} defaultValue={0} format={(v) => `${v.toFixed(1)}с`} onChange={(v) => setClipAudio(selectedClip.id, { fadeOut: v })} />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
