import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Copy, Upload, Activity, Trash2, Plus } from 'lucide-react';
import { parseCubeLut } from '../engine/cubeLutParser';
import { isAndroidOrCapacitor } from '../engine/fileDownload';
import { evaluateCurve256 } from '../engine/curvesMath';
import { renderVideoScope } from '../engine/scopesEngine';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import {
  COLOR_PRESET_DEFS,
  createDefaultColorWheel,
  createDefaultCurves,
  type ColorCurves,
  type ColorWheelValues,
  type CurvePoint,
  type ScopeMode
} from '../types/project';
import { StudioSlider } from './ui/StudioControls';
import { subscribeViewerFrame, Viewer } from './Viewer';

function ColorWheelControl({
  title,
  value,
  onChange,
  onReset
}: {
  title: string;
  value: ColorWheelValues;
  onChange: (next: ColorWheelValues) => void;
  onReset: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const size = c.width;
    const r = size / 2;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - r) / (r - 2);
        const dy = (y - r) / (r - 2);
        const dist = Math.sqrt(dx * dx + dy * dy);
        const i = (y * size + x) * 4;
        if (dist > 1) { data[i + 3] = 0; continue; }
        const angle = Math.atan2(dy, dx);
        const hue = ((angle * 180) / Math.PI + 360) % 360;
        const sat = Math.min(1, dist);
        const cVal = sat * 0.86;
        const hSeg = hue / 60;
        const xVal = cVal * (1 - Math.abs((hSeg % 2) - 1));
        let rr = 0, gg = 0, bb = 0;
        if (hSeg < 1) { rr = cVal; gg = xVal; }
        else if (hSeg < 2) { rr = xVal; gg = cVal; }
        else if (hSeg < 3) { gg = cVal; bb = xVal; }
        else if (hSeg < 4) { gg = xVal; bb = cVal; }
        else if (hSeg < 5) { rr = xVal; bb = cVal; }
        else { rr = cVal; bb = xVal; }
        const base = 0.22 + (1 - sat) * 0.14;
        data[i] = Math.round(Math.min(1, base + rr * 0.72) * 255);
        data[i + 1] = Math.round(Math.min(1, base + gg * 0.72) * 255);
        data[i + 2] = Math.round(Math.min(1, base + bb * 0.72) * 255);
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(r, 4); ctx.lineTo(r, size - 4);
    ctx.moveTo(4, r); ctx.lineTo(size - 4, r);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(r, r, r - 2, 0, Math.PI * 2); ctx.stroke();
  }, []);

  const puckX = Math.max(-1, Math.min(1, value.r - value.b * 0.65 - value.g * 0.35));
  const puckY = Math.max(-1, Math.min(1, -(value.g * 0.85 - value.b * 0.45 - value.r * 0.2)));

  const applyPointer = (clientX: number, clientY: number) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    let ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    const len = Math.sqrt(nx * nx + ny * ny);
    if (len > 1) { nx /= len; ny /= len; }
    const angle = Math.atan2(ny, nx);
    const mag = Math.min(1, len);
    onChange({
      ...value,
      r: Math.cos(angle) * mag * 0.65,
      g: Math.cos(angle + (2 * Math.PI) / 3) * mag * 0.65,
      b: Math.cos(angle - (2 * Math.PI) / 3) * mag * 0.65
    });
  };

  return (
    <div className="wheel-card">
      <div className="wheel-title-row">
        <span>{title}</span>
        <button className="st-kf-btn" onClick={onReset} title={`Сбросить ${title}`}>
          <RotateCcw size={11} />
        </button>
      </div>
      <div
        ref={wrapRef}
        className="wheel-canvas-wrap"
        onPointerDown={(e) => {
          useEditorStore.getState().pushHistory();
          draggingRef.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          applyPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => { if (draggingRef.current) applyPointer(e.clientX, e.clientY); }}
        onPointerUp={() => { draggingRef.current = false; }}
        onPointerCancel={() => { draggingRef.current = false; }}
        onDoubleClick={onReset}
      >
        <canvas ref={canvasRef} width={146} height={146} style={{ width: '100%', height: '100%', borderRadius: '50%' }} />
        <div
          style={{
            position: 'absolute',
            left: `${50 + puckX * 40}%`,
            top: `${50 + puckY * 40}%`,
            width: 14,
            height: 14,
            borderRadius: '50%',
            transform: 'translate(-50%, -50%)',
            border: '2px solid #fff',
            background: 'rgba(20,21,23,0.45)',
            boxShadow: '0 0 6px rgba(0,0,0,0.9)',
            pointerEvents: 'none'
          }}
        />
      </div>
      <div style={{ width: '100%' }}>
        <StudioSlider
          label="Яркость (Y)"
          value={value.y}
          min={-0.6}
          max={0.6}
          step={0.01}
          defaultValue={0}
          bipolar
          format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
          onChange={(y) => onChange({ ...value, y })}
        />
      </div>
    </div>
  );
}

