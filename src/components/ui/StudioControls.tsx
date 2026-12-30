import { useRef } from 'react';
import { Diamond, CheckCircle2 } from 'lucide-react';
import { useEditorStore } from '../../store/useEditorStore';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  bipolar?: boolean;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  keyframeActive?: boolean;
  onToggleKeyframe?: () => void;
  recordHistory?: boolean;
}

/**
 * Custom studio-grade slider with filled track, optional bipolar center-zero fill,
 * double-click reset to default, and smooth mouse/touch Pointer Events.
 */
export function StudioSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  bipolar = false,
  format,
  onChange,
  keyframeActive,
  onToggleKeyframe,
  recordHistory = true
}: StudioSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const commitHistoryOnce = () => {
    if (recordHistory) useEditorStore.getState().pushHistory();
  };

  const resetToDefault = () => {
    if (Math.abs(value - defaultValue) > 1e-6) {
      commitHistoryOnce();
    }
    onChange(defaultValue);
  };

  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(1e-6, max - min)));
  const zeroRatio = Math.max(0, Math.min(1, (0 - min) / Math.max(1e-6, max - min)));

  const fillLeft = bipolar ? Math.min(ratio, zeroRatio) * 100 : 0;
  const fillWidth = bipolar ? Math.abs(ratio - zeroRatio) * 100 : ratio * 100;

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const raw = min + norm * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(snapped.toFixed(4)))));
  };

  const display = format ? format(value) : value.toFixed(2);

  return (
    <div className="st-slider-row">
      <div className="st-slider-top">
        <span
          className="st-slider-label"
          onDoubleClick={resetToDefault}
          title="Двойной клик — сбросить"
        >
          {label}
        </span>
        <div className="st-slider-right">
          <span className="st-slider-val" onDoubleClick={resetToDefault}>
            {display}
          </span>
          {onToggleKeyframe && (
            <button
              type="button"
              className={`st-kf-btn ${keyframeActive ? 'active' : ''}`}
              onClick={onToggleKeyframe}
              title={keyframeActive ? 'Убрать ключевой кадр' : 'Ключевой кадр на плейхеде'}
            >
              <Diamond size={11} fill={keyframeActive ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
      </div>
      <div
        ref={trackRef}
        className="st-slider-track"
        onPointerDown={(e) => {
          commitHistoryOnce();
          draggingRef.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={() => { draggingRef.current = false; }}
        onPointerCancel={() => { draggingRef.current = false; }}
        onDoubleClick={resetToDefault}
      >
        {bipolar && <div className="st-slider-zero" style={{ left: `${zeroRatio * 100}%` }} />}
        <div className="st-slider-fill" style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }} />
        <div className="st-slider-thumb" style={{ left: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

export function ToastHost() {
  const msg = useEditorStore((s) => s.toastMessage);
  if (!msg) return null;
  return (
    <div className="st-toast" role="status" aria-live="polite">
      <CheckCircle2 size={14} color="#10b981" />
      <span>{msg}</span>
    </div>
  );
}
