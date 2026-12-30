import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Columns2,
  EyeOff,
  Maximize2,
  Minimize2,
  X,
  PanelLeft,
  PanelRight
} from 'lucide-react';
import { audioEngine } from '../engine/audioEngine';
import { useT } from '../i18n/translations';
import { buildRenderLayers } from '../engine/exporter';
import { mediaManager } from '../engine/mediaManager';
import { renderTitlesOverlay } from '../engine/titleRenderer';
import { WebGLVideoRenderer } from '../engine/webglRenderer';
import { useEditorStore } from '../store/useEditorStore';
import { getAspectDimensions } from '../types/project';

const viewerFrameListeners = new Set<() => void>();

export function subscribeViewerFrame(cb: () => void): () => void {
  viewerFrameListeners.add(cb);
  return () => {
    viewerFrameListeners.delete(cb);
  };
}

function notifyViewerFrame(): void {
  viewerFrameListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

function formatTimecode(sec: number, fps = 30): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const frames = Math.floor((s % 1) * fps);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function Viewer({
  onToggleLeft,
  onToggleRight
}: {
  onToggleLeft?: () => void;
  onToggleRight?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const titleCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<WebGLVideoRenderer | null>(null);
  const nativeFsActiveRef = useRef(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    mode: 'wipe' | 'move';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    committed?: boolean;
  } | null>(null);

  const aspectPreset = useEditorStore((s) => s.aspectPreset);
  const proxyScale = useEditorStore((s) => s.proxyScale);
  const currentTime = useEditorStore((s) => s.currentTime);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const isLooping = useEditorStore((s) => s.isLooping);
  const compareMode = useEditorStore((s) => s.compareMode);
  const splitPos = useEditorStore((s) => s.splitPos);
  const globalBypassColor = useEditorStore((s) => s.globalBypassColor);
  const clips = useEditorStore((s) => s.clips);
  const tracks = useEditorStore((s) => s.tracks);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setPreviewCanvas = useEditorStore((s) => s.setPreviewCanvas);

  const togglePlay = useEditorStore((s) => s.togglePlay);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsLooping = useEditorStore((s) => s.setIsLooping);
  const setCompareMode = useEditorStore((s) => s.setCompareMode);
  const setSplitPos = useEditorStore((s) => s.setSplitPos);
  const setGlobalBypassColor = useEditorStore((s) => s.setGlobalBypassColor);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const { t } = useT();

  const totalDuration = getTotalDuration();
  const dims = getAspectDimensions(aspectPreset);
  const proxyW = Math.round(dims.width * proxyScale);
  const proxyH = Math.round(dims.height * proxyScale);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
            ? prev
            : { w: r.width, h: r.height }
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const enterFullscreen = () => {
    setIsFullscreen(true);
    const el = wrapRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      el.requestFullscreen()
        .then(() => {
          nativeFsActiveRef.current = true;
        })
        .catch(() => {
          nativeFsActiveRef.current = false;
        });
    }
  };

  const exitFullscreen = () => {
    setIsFullscreen(false);
    nativeFsActiveRef.current = false;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const toggleFullscreen = () => {
    if (isFullscreen) exitFullscreen();
    else enterFullscreen();
  };

  useEffect(() => {
    const onFsChange = () => {
      if (nativeFsActiveRef.current && !document.fullscreenElement) {
        nativeFsActiveRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        exitFullscreen();
      }
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [isFullscreen]);

  let frameStyle: React.CSSProperties;
  if (stageSize.w > 0 && stageSize.h > 0) {
    const pad = isFullscreen ? 8 : 24;
    const availW = Math.max(120, stageSize.w - pad);
    const availH = Math.max(120, stageSize.h - pad);
    const fitScale = Math.min(availW / dims.width, availH / dims.height);
    frameStyle = {
      width: Math.max(80, Math.floor(dims.width * fitScale)),
      height: Math.max(80, Math.floor(dims.height * fitScale))
    };
  } else {
    frameStyle = {
      aspectRatio: `${dims.width} / ${dims.height}`,
      height: aspectPreset === '9:16' ? '100%' : undefined,
      width: aspectPreset === '16:9' ? '100%' : undefined
    };
  }

  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    const renderer = new WebGLVideoRenderer(canvas);
    rendererRef.current = renderer;
    setPreviewCanvas(canvas);
    return () => {
      setPreviewCanvas(null);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [setPreviewCanvas]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let disposed = false;

    const tick = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const state = useEditorStore.getState();
      let t = state.currentTime;
      if (state.isPlaying) {
        t += dt;
        const maxDur = state.getTotalDuration();
        if (t >= maxDur) {
          if (state.isLooping) t = 0;
          else {
            t = maxDur;
            state.setIsPlaying(false);
          }
        }
        state.setCurrentTime(t);
      }

      const fresh = useEditorStore.getState();
      const d = getAspectDimensions(fresh.aspectPreset);
      const rw = Math.max(160, Math.round(d.width * fresh.proxyScale));
      const rh = Math.max(160, Math.round(d.height * fresh.proxyScale));

      const assetsMap = new Map(fresh.assets.map((a) => [a.id, a]));
      audioEngine.syncTracks(fresh.tracks, fresh.masterVolumeDb);
      mediaManager.syncMediaPlayback(fresh.clips, assetsMap, fresh.currentTime, fresh.isPlaying, fresh.autoDucking);

      const renderer = rendererRef.current;
      if (renderer && renderer.isWebGL2Ready) {
        renderer.setSize(rw, rh);
        const layers = buildRenderLayers(
          fresh.clips,
          assetsMap,
          fresh.tracks,
          fresh.luts,
          fresh.currentTime,
          rw,
          rh,
          !fresh.isPlaying
        );
        renderer.renderFrame(layers, {
          compareMode: fresh.compareMode,
          splitPos: fresh.splitPos,
          globalBypass: fresh.globalBypassColor
        });
      }

      const tCanvas = titleCanvasRef.current;
      if (tCanvas) {
        if (tCanvas.width !== rw || tCanvas.height !== rh) {
          tCanvas.width = rw;
          tCanvas.height = rh;
        }
        const ctx = tCanvas.getContext('2d');
        if (ctx) {
          const hiddenTitles = new Set(
            Object.values(fresh.tracks)
              .filter((tr) => tr.kind === 'title' && tr.hidden)
              .map((tr) => tr.id)
          );
          renderTitlesOverlay(ctx, rw, rh, fresh.clips, fresh.currentTime, true, hiddenTitles);
        }
      }

      notifyViewerFrame();

      if (!disposed && useEditorStore.getState().isPlaying && rafId === 0) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const scheduleRender = () => {
      if (disposed || rafId !== 0) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const unsubStore = useEditorStore.subscribe((next, prev) => {
      const needsRender =
        next.currentTime !== prev.currentTime ||
        next.isPlaying !== prev.isPlaying ||
        next.clips !== prev.clips ||
        next.assets !== prev.assets ||
        next.tracks !== prev.tracks ||
        next.luts !== prev.luts ||
        next.aspectPreset !== prev.aspectPreset ||
        next.proxyScale !== prev.proxyScale ||
        next.compareMode !== prev.compareMode ||
        next.splitPos !== prev.splitPos ||
        next.globalBypassColor !== prev.globalBypassColor ||
        next.masterVolumeDb !== prev.masterVolumeDb ||
        next.autoDucking !== prev.autoDucking;
      if (needsRender) {
        if (next.isPlaying && !prev.isPlaying) lastTs = performance.now();
        scheduleRender();
      }
    });

    const unsubMedia = mediaManager.subscribeMediaFrame(scheduleRender);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => scheduleRender()).catch(() => {});
    }

    scheduleRender();

    return () => {
      disposed = true;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      unsubStore();
      unsubMedia();
    };
  }, []);

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (!selectedClipId || !frameRef.current) return;
    const clip = clips.find((c) => c.id === selectedClipId);
    if (
      !clip ||
      (!clip.trackId.startsWith('V') && !clip.trackId.startsWith('T')) ||
      tracks[clip.trackId]?.locked
    ) {
      return;
    }
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      active: true,
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      origX: clip.transform.x,
      origY: clip.transform.y,
      committed: false
    };
  };

  const handleWipePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      active: true,
      mode: 'wipe',
      startX: e.clientX,
      startY: e.clientY,
      origX: splitPos,
      origY: 0
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const ds = dragStateRef.current;
    if (!ds || !ds.active || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    if (ds.mode === 'wipe') {
      setSplitPos((e.clientX - rect.left) / Math.max(1, rect.width));
      return;
    }
    if (selectedClipId) {
      const commit = !ds.committed;
      ds.committed = true;
      const dx = ((e.clientX - ds.startX) / Math.max(1, rect.width)) * 2;
      const dy = ((e.clientY - ds.startY) / Math.max(1, rect.height)) * 2;
      updateClipTransform(
        selectedClipId,
        {
          x: Math.max(-1.5, Math.min(1.5, ds.origX + dx)),
          y: Math.max(-1.5, Math.min(1.5, ds.origY + dy))
        },
        commit
      );
    }
  };

  return (
    <div
      ref={wrapRef}
      className={`viewer-wrap ${aspectPreset === '9:16' ? 'viewer-portrait' : aspectPreset === '1:1' ? 'viewer-square' : ''} ${isFullscreen ? 'viewer-fullscreen' : ''}`}
    >
      <div
        ref={stageRef}
        className="viewer-stage"
        onPointerMove={handlePointerMove}
        onPointerUp={() => { dragStateRef.current = null; }}
        onPointerCancel={() => { dragStateRef.current = null; }}
      >
        {isFullscreen && (
          <button
            type="button"
            className="btn btn-icon fs-close-btn"
            onClick={exitFullscreen}
            title={t('exitFullscreenTitle')}
            aria-label={t('exitFullscreenTitle')}
          >
            <X size={18} />
          </button>
        )}
        <div
          ref={frameRef}
          className="viewer-frame"
          style={frameStyle}
          onPointerDown={handleStagePointerDown}
          title={t('dragHint')}
        >
          <canvas ref={glCanvasRef} />
          <canvas ref={titleCanvasRef} className="viewer-overlay-canvas" />

          {compareMode && (
            <>
              <span className="compare-badge" style={{ left: 8 }}>{t('before')}</span>
              <span className="compare-badge" style={{ right: 8 }}>{t('after')}</span>
              <div
                className="compare-wipe"
                style={{ left: `${splitPos * 100}%` }}
                onPointerDown={handleWipePointerDown}
              >
                <div className="compare-handle">↔</div>
              </div>
            </>
          )}
        </div>
      </div>

      {isFullscreen && (
        <div className="fs-scrubber-bar">
          <input
            type="range"
            className="fs-scrubber"
            min={0}
            max={Math.max(0.1, totalDuration)}
            step={0.02}
            value={Math.min(currentTime, Math.max(0.1, totalDuration))}
            onChange={(e) => setCurrentTime(parseFloat(e.target.value))}
            aria-label="Timeline position"
          />
        </div>
      )}

      <div className="transport-bar">
        <div className="top-group">
          {onToggleLeft && (
            <button className="btn btn-ghost btn-icon hide-mobile" onClick={onToggleLeft} title="Скрыть/показать медиа">
              <PanelLeft size={14} />
            </button>
          )}
          <span className="timecode">{formatTimecode(currentTime)}</span>
          <span className="timecode-dim">/ {formatTimecode(totalDuration)}</span>
        </div>

        <div className="top-group">
          <button className="btn btn-ghost btn-icon" onClick={() => setCurrentTime(0)} title={t('startTitle')}>
            <SkipBack size={14} />
          </button>
          <button
            className="btn btn-accent btn-icon"
            style={{ width: 38, height: 30, borderRadius: 99 }}
            onClick={togglePlay}
            title={t('playTitle')}
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="btn btn-ghost btn-icon" onClick={() => setCurrentTime(totalDuration)} title={t('endTitle')}>
            <SkipForward size={14} />
          </button>
          <button
            className={`btn btn-ghost btn-icon ${isLooping ? 'btn-active' : ''}`}
            onClick={() => setIsLooping(!isLooping)}
            title={t('loopTitle')}
          >
            <Repeat size={13} />
          </button>
        </div>

        <div className="top-group">
          <button
            className={`btn btn-sm ${compareMode ? 'btn-active' : ''}`}
            onClick={() => setCompareMode(!compareMode)}
            title={t('compare')}
          >
            <Columns2 size={13} />
            <span className="hide-mobile">{t('compare')}</span>
          </button>
          <button
            className={`btn btn-sm btn-ghost ${globalBypassColor ? 'btn-active' : ''}`}
            onClick={() => setGlobalBypassColor(!globalBypassColor)}
            title={t('bypassTitle')}
          >
            <EyeOff size={13} />
          </button>
          <span className="timecode-dim hide-mobile">{proxyW}×{proxyH}</span>
          <button
            type="button"
            className={`btn btn-sm btn-ghost ${isFullscreen ? 'btn-active' : ''}`}
            onClick={toggleFullscreen}
            title={isFullscreen ? t('exitFullscreenTitle') : t('fullscreenTitle')}
            aria-label={isFullscreen ? t('exitFullscreenTitle') : t('fullscreenTitle')}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          {onToggleRight && (
            <button className="btn btn-ghost btn-icon hide-mobile" onClick={onToggleRight} title="Скрыть/показать настройки">
              <PanelRight size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