function CurvesEditor({ curves, onChange }: { curves: ColorCurves; onChange: (next: ColorCurves) => void }) {
  const [channel, setChannel] = useState<'master' | 'r' | 'g' | 'b'>('master');
  const svgRef = useRef<SVGSVGElement>(null);
  const dragIdxRef = useRef<number | null>(null);

  const pts = curves[channel];
  const samples = evaluateCurve256(pts);
  const pathD = Array.from(samples)
    .filter((_, i) => i % 4 === 0 || i === 255)
    .map((val, idx, arr) => `${idx === 0 ? 'M' : 'L'}${((idx / (arr.length - 1)) * 220).toFixed(1)},${((1 - val / 255) * 160).toFixed(1)}`)
    .join(' ');
  const colorMap = { master: '#f8fafc', r: '#ef4444', g: '#10b981', b: '#3b82f6' };

  const clientToNorm = (cx: number, cy: number): CurvePoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (cx - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, 1 - (cy - rect.top) / rect.height))
    };
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, padding: 14, alignItems: 'center', overflowY: 'auto' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="pill-group">
          {([
            { id: 'master', label: 'Y' },
            { id: 'r', label: 'R' },
            { id: 'g', label: 'G' },
            { id: 'b', label: 'B' }
          ] as const).map((ch) => (
            <button key={ch.id} className={`pill-btn ${channel === ch.id ? 'active' : ''}`} onClick={() => setChannel(ch.id)}>
              {ch.label}
            </button>
          ))}
        </div>
        <button className="btn btn-sm" onClick={() => { useEditorStore.getState().pushHistory(); onChange(createDefaultCurves()); }}>
          <RotateCcw size={12} /> Сбросить кривые
        </button>
      </div>

      <svg
        ref={svgRef}
        viewBox="0 0 220 160"
        style={{ width: 260, height: 185, maxWidth: '100%', background: '#0c0e13', border: '1px solid var(--border)', borderRadius: 8, touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={(e) => {
          useEditorStore.getState().pushHistory();
          const p = clientToNorm(e.clientX, e.clientY);
          const nearIdx = pts.findIndex((pt) => Math.hypot(pt.x - p.x, pt.y - p.y) < 0.08);
          if (nearIdx >= 0) dragIdxRef.current = nearIdx;
          else {
            const added = [...pts, p].sort((a, b) => a.x - b.x);
            dragIdxRef.current = added.indexOf(p);
            onChange({ ...curves, [channel]: added });
          }
          (e.target as Element).setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragIdxRef.current === null) return;
          const p = clientToNorm(e.clientX, e.clientY);
          const nextPts = pts.map((pt, i) => (i === dragIdxRef.current ? p : pt)).sort((a, b) => a.x - b.x);
          onChange({ ...curves, [channel]: nextPts });
        }}
        onPointerUp={() => { dragIdxRef.current = null; }}
      >
        {[1, 2, 3].map((i) => (
          <g key={i}>
            <line x1={(220 * i) / 4} y1={0} x2={(220 * i) / 4} y2={160} stroke="rgba(255,255,255,0.08)" />
            <line x1={0} y1={(160 * i) / 4} x2={220} y2={(160 * i) / 4} stroke="rgba(255,255,255,0.08)" />
          </g>
        ))}
        <line x1={0} y1={160} x2={220} y2={0} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
        <path d={pathD} fill="none" stroke={colorMap[channel]} strokeWidth={2.4} />
        {pts.map((pt, i) => (
          <circle
            key={i}
            cx={pt.x * 220}
            cy={(1 - pt.y) * 160}
            r={5.5}
            fill={colorMap[channel]}
            stroke="#0e0f12"
            strokeWidth={2}
            onDoubleClick={(ev) => {
              ev.stopPropagation();
              if (pts.length > 2) onChange({ ...curves, [channel]: pts.filter((_, idx) => idx !== i) });
            }}
          />
        ))}
      </svg>
    </div>
  );
}

