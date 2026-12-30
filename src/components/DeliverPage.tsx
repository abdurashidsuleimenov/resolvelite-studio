import { useEffect, useRef, useState } from 'react';
import { Rocket, Download, Share2, XCircle, CheckCircle2, Cpu } from 'lucide-react';
import { exportTimelineVideo, type ExportResult } from '../engine/exporter';
import {
  canNativeShareFile,
  isAndroidOrCapacitor,
  saveBlobFile,
  shareBlobFile
} from '../engine/fileDownload';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { ExportSettings } from '../types/project';
import { StudioSlider } from './ui/StudioControls';

const PRESETS: ExportSettings[] = [
  { presetName: '4K UHD — YouTube (16:9)', width: 3840, height: 2160, fps: 30, videoBitrateMbps: 24, includeAudio: true },
  { presetName: '4K Reels / Shorts (9:16)', width: 2160, height: 3840, fps: 30, videoBitrateMbps: 22, includeAudio: true },
  { presetName: 'Full HD 1080p (16:9)', width: 1920, height: 1080, fps: 30, videoBitrateMbps: 10, includeAudio: true },
  { presetName: 'Reels / Shorts 1080p (9:16)', width: 1080, height: 1920, fps: 30, videoBitrateMbps: 8, includeAudio: true },
  { presetName: 'Слабый ПК / Телефон (720p Fast)', width: 1280, height: 720, fps: 30, videoBitrateMbps: 4, includeAudio: true },
  { presetName: 'Square 1:1 (Instagram)', width: 1080, height: 1080, fps: 30, videoBitrateMbps: 6, includeAudio: true }
];

export function DeliverPage() {
  const projectName = useEditorStore((s) => s.projectName);
  const aspectPreset = useEditorStore((s) => s.aspectPreset);
  const clips = useEditorStore((s) => s.clips);
  const assets = useEditorStore((s) => s.assets);
  const tracks = useEditorStore((s) => s.tracks);
  const luts = useEditorStore((s) => s.luts);
  const autoDucking = useEditorStore((s) => s.autoDucking);
  const masterVolumeDb = useEditorStore((s) => s.masterVolumeDb);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const showToast = useEditorStore((s) => s.showToast);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const { t } = useT();

  const webcodecsReady =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  const [settings, setSettings] = useState<ExportSettings>(PRESETS[2]);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [result, setResult] = useState<ExportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ffmpegOnline, setFfmpegOnline] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (aspectPreset === '9:16') setSettings(PRESETS[3]);
    else if (aspectPreset === '1:1') setSettings(PRESETS[5]);
    else setSettings(PRESETS[2]);
  }, [aspectPreset]);

  useEffect(() => {
    // Only probe optional local FFmpeg bridge on desktop http/app origins (avoid Mixed Content on APK/HTTPS)
    const proto = typeof window !== 'undefined' ? window.location.protocol : '';
    if (isAndroidOrCapacitor() || (proto !== 'http:' && proto !== 'app:')) {
      setFfmpegOnline(false);
      return;
    }
    fetch('http://localhost:5174/health')
      .then((r) => setFfmpegOnline(r.ok))
      .catch(() => setFfmpegOnline(false));
  }, []);

  useEffect(() => {
    return () => {
      if (result?.url) URL.revokeObjectURL(result.url);
    };
  }, [result?.url]);

  const totalDuration = getTotalDuration();
  const estMb = ((settings.videoBitrateMbps * totalDuration) / 8).toFixed(1);

  const handleStart = async () => {
    setErrorMsg(null);
    if (result?.url) URL.revokeObjectURL(result.url);
    setResult(null);
    setIsPlaying(false);
    setExporting(true);
    setProgress(0);
    setStatus(t('preparingRender'));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await exportTimelineVideo({
        projectName,
        settings,
        clips,
        assets,
        tracks,
        luts,
        totalDuration,
        autoDucking,
        masterVolumeDb,
        onProgress: (p) => { setProgress(p.progress); setStatus(p.status); },
        signal: controller.signal
      });
      setResult(res);
      setStatus(t('exportFinished'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось выполнить экспорт');
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleConvertMp4 = async () => {
    if (!result) return;
    setStatus('Конвертация в H.264 MP4 через локальный FFmpeg...');
    try {
      const resp = await fetch('http://localhost:5174/transcode-mp4', {
        method: 'POST',
        headers: { 'Content-Type': result.mimeType || 'video/webm' },
        body: result.blob
      });
      if (!resp.ok) throw new Error('FFmpeg вернул ошибку');
      const mp4Blob = await resp.blob();
      const outName = result.filename.replace(/\.(webm|mp4)$/i, '_h264.mp4');
      await saveBlobFile(mp4Blob, outName, 'video/mp4');
      setStatus('Готово! H.264 MP4 скачан.');
    } catch {
      setErrorMsg('Не удалось связаться с локальным FFmpeg bridge (порт 5174).');
    }
  };

  return (
    <div className="deliver-page">
      <aside className="panel">
        <div className="panel-header"><span>{t('exportPresets')}</span></div>
        <div className="panel-scroll">
          {PRESETS.map((p) => (
            <div
              key={p.presetName}
              className={`deliver-preset-card ${settings.presetName === p.presetName ? 'active' : ''}`}
              onClick={() => !exporting && setSettings(p)}
            >
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>{p.presetName}</div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, fontFamily: 'var(--font-mono)' }}>
                {p.width}×{p.height} · {p.fps} fps · {p.videoBitrateMbps} Mbps
              </div>
            </div>
          ))}
        </div>
      </aside>

      <section className="panel">
        <div className="panel-header">
          <span>{t('exportVideo')}</span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 10,
              color: webcodecsReady || ffmpegOnline ? 'var(--emerald)' : 'var(--text-muted)'
            }}
          >
            <Cpu size={12} />{' '}
            {webcodecsReady
              ? t('webcodecsBadge')
              : ffmpegOnline
              ? t('ffmpegOnline')
              : t('browserRender')}
          </span>
        </div>

        <div className="panel-scroll" style={{ maxWidth: 660 }}>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 10, marginBottom: 12 }}>
              <label style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                {t('widthPx')}
                <input type="number" className="st-input" value={settings.width} disabled={exporting} onChange={(e) => setSettings({ ...settings, presetName: 'Custom', width: Math.max(320, parseInt(e.target.value, 10) || 1280) })} style={{ marginTop: 4 }} />
              </label>
              <label style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                {t('heightPx')}
                <input type="number" className="st-input" value={settings.height} disabled={exporting} onChange={(e) => setSettings({ ...settings, presetName: 'Custom', height: Math.max(320, parseInt(e.target.value, 10) || 720) })} style={{ marginTop: 4 }} />
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <span className="st-slider-label">{t('fpsLabel')}</span>
              <div className="pill-group">
                {([24, 30, 60] as const).map((f) => (
                  <button key={f} disabled={exporting} className={`pill-btn ${settings.fps === f ? 'active' : ''}`} onClick={() => setSettings({ ...settings, fps: f })}>
                    {f} fps
                  </button>
                ))}
              </div>
            </div>

            <StudioSlider
              label={t('bitrate')}
              value={settings.videoBitrateMbps}
              min={2}
              max={40}
              step={1}
              defaultValue={10}
              format={(v) => `${Math.round(v)} Mbps`}
              onChange={(v) => setSettings({ ...settings, videoBitrateMbps: Math.round(v) })}
            />

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={settings.includeAudio} disabled={exporting} onChange={(e) => setSettings({ ...settings, includeAudio: e.target.checked })} />
              {t('includeAudio')}
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
              {t('durationLabel')}: <strong style={{ color: '#fff' }}>{totalDuration.toFixed(1)} {t('sec')}</strong> · {t('sizeEstLabel')}: <strong style={{ color: '#fff' }}>~{estMb} {t('mb')}</strong>
            </div>

            {!exporting ? (
              <button className="btn btn-accent" style={{ padding: '9px 18px', fontSize: 13 }} onClick={handleStart}>
                <Rocket size={15} /> {t('startRender')}
              </button>
            ) : (
              <button className="btn btn-danger" onClick={() => abortRef.current?.abort()}>
                <XCircle size={15} /> {t('cancel')}
              </button>
            )}
          </div>

          {(exporting || progress > 0) && (
            <div style={{ marginBottom: 14 }}>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                {Math.round(progress * 100)}% — {status}
              </div>
            </div>
          )}

          {errorMsg && (
            <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,0.16)', border: '1px solid var(--red)', color: '#fecaca', fontSize: 12 }}>
              {errorMsg}
            </div>
          )}

          {result && (
            <div className="card" style={{ borderColor: 'var(--emerald)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--emerald)', fontWeight: 700, marginBottom: 10 }}>
                <CheckCircle2 size={16} /> {t('done')}: {result.filename} ({(result.blob.size / (1024 * 1024)).toFixed(2)} {t('mb')})
              </div>
              <video src={result.url} controls style={{ width: '100%', maxHeight: 280, borderRadius: 8, background: '#000', marginBottom: 10 }} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={async () => {
                    try {
                      const mode = await saveBlobFile(result.blob, result.filename, result.mimeType);
                      if (mode === 'capacitor') {
                        showToast(`${t('savedToDocs')} ${result.filename}`);
                      }
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Ошибка сохранения');
                    }
                  }}
                >
                  <Download size={14} /> {t('downloadVideo')}
                </button>
                {canNativeShareFile(result.filename, result.mimeType) && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void shareBlobFile(result.blob, result.filename, result.mimeType)}
                  >
                    <Share2 size={14} /> {t('shareVideo')}
                  </button>
                )}
                {ffmpegOnline && !result.filename.endsWith('.mp4') && (
                  <button className="btn btn-ai" onClick={handleConvertMp4}>
                    <Cpu size={14} /> {t('convertMp4')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