export function ColorPage() {
  const uiMode = useEditorStore((s) => s.uiMode);
  const [subTab, setSubTab] = useState<'looks' | 'wheels' | 'primaries' | 'curves' | 'luts'>(
    uiMode === 'simple' ? 'looks' : 'wheels'
  );
  const [draggingLut, setDraggingLut] = useState(false);
  const scopeCanvasRef = useRef<HTMLCanvasElement>(null);
  const lutFileRef = useRef<HTMLInputElement>(null);
  const { t } = useT();

  const clips = useEditorStore((s) => s.clips);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const currentTime = useEditorStore((s) => s.currentTime);
  const luts = useEditorStore((s) => s.luts);
  const scopeMode = useEditorStore((s) => s.scopeMode);
  const setScopeMode = useEditorStore((s) => s.setScopeMode);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const applyColorPreset = useEditorStore((s) => s.applyColorPreset);
  const resetClipColor = useEditorStore((s) => s.resetClipColor);
  const copyGradeToAllClips = useEditorStore((s) => s.copyGradeToAllClips);
  const registerCustomLut = useEditorStore((s) => s.registerCustomLut);
  const removeCustomLut = useEditorStore((s) => s.removeCustomLut);
  const showToast = useEditorStore((s) => s.showToast);

  const clip =
    clips.find((c) => c.id === selectedClipId && c.trackId.startsWith('V')) ||
    clips.find((c) => c.trackId.startsWith('V') && currentTime >= c.startTime && currentTime < c.startTime + c.duration) ||
    clips.find((c) => c.trackId.startsWith('V')) ||
    null;

  useEffect(() => {
    if (uiMode !== 'pro') return;
    let lastDraw = 0;
    const drawScope = (force = false) => {
      const now = performance.now();
      if (!force && now - lastDraw < 66) return;
      lastDraw = now;
      const src = useEditorStore.getState().previewCanvas;
      const dst = scopeCanvasRef.current;
      if (src && dst) renderVideoScope(src, dst, useEditorStore.getState().scopeMode);
    };
    const initRaf = requestAnimationFrame(() => drawScope(true));
    const unsub = subscribeViewerFrame(() => drawScope(false));
    return () => {
      cancelAnimationFrame(initRaf);
      unsub();
    };
  }, [uiMode, scopeMode]);

  const handleLutFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let lastLutId: string | null = null;
    for (const file of Array.from(files)) {
      try {
        const lut = parseCubeLut(await file.text(), file.name.replace(/\.cube$/i, ''));
        registerCustomLut(lut);
        lastLutId = lut.id;
        showToast(`${t('lutSaved')} ${lut.name}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка загрузки .cube LUT');
      }
    }
    if (clip && lastLutId) {
      updateClipColor(clip.id, { lutId: lastLutId, lutIntensity: 0.85 }, true);
    }
  };

  const customLuts = luts.filter((l) => l.isCustom);

  return (
    <div className="color-page">
      <div className={`color-top-row ${uiMode === 'simple' ? 'no-scopes' : ''}`}>
        <Viewer />
        {uiMode === 'pro' && (
          <aside className="panel">
            <div className="panel-header">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Activity size={13} color="var(--emerald)" /> Scopes
              </span>
              <div className="pill-group">
                {([
                  { id: 'waveform', label: 'WF' },
                  { id: 'parade', label: 'RGB' },
                  { id: 'histogram', label: 'Hist' }
                ] as Array<{ id: ScopeMode; label: string }>).map((m) => (
                  <button key={m.id} className={`pill-btn ${scopeMode === m.id ? 'active' : ''}`} onClick={() => setScopeMode(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="panel-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <canvas ref={scopeCanvasRef} width={280} height={170} className="scope-canvas" />
              {clip && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn btn-sm" onClick={() => copyGradeToAllClips(clip.id)}>
                    <Copy size={12} /> На все клипы
                  </button>
                  <button className="btn btn-sm" onClick={() => resetClipColor(clip.id)}>
                    <RotateCcw size={12} /> Сброс
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      <section className="color-bottom-row">
        <div className="color-tabs">
          <div className="pill-group">
            <button className={`pill-btn ${subTab === 'looks' ? 'active' : ''}`} onClick={() => setSubTab('looks')}>
              {t('tabLooks')}
            </button>
            <button className={`pill-btn ${subTab === 'wheels' ? 'active' : ''}`} onClick={() => setSubTab('wheels')}>
              {t('tabWheels')}
            </button>
            <button className={`pill-btn ${subTab === 'primaries' ? 'active' : ''}`} onClick={() => setSubTab('primaries')}>
              {t('tabBalance')}
            </button>
            <button className={`pill-btn ${subTab === 'curves' ? 'active' : ''}`} onClick={() => setSubTab('curves')}>
              {t('tabCurves')}
            </button>
            <button className={`pill-btn ${subTab === 'luts' ? 'active' : ''}`} onClick={() => setSubTab('luts')}>
              {t('tabLuts')}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {clip && (
              <button className="btn btn-sm" onClick={() => copyGradeToAllClips(clip.id)}>
                <Copy size={12} /> <span className="hide-mobile">{t('copyAll')}</span>
              </button>
            )}
            <button className="btn btn-sm btn-accent" onClick={() => lutFileRef.current?.click()}>
              <Upload size={12} /> {t('addCustomLut')}
            </button>
          </div>
          <input ref={lutFileRef} type="file" multiple accept={isAndroidOrCapacitor() ? undefined : '.cube'} style={{ display: 'none' }} onChange={(e) => { handleLutFiles(e.target.files); e.target.value = ''; }} />
        </div>

        {!clip ? (
          <div style={{ padding: 18, color: 'var(--text-muted)' }}>{t('noVideoClip')}</div>
        ) : subTab === 'looks' ? (
          <div style={{ overflowY: 'auto' }}>
            <div className="preset-strip">
              <div
                className="look-card"
                style={{ borderStyle: 'dashed', borderColor: 'rgba(249,115,22,0.55)', justifyContent: 'center', alignItems: 'center' }}
                onClick={() => lutFileRef.current?.click()}
              >
                <div className="look-swatch" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(249,115,22,0.14)', width: '100%' }}>
                  <Plus size={18} color="#f97316" />
                </div>
                <span className="look-name" style={{ color: '#fdba74' }}>{t('addCustomLut')}</span>
              </div>
              {COLOR_PRESET_DEFS.map((p) => (
                <div key={p.id} className="look-card" onClick={() => applyColorPreset(p.id, clip.id)}>
                  <div className="look-swatch" style={{ background: p.gradient }} />
                  <span className="look-name">{p.label}</span>
                </div>
              ))}
              {customLuts.map((lut) => (
                <div key={lut.id} className={`look-card ${clip.colorGrade.lutId === lut.id ? 'active' : ''}`} onClick={() => updateClipColor(clip.id, { lutId: lut.id, lutIntensity: 0.85 }, true)}>
                  <div className="look-swatch" style={{ background: lut.previewGradient || 'linear-gradient(135deg, #334155, #f97316, #fde047)' }} />
                  <span className="look-name">{lut.name}</span>
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '4px 22px', padding: '12px 16px' }}>
              <StudioSlider label={t('brightness')} value={clip.colorGrade.exposure} min={-2.5} max={2.5} step={0.02} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`} onChange={(v) => updateClipColor(clip.id, { exposure: v })} />
              <StudioSlider label={t('contrast')} value={clip.colorGrade.contrast} min={0.4} max={1.9} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { contrast: v })} />
              <StudioSlider label={t('tempWarm')} value={clip.colorGrade.temperature} min={-1} max={1} step={0.01} defaultValue={0} bipolar format={(v) => v.toFixed(2)} onChange={(v) => updateClipColor(clip.id, { temperature: v })} />
              <StudioSlider label={t('saturation')} value={clip.colorGrade.saturation} min={0} max={2} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { saturation: v })} />
              <StudioSlider label={t('lutStrength')} value={clip.colorGrade.lutIntensity} min={0} max={1} step={0.01} defaultValue={0.75} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { lutIntensity: v })} />
              <StudioSlider label={t('vignette')} value={clip.colorGrade.vignette} min={0} max={1} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { vignette: v })} />
            </div>
          </div>
        ) : subTab === 'wheels' ? (
          <div className="wheels-grid">
            <ColorWheelControl title="Lift (Тени)" value={clip.colorGrade.lift} onChange={(lift) => updateClipColor(clip.id, { lift })} onReset={() => updateClipColor(clip.id, { lift: createDefaultColorWheel() }, true)} />
            <ColorWheelControl title="Gamma (Средние)" value={clip.colorGrade.gamma} onChange={(gamma) => updateClipColor(clip.id, { gamma })} onReset={() => updateClipColor(clip.id, { gamma: createDefaultColorWheel() }, true)} />
            <ColorWheelControl title="Gain (Света)" value={clip.colorGrade.gain} onChange={(gain) => updateClipColor(clip.id, { gain })} onReset={() => updateClipColor(clip.id, { gain: createDefaultColorWheel() }, true)} />
          </div>
        ) : subTab === 'primaries' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '4px 22px', padding: '12px 16px', overflowY: 'auto' }}>
            <StudioSlider label="Экспозиция" value={clip.colorGrade.exposure} min={-2.5} max={2.5} step={0.02} defaultValue={0} bipolar format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`} onChange={(v) => updateClipColor(clip.id, { exposure: v })} />
            <StudioSlider label="Контраст" value={clip.colorGrade.contrast} min={0.25} max={2} step={0.01} defaultValue={1} format={(v) => v.toFixed(2)} onChange={(v) => updateClipColor(clip.id, { contrast: v })} />
            <StudioSlider label="Pivot" value={clip.colorGrade.pivot} min={0.1} max={0.9} step={0.01} defaultValue={0.435} format={(v) => v.toFixed(2)} onChange={(v) => updateClipColor(clip.id, { pivot: v })} />
            <StudioSlider label="Света" value={clip.colorGrade.highlights} min={-1} max={1} step={0.01} defaultValue={0} bipolar onChange={(v) => updateClipColor(clip.id, { highlights: v })} />
            <StudioSlider label="Тени" value={clip.colorGrade.shadows} min={-1} max={1} step={0.01} defaultValue={0} bipolar onChange={(v) => updateClipColor(clip.id, { shadows: v })} />
            <StudioSlider label="Температура" value={clip.colorGrade.temperature} min={-1} max={1} step={0.01} defaultValue={0} bipolar onChange={(v) => updateClipColor(clip.id, { temperature: v })} />
            <StudioSlider label="Оттенок (Tint)" value={clip.colorGrade.tint} min={-1} max={1} step={0.01} defaultValue={0} bipolar onChange={(v) => updateClipColor(clip.id, { tint: v })} />
            <StudioSlider label="Насыщенность" value={clip.colorGrade.saturation} min={0} max={2} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { saturation: v })} />
            <StudioSlider label="Vibrance" value={clip.colorGrade.vibrance} min={-1} max={1} step={0.01} defaultValue={0} bipolar onChange={(v) => updateClipColor(clip.id, { vibrance: v })} />
            <StudioSlider label="Резкость" value={clip.colorGrade.sharpness} min={0} max={1} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { sharpness: v })} />
            <StudioSlider label="Виньетка" value={clip.colorGrade.vignette} min={0} max={1} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { vignette: v })} />
          </div>
        ) : subTab === 'curves' ? (
          <CurvesEditor curves={clip.colorGrade.curves} onChange={(curves) => updateClipColor(clip.id, { curves })} />
        ) : (
          <div style={{ padding: '12px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              className={`asset-dropzone ${draggingLut ? 'dragging' : ''}`}
              style={{ marginBottom: 2, padding: '10px 12px' }}
              onClick={() => lutFileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDraggingLut(true); }}
              onDragLeave={() => setDraggingLut(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingLut(false);
                handleLutFiles(e.dataTransfer.files);
              }}
            >
              <Upload size={15} style={{ marginRight: 6, verticalAlign: 'middle', color: 'var(--accent)' }} />
              <span style={{ fontSize: 11.5, fontWeight: 600 }}>{t('dropCubeHere')}</span>
            </div>

            <div style={{ maxWidth: 320 }}>
              <StudioSlider label={t('lutStrength')} value={clip.colorGrade.lutIntensity} min={0} max={1} step={0.01} defaultValue={0.75} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipColor(clip.id, { lutIntensity: v })} />
            </div>
            <div className="lut-grid">
              <div className={`lut-card ${clip.colorGrade.lutId === 'none' ? 'active' : ''}`} onClick={() => updateClipColor(clip.id, { lutId: 'none' }, true)}>
                <div className="lut-swatch" style={{ background: 'linear-gradient(135deg, #27272a, #52525b)' }} />
                <span style={{ fontSize: 11, fontWeight: 600 }}>{t('noLut')}</span>
              </div>
              {luts.map((lut) => (
                <div key={lut.id} className={`lut-card ${clip.colorGrade.lutId === lut.id ? 'active' : ''}`} onClick={() => updateClipColor(clip.id, { lutId: lut.id }, true)}>
                  <div className="lut-swatch" style={{ background: lut.previewGradient || 'linear-gradient(135deg, #334155, #f97316)' }} />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {lut.name}
                    </span>
                    {lut.isCustom && (
                      <button
                        className="st-kf-btn"
                        title={t('deleteLut')}
                        onClick={(e) => { e.stopPropagation(); removeCustomLut(lut.id); }}
                      >
                        <Trash2 size={11} color="#ef4444" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
