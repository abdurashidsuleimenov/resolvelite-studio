import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Scissors,
  Trash2,
  Copy,
  ClipboardPaste,
  Magnet,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Volume2,
  VolumeX,
  Link2,
  AudioWaveform,
  Plus,
  X,
  Sparkles,
  RotateCcw,
  CheckSquare,
  Upload
} from 'lucide-react';
import { mediaManager } from '../engine/mediaManager';
import { saveMediaBlobToDb } from '../engine/projectStorage';
import type { GostinSfxItem } from '../engine/sfxGenerator';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { TimelineClip, TrackId, TransitionType } from '../types/project';
import { StudioSlider } from './ui/StudioControls';

const CUT_TRANSITIONS: Array<{ v: TransitionType; label: string }> = [
  { v: 'none', label: 'Нет' },
  { v: 'fade', label: 'Fade' },
  { v: 'dissolve', label: 'Dissolve' },
  { v: 'wipeLeft', label: 'Шторка' },
  { v: 'zoomIn', label: 'Zoom In' },
  { v: 'zoomOut', label: 'Zoom Out' },
  { v: 'whipSlide', label: 'Whip Slide' },
  { v: 'glitchFlash', label: 'Glitch Flash' }
];

export function Timeline({ className = '' }: { className?: string }) {
  const tracks = useEditorStore((s) => s.tracks);
  const trackOrder = useEditorStore((s) => s.trackOrder);
  const clips = useEditorStore((s) => s.clips);
  const assets = useEditorStore((s) => s.assets);
  const currentTime = useEditorStore((s) => s.currentTime);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const timelineZoom = useEditorStore((s) => s.timelineZoom);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const activeSnapTime = useEditorStore((s) => s.activeSnapTime);
  const rippleEdit = useEditorStore((s) => s.rippleEdit);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const clipboardClips = useEditorStore((s) => s.clipboardClips);
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setTimelineZoom = useEditorStore((s) => s.setTimelineZoom);
  const setSnapEnabled = useEditorStore((s) => s.setSnapEnabled);
  const setActiveSnapTime = useEditorStore((s) => s.setActiveSnapTime);
  const setRippleEdit = useEditorStore((s) => s.setRippleEdit);
  const selectClip = useEditorStore((s) => s.selectClip);
  const selectClips = useEditorStore((s) => s.selectClips);
  const selectAllClips = useEditorStore((s) => s.selectAllClips);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const selectTrack = useEditorStore((s) => s.selectTrack);
  const addTrack = useEditorStore((s) => s.addTrack);
  const removeTrack = useEditorStore((s) => s.removeTrack);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const addClipFromAsset = useEditorStore((s) => s.addClipFromAsset);
  const addGostinSfxClip = useEditorStore((s) => s.addGostinSfxClip);
  const splitClipAtPlayhead = useEditorStore((s) => s.splitClipAtPlayhead);
  const deleteSelectedClip = useEditorStore((s) => s.deleteSelectedClip);
  const duplicateSelectedClip = useEditorStore((s) => s.duplicateSelectedClip);
  const copySelectedClips = useEditorStore((s) => s.copySelectedClips);
  const pasteClipsAtPlayhead = useEditorStore((s) => s.pasteClipsAtPlayhead);
  const setClipAudio = useEditorStore((s) => s.setClipAudio);
  const resetClipTransform = useEditorStore((s) => s.resetClipTransform);
  const moveSelectedClips = useEditorStore((s) => s.moveSelectedClips);
  const trimClip = useEditorStore((s) => s.trimClip);
  const setClipTransition = useEditorStore((s) => s.setClipTransition);
  const applyTransitionToAllCuts = useEditorStore((s) => s.applyTransitionToAllCuts);
  const toggleTrackHidden = useEditorStore((s) => s.toggleTrackHidden);
  const toggleTrackLocked = useEditorStore((s) => s.toggleTrackLocked);
  const updateTrackAudio = useEditorStore((s) => s.updateTrackAudio);
  const autoCutSilence = useEditorStore((s) => s.autoCutSilence);
  const showToast = useEditorStore((s) => s.showToast);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const { t } = useT();

  const [cutPopoverClipId, setCutPopoverClipId] = useState<string | null>(null);
  const [dropHoverId, setDropHoverId] = useState<string | null>(null);
  const [dropPreview, setDropPreview] = useState<{ trackId: TrackId; time: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clipId: string | null; time: number } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [ctxMenu]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const timelineFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isPlaying) return;
    const el = scrollRef.current;
    if (!el) return;
    const playheadX = currentTime * timelineZoom;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (playheadX > viewRight - 48 || playheadX < viewLeft) {
      el.scrollLeft = Math.max(0, playheadX - el.clientWidth * 0.25);
    }
  }, [currentTime, isPlaying, timelineZoom]);
  const dragRef = useRef<{
    type: 'scrub' | 'move' | 'trimL' | 'trimR' | 'marquee';
    clipId?: string;
    startX: number;
    startY?: number;
    startClientX?: number;
    startClientY?: number;
    origStart: number;
    origPositions?: Record<string, number>;
    lastX: number;
    committed: boolean;
    didDrag?: boolean;
  } | null>(null);

  const totalSec = Math.max(16, getTotalDuration() + 6);
  const timelineWidth = Math.round(totalSec * timelineZoom);
  const assetsMap = new Map(assets.map((a) => [a.id, a]));

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left + el.scrollLeft) / timelineZoom);
  };

  const clientToInnerPos = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = lanesRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const maxY = 24 + trackOrder.length * 38;
    return {
      x: Math.max(0, Math.min(timelineWidth, clientX - rect.left)),
      y: Math.max(0, Math.min(maxY, clientY - rect.top))
    };
  };

  const clientYToTrackId = (clientY: number): TrackId | undefined => {
    const el = lanesRef.current;
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    const y = clientY - rect.top - 24; // minus ruler height
    if (y < 0) return undefined;
    const idx = Math.floor(y / 38);
    return trackOrder[idx];
  };

  const handleRulerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setCurrentTime(clientXToTime(e.clientX));
    dragRef.current = { type: 'scrub', startX: e.clientX, origStart: 0, lastX: e.clientX, committed: false };
  };

  const handleLanePointerDown = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const pt = clientToInnerPos(e.clientX, e.clientY);
    dragRef.current = {
      type: 'marquee',
      startX: pt.x,
      startY: pt.y,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: 0,
      lastX: e.clientX,
      committed: false,
      didDrag: false
    };
  };

  const handleClipDown = (e: React.PointerEvent, clip: TimelineClip, mode: 'move' | 'trimL' | 'trimR') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (tracks[clip.trackId]?.locked) {
      showToast(`${clip.trackId}: ${t('toastTrackLocked')}`);
      return;
    }
    if (mode === 'move' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      toggleClipSelection(clip.id);
      return;
    }

    let origPositions: Record<string, number> = { [clip.id]: clip.startTime };
    if (mode !== 'move') {
      selectClip(clip.id);
    } else if (selectedClipIds.includes(clip.id)) {
      const selSet = new Set(selectedClipIds);
      origPositions = {};
      for (const c of clips) {
        if (selSet.has(c.id)) origPositions[c.id] = c.startTime;
      }
    } else {
      selectClip(clip.id);
    }

    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      type: mode,
      clipId: clip.id,
      startX: e.clientX,
      origStart: clip.startTime,
      origPositions,
      lastX: e.clientX,
      committed: false
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const dr = dragRef.current;
    if (!dr) return;
    if (dr.type === 'scrub') {
      setCurrentTime(clientXToTime(e.clientX));
      return;
    }
    if (dr.type === 'marquee') {
      const dist = Math.hypot(e.clientX - (dr.startClientX ?? e.clientX), e.clientY - (dr.startClientY ?? e.clientY));
      if (dist < 4 && !dr.didDrag) return;
      dr.didDrag = true;
      const pt = clientToInnerPos(e.clientX, e.clientY);
      const sx = dr.startX;
      const sy = dr.startY ?? pt.y;
      const left = Math.min(sx, pt.x);
      const top = Math.min(sy, pt.y);
      const right = Math.max(sx, pt.x);
      const bottom = Math.max(sy, pt.y);
      setMarqueeBox({ left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) });

      const matched: string[] = [];
      for (let rowIdx = 0; rowIdx < trackOrder.length; rowIdx++) {
        const tid = trackOrder[rowIdx];
        if (!tracks[tid] || tracks[tid].locked) continue;
        const cTop = 24 + rowIdx * 38 + 3;
        const cBottom = cTop + 32;
        if (cBottom < top || cTop > bottom) continue;
        for (const c of clips) {
          if (c.trackId !== tid) continue;
          const cLeft = c.startTime * timelineZoom;
          const cRight = cLeft + Math.max(24, c.duration * timelineZoom);
          if (cRight >= left && cLeft <= right) {
            matched.push(c.id);
          }
        }
      }
      selectClips(matched);
      return;
    }
    if (!dr.clipId) return;
    const commit = !dr.committed;
    dr.committed = true;

    if (dr.type === 'move') {
      const hoverTrack = clientYToTrackId(e.clientY);
      moveSelectedClips(
        dr.clipId,
        dr.origStart + (e.clientX - dr.startX) / timelineZoom,
        dr.origPositions || { [dr.clipId]: dr.origStart },
        commit,
        hoverTrack
      );
    } else if (dr.type === 'trimL') {
      const dt = (e.clientX - dr.lastX) / timelineZoom;
      dr.lastX = e.clientX;
      trimClip(dr.clipId, 'left', dt, commit);
    } else if (dr.type === 'trimR') {
      const dt = (e.clientX - dr.lastX) / timelineZoom;
      dr.lastX = e.clientX;
      trimClip(dr.clipId, 'right', dt, commit);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const dr = dragRef.current;
    if (dr?.type === 'marquee') {
      if (!dr.didDrag) {
        setCurrentTime(clientXToTime(e.clientX));
        selectClip(null);
      }
      setCutPopoverClipId(null);
      setMarqueeBox(null);
    }
    setActiveSnapTime(null);
    dragRef.current = null;
  };

  const isMediaDrag = (e: React.DragEvent): boolean => {
    const types = e.dataTransfer.types;
    return (
      types.includes('application/x-resolvelite-asset') ||
      types.includes('application/x-resolvelite-assets') ||
      types.includes('application/x-resolvelite-gostin-sfx') ||
      types.includes('Files')
    );
  };

  const importOsFilesToTimeline = async (
    fileList: FileList | null,
    targetTrack?: TrackId,
    startTime?: number
  ) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => !f.name.toLowerCase().endsWith('.cube'));
    if (files.length === 0) return;

    let cursor = startTime !== undefined ? Math.max(0, startTime) : currentTime;
    let added = 0;
    for (const file of files) {
      const asset = await mediaManager.probeLocalFile(file);
      const storageMode = await saveMediaBlobToDb(asset.id, file);
      const readyAsset = { ...asset, storageMode, missing: false, needsPermission: false };
      addMediaAsset(readyAsset);
      const tr = targetTrack ? tracks[targetTrack] : undefined;
      const compatible =
        tr &&
        !tr.locked &&
        ((readyAsset.kind === 'audio' && tr.kind === 'audio') ||
          (readyAsset.kind !== 'audio' && tr.kind === 'video'));
      addClipFromAsset(readyAsset.id, compatible ? targetTrack : undefined, cursor);
      cursor += Math.max(0.5, readyAsset.duration);
      added++;
    }
    if (added > 0) {
      showToast(`${t('toastAddedToTimeline')} ${added}`);
    }
  };

  const handleLaneDrop = (e: React.DragEvent, tid: TrackId) => {
    setDropPreview(null);
    const tr = tracks[tid];
    if (!tr || tr.locked) return;
    const dropTime = clientXToTime(e.clientX);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      void importOsFilesToTimeline(e.dataTransfer.files, tid, dropTime);
      return;
    }

    const sfxRaw = e.dataTransfer.getData('application/x-resolvelite-gostin-sfx');
    if (sfxRaw) {
      e.preventDefault();
      e.stopPropagation();
      try {
        const item = JSON.parse(sfxRaw) as GostinSfxItem;
        addGostinSfxClip(item, dropTime);
      } catch {
        // ignore invalid payload
      }
      return;
    }

    const multiRaw = e.dataTransfer.getData('application/x-resolvelite-assets');
    if (multiRaw) {
      e.preventDefault();
      e.stopPropagation();
      try {
        const ids = JSON.parse(multiRaw) as string[];
        let cursor = dropTime;
        for (const id of ids) {
          const asset = assetsMap.get(id);
          if (!asset) continue;
          const compatible =
            (asset.kind === 'audio' && tr.kind === 'audio') ||
            (asset.kind !== 'audio' && tr.kind === 'video');
          addClipFromAsset(id, compatible ? tid : undefined, cursor);
          cursor += Math.max(0.5, asset.duration);
        }
      } catch {
        // ignore
      }
      return;
    }

    const singleId = e.dataTransfer.getData('application/x-resolvelite-asset');
    if (singleId) {
      e.preventDefault();
      e.stopPropagation();
      const asset = assetsMap.get(singleId);
      if (!asset) return;
      const compatible =
        (asset.kind === 'audio' && tr.kind === 'audio') ||
        (asset.kind !== 'audio' && tr.kind === 'video');
      addClipFromAsset(singleId, compatible ? tid : undefined, dropTime);
    }
  };

  const handleDropTransition = (e: React.DragEvent, clip: TimelineClip) => {
    const raw = e.dataTransfer.getData('application/x-resolvelite-transition');
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    setDropHoverId(null);
    const transType = raw as TransitionType;
    setClipTransition(clip.id, 'in', { type: transType, duration: clip.transitionIn.duration || 0.45 });
    showToast(`Переход «${transType}» применён → ${clip.name}`);
  };

  const handleOpenCtxMenu = (e: React.MouseEvent, clipId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (clipId && !selectedClipIds.includes(clipId)) {
      selectClip(clipId);
    }
    setCutPopoverClipId(null);
    setCtxMenu({
      x: Math.min(e.clientX, window.innerWidth - 228),
      y: Math.min(e.clientY, window.innerHeight - 300),
      clipId,
      time: clientXToTime(e.clientX)
    });
  };

  const popoverClip = cutPopoverClipId ? clips.find((c) => c.id === cutPopoverClipId) : null;
  const ctxClip = ctxMenu?.clipId ? clips.find((c) => c.id === ctxMenu.clipId) : null;

  const ticks: number[] = [];
  const tickStep = timelineZoom >= 120 ? 1 : timelineZoom >= 55 ? 2 : 5;
  for (let s = 0; s <= totalSec; s += tickStep) ticks.push(s);

  return (
    <section
      className={`edit-timeline-row ${className}`}
      style={{ position: 'relative' }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { dragRef.current = null; setActiveSnapTime(null); setMarqueeBox(null); }}
    >
      <div className="timeline-toolbar">
        <div className="top-group">
          <button
            type="button"
            className="btn btn-sm btn-accent"
            onClick={() => timelineFileInputRef.current?.click()}
            title={t('importToTimelineTitle')}
          >
            <Upload size={13} /> <span>{t('importToTimeline')}</span>
          </button>
          <input
            ref={timelineFileInputRef}
            type="file"
            multiple
            accept="video/*,image/*,audio/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              void importOsFilesToTimeline(e.target.files);
              e.target.value = '';
            }}
          />
          <button className="btn btn-sm" onClick={splitClipAtPlayhead} title={t('split')}>
            <Scissors size={13} /> {t('split')}
          </button>
          <button className="btn btn-sm" onClick={duplicateSelectedClip} disabled={!selectedClipId} title={t('duplicate')}>
            <Copy size={13} />
          </button>
          <button
            className="btn btn-sm btn-danger"
            onClick={() => deleteSelectedClip()}
            disabled={selectedClipIds.length === 0 && !selectedClipId}
            title={t('delete')}
          >
            <Trash2 size={13} />
            {selectedClipIds.length > 1 && <span>({selectedClipIds.length})</span>}
          </button>
          <button
            className={`btn btn-sm ${rippleEdit ? 'btn-active' : ''}`}
            onClick={() => setRippleEdit(!rippleEdit)}
            title={t('ripple')}
          >
            <Link2 size={13} /> <span className="hide-mobile">{t('ripple')}</span>
          </button>
          <button
            className={`btn btn-sm ${snapEnabled ? 'btn-active' : ''}`}
            onClick={() => setSnapEnabled(!snapEnabled)}
            title={t('snapTitle')}
          >
            <Magnet size={13} />
          </button>
          <button
            className="btn btn-sm btn-ai"
            onClick={autoCutSilence}
            title={t('cutSilenceTitle')}
          >
            <AudioWaveform size={13} /> <span className="hide-mobile">{t('cutSilence')}</span>
          </button>

          <button
            className="btn btn-sm"
            onClick={() => addTrack('video')}
            title={t('addVideoTrackTitle')}
          >
            <Plus size={12} /> <span className="hide-mobile">{t('trackVideoWord')}</span><span style={{ display: 'inline' }}> V</span>
          </button>
          <button
            className="btn btn-sm"
            onClick={() => addTrack('audio')}
            title={t('addAudioTrackTitle')}
          >
            <Plus size={12} /> <span>A</span>
          </button>
        </div>

        <div className="top-group">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setTimelineZoom(timelineZoom - 18)} title={t('zoomOut')}>
            <ZoomOut size={13} />
          </button>
          <span className="timecode-dim hide-mobile" style={{ minWidth: 34, textAlign: 'center' }}>{Math.round(timelineZoom)}%</span>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setTimelineZoom(timelineZoom + 18)} title={t('zoomIn')}>
            <ZoomIn size={13} />
          </button>
        </div>
      </div>

      <div className="timeline-main">
        <div className="track-headers">
          <div className="track-header-spacer" />
          {trackOrder.map((tid) => {
            const tr = tracks[tid];
            if (!tr) return null;
            const isRemovable = tid !== 'T1' && tid !== 'V1' && tid !== 'A1';
            return (
              <div
                key={tid}
                className={`track-header-row ${selectedTrackId === tid ? 'active' : ''}`}
                onClick={() => selectTrack(tid)}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4 }}>
                  {tid}
                  {tr.kind === 'video' && tid !== 'V1' && (
                    <span style={{ fontSize: 8.5, color: 'var(--purple)', opacity: 0.9 }}>OVL</span>
                  )}
                </span>
                <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                  {tr.kind !== 'audio' ? (
                    <button
                      className="st-kf-btn"
                      onClick={(e) => { e.stopPropagation(); toggleTrackHidden(tid); }}
                      title={tr.hidden ? t('show') : t('hide')}
                    >
                      {tr.hidden ? <EyeOff size={12} color="var(--red)" /> : <Eye size={12} />}
                    </button>
                  ) : (
                    <button
                      className="st-kf-btn"
                      onClick={(e) => { e.stopPropagation(); updateTrackAudio(tid, { muted: !tr.audio.muted }, true); }}
                      title={tr.audio.muted ? t('unmute') : t('mute')}
                    >
                      {tr.audio.muted ? <VolumeX size={12} color="var(--red)" /> : <Volume2 size={12} />}
                    </button>
                  )}
                  <button
                    className="st-kf-btn"
                    onClick={(e) => { e.stopPropagation(); toggleTrackLocked(tid); }}
                    title={tr.locked ? t('unlockTrack') : t('lockTrack')}
                  >
                    {tr.locked ? <Lock size={11} color="var(--yellow)" /> : <Unlock size={11} color="var(--text-muted)" />}
                  </button>
                  {isRemovable && (
                    <button
                      className="st-kf-btn"
                      onClick={(e) => { e.stopPropagation(); removeTrack(tid); }}
                      title={t('removeTrack')}
                    >
                      <X size={11} color="var(--text-muted)" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="timeline-scroll"
          ref={scrollRef}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              setTimelineZoom(timelineZoom + (e.deltaY < 0 ? 14 : -14));
            }
          }}
        >
          <div
            className="timeline-inner"
            ref={lanesRef}
            style={{ width: timelineWidth, minHeight: '100%' }}
            onPointerDown={handleLanePointerDown}
            onContextMenu={(e) => handleOpenCtxMenu(e, null)}
          >
            <div className="timeline-ruler" onPointerDown={handleRulerDown}>
              {ticks.map((sec) => (
                <div key={sec} className="ruler-tick" style={{ left: sec * timelineZoom }}>
                  {sec}s
                </div>
              ))}
            </div>

            {trackOrder.map((tid) => {
              const tr = tracks[tid];
              if (!tr) return null;
              const trackClips = clips
                .filter((c) => c.trackId === tid)
                .sort((a, b) => a.startTime - b.startTime);

              // Find CapCut-style cut junctions between adjacent video clips
              const cutJunctions: Array<{ nextClip: TimelineClip; x: number }> = [];
              if (tr.kind === 'video') {
                for (let i = 1; i < trackClips.length; i++) {
                  const prev = trackClips[i - 1];
                  const next = trackClips[i];
                  if (Math.abs(next.startTime - (prev.startTime + prev.duration)) < 0.45) {
                    cutJunctions.push({ nextClip: next, x: next.startTime * timelineZoom });
                  }
                }
              }

              return (
                <div
                  key={tid}
                  className={`track-lane ${tr.locked ? 'locked' : ''}`}
                  onPointerDown={handleLanePointerDown}
                  onContextMenu={(e) => handleOpenCtxMenu(e, null)}
                  onDragOver={(e) => {
                    if (!tr.locked && isMediaDrag(e)) {
                      e.preventDefault();
                      setDropPreview({ trackId: tid, time: clientXToTime(e.clientX) });
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropPreview((cur) => (cur?.trackId === tid ? null : cur));
                    }
                  }}
                  onDrop={(e) => handleLaneDrop(e, tid)}
                >
                  {trackClips.map((clip) => {
                    const asset = clip.assetId ? assetsMap.get(clip.assetId) : undefined;
                    const cls =
                      tr.kind === 'title'
                        ? 'title'
                        : tr.kind === 'audio'
                        ? 'audio'
                        : tid === 'V1'
                        ? 'video'
                        : 'v2';
                    const bgThumb = tr.kind === 'video' ? asset?.thumbnails?.[0] : undefined;
                    const isSelected = selectedClipIds.includes(clip.id) || selectedClipId === clip.id;
                    return (
                      <div
                        key={clip.id}
                        className={`clip-block ${cls} ${isSelected ? 'selected' : ''} ${dropHoverId === clip.id ? 'drop-hover' : ''}`}
                        style={{
                          left: clip.startTime * timelineZoom,
                          width: Math.max(24, clip.duration * timelineZoom),
                          opacity: clip.audio.muted && tr.kind === 'audio' ? 0.52 : undefined
                        }}
                        onPointerDown={(e) => handleClipDown(e, clip, 'move')}
                        onContextMenu={(e) => handleOpenCtxMenu(e, clip.id)}
                        onDragOver={(e) => {
                          if (tr.kind === 'video' && e.dataTransfer.types.includes('application/x-resolvelite-transition')) {
                            e.preventDefault();
                            setDropHoverId(clip.id);
                          }
                        }}
                        onDragLeave={() => setDropHoverId(null)}
                        onDrop={(e) => handleDropTransition(e, clip)}
                      >
                        {bgThumb && (
                          <div className="clip-bg-thumb" style={{ backgroundImage: `url(${bgThumb})` }} />
                        )}
                        {asset?.waveform && asset.waveform.length > 0 && (
                          <div className="clip-waveform">
                            {asset.waveform.slice(0, 64).map((pk, i) => (
                              <span key={i} className="clip-wave-bar" style={{ height: `${Math.max(12, pk * 100)}%` }} />
                            ))}
                          </div>
                        )}
                        <span className="clip-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {clip.audio.muted && !clip.trackId.startsWith('T') && (
                            <VolumeX size={11} color="#fca5a5" style={{ flexShrink: 0 }} />
                          )}
                          {clip.name}
                          {clip.speed !== 1 ? ` · ${clip.speed}x` : ''}
                          {clip.chromaKey?.enabled ? ' · Key' : ''}
                          {clip.transitionIn.type !== 'none' ? ` · ⧉ ${clip.transitionIn.type}` : ''}
                        </span>
                        {clip.keyframes.map((kf) => (
                          <span
                            key={kf.id}
                            className="clip-kf-dot"
                            style={{ left: `${Math.min(98, Math.max(2, (kf.time / Math.max(0.1, clip.duration)) * 100))}%` }}
                          />
                        ))}
                        <div className="clip-trim-handle left" onPointerDown={(e) => handleClipDown(e, clip, 'trimL')} />
                        <div className="clip-trim-handle right" onPointerDown={(e) => handleClipDown(e, clip, 'trimR')} />
                      </div>
                    );
                  })}

                  {/* CapCut-style Cut-Junction Transition Buttons */}
                  {cutJunctions.map(({ nextClip, x }) => {
                    const hasTrans = nextClip.transitionIn.type !== 'none';
                    return (
                      <button
                        key={`cut_${nextClip.id}`}
                        type="button"
                        className={`cut-trans-btn ${hasTrans ? 'has-trans' : ''} ${dropHoverId === `cut_${nextClip.id}` ? 'drop-hover' : ''}`}
                        style={{ left: x }}
                        title={hasTrans ? `Переход: ${nextClip.transitionIn.type} (нажмите чтобы изменить)` : t('cutTransTitle')}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectClip(nextClip.id);
                          setCutPopoverClipId((cur) => (cur === nextClip.id ? null : nextClip.id));
                        }}
                        onDragOver={(e) => {
                          if (e.dataTransfer.types.includes('application/x-resolvelite-transition')) {
                            e.preventDefault();
                            setDropHoverId(`cut_${nextClip.id}`);
                          }
                        }}
                        onDragLeave={() => setDropHoverId(null)}
                        onDrop={(e) => handleDropTransition(e, nextClip)}
                      >
                        <Sparkles size={11} />
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {activeSnapTime !== null && (
              <div
                className="snap-guide-line"
                style={{ left: activeSnapTime * timelineZoom }}
              />
            )}

            <div className="playhead-line" style={{ left: currentTime * timelineZoom }}>
              <div className="playhead-head" />
              <div className="playhead-time-pill">{currentTime.toFixed(1)}s</div>
            </div>

            {dropPreview && (
              <div
                className="timeline-drop-line"
                style={{ left: dropPreview.time * timelineZoom }}
              />
            )}

            {marqueeBox && (
              <div
                className="marquee-box"
                style={{
                  left: marqueeBox.left,
                  top: marqueeBox.top,
                  width: marqueeBox.width,
                  height: marqueeBox.height
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Inline CapCut-style Cut Transition Popover */}
      {popoverClip && (
        <div className="cut-trans-popover">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={13} color="var(--accent)" /> {t('cutTransTitle')} → {popoverClip.name}
            </span>
            <button className="st-kf-btn" onClick={() => setCutPopoverClipId(null)}>
              <X size={14} color="#fff" />
            </button>
          </div>
          <div className="trans-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 8 }}>
            {CUT_TRANSITIONS.map((trItem) => {
              const label =
                trItem.v === 'none'
                  ? t('transNone')
                  : trItem.v === 'wipeLeft'
                  ? t('transWipe')
                  : trItem.label;
              return (
              <button
                key={trItem.v}
                className={`trans-card ${popoverClip.transitionIn.type === trItem.v ? 'active' : ''}`}
                style={{ padding: '6px 4px', fontSize: 10.5 }}
                onClick={() => {
                  setClipTransition(popoverClip.id, 'in', {
                    type: trItem.v,
                    duration: popoverClip.transitionIn.duration || 0.45
                  });
                  showToast(trItem.v === 'none' ? t('transNone') : `${t('cutTransTitle')}: ${label}`);
                  if (trItem.v === 'none') setCutPopoverClipId(null);
                }}
              >
                {label}
              </button>
              );
            })}
          </div>
          <StudioSlider
            label={t('transDurIn')}
            value={popoverClip.transitionIn.duration || 0.45}
            min={0.15}
            max={1.5}
            step={0.05}
            defaultValue={0.45}
            format={(v) => `${v.toFixed(2)}s`}
            onChange={(v) => setClipTransition(popoverClip.id, 'in', { duration: v })}
            recordHistory={false}
          />
          <button
            className="btn btn-sm btn-ai"
            style={{ width: '100%', marginTop: 4 }}
            onClick={() => {
              applyTransitionToAllCuts(
                popoverClip.trackId,
                popoverClip.transitionIn.type === 'none' ? 'dissolve' : popoverClip.transitionIn.type,
                popoverClip.transitionIn.duration || 0.45
              );
              setCutPopoverClipId(null);
            }}
          >
            {t('applyAllCuts')}
          </button>
        </div>
      )}

      {ctxMenu &&
        createPortal(
          <div
            className="ctx-menu"
            style={{ left: Math.max(8, ctxMenu.x), top: Math.max(8, ctxMenu.y) }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            {ctxClip ? (
              <>
                <button
                  className="ctx-menu-item"
                  onClick={() => {
                    setCurrentTime(ctxMenu.time);
                    splitClipAtPlayhead();
                    setCtxMenu(null);
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Scissors size={13} /> {t('ctxSplitHere')}</span>
                  <kbd className="ctx-kbd">B</kbd>
                </button>
                <button
                  className="ctx-menu-item"
                  onClick={() => { copySelectedClips(); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Copy size={13} /> {t('ctxCopy')}</span>
                  <kbd className="ctx-kbd">Ctrl+C</kbd>
                </button>
                <button
                  className="ctx-menu-item"
                  disabled={clipboardClips.length === 0}
                  onClick={() => { pasteClipsAtPlayhead(ctxMenu.time); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><ClipboardPaste size={13} /> {t('ctxPasteHere')}</span>
                  <kbd className="ctx-kbd">Ctrl+V</kbd>
                </button>
                <button
                  className="ctx-menu-item"
                  onClick={() => { duplicateSelectedClip(); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Plus size={13} /> {t('ctxDuplicate')}</span>
                  <kbd className="ctx-kbd">Ctrl+D</kbd>
                </button>
                {!ctxClip.trackId.startsWith('T') && (
                  <button
                    className="ctx-menu-item"
                    onClick={() => {
                      setClipAudio(ctxClip.id, { muted: !ctxClip.audio.muted }, true);
                      setCtxMenu(null);
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      {ctxClip.audio.muted ? <Volume2 size={13} /> : <VolumeX size={13} />}
                      {ctxClip.audio.muted ? t('ctxUnmuteClip') : t('ctxMuteClip')}
                    </span>
                  </button>
                )}
                {!ctxClip.trackId.startsWith('A') && (
                  <button
                    className="ctx-menu-item"
                    onClick={() => { resetClipTransform(ctxClip.id); setCtxMenu(null); }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><RotateCcw size={13} /> {t('ctxResetTransform')}</span>
                  </button>
                )}
                <div className="ctx-menu-sep" />
                <button
                  className="ctx-menu-item danger"
                  onClick={() => { deleteSelectedClip(true); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Trash2 size={13} /> {t('ctxDeleteRipple')}</span>
                  <kbd className="ctx-kbd">Ripple</kbd>
                </button>
                <button
                  className="ctx-menu-item danger"
                  onClick={() => { deleteSelectedClip(false); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Trash2 size={13} /> {t('ctxDeleteInPlace')}</span>
                  <kbd className="ctx-kbd">Del</kbd>
                </button>
              </>
            ) : (
              <>
                <button
                  className="ctx-menu-item"
                  disabled={clipboardClips.length === 0}
                  onClick={() => { pasteClipsAtPlayhead(ctxMenu.time); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><ClipboardPaste size={13} /> {t('ctxPasteHere')}</span>
                  <kbd className="ctx-kbd">Ctrl+V</kbd>
                </button>
                <button
                  className="ctx-menu-item"
                  onClick={() => { selectAllClips(); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><CheckSquare size={13} /> {t('ctxSelectAllClips')}</span>
                  <kbd className="ctx-kbd">Ctrl+A</kbd>
                </button>
                <div className="ctx-menu-sep" />
                <button
                  className="ctx-menu-item"
                  onClick={() => { addTrack('video'); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Plus size={13} /> {t('ctxAddVideoTrack')}</span>
                </button>
                <button
                  className="ctx-menu-item"
                  onClick={() => { addTrack('audio'); setCtxMenu(null); }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Plus size={13} /> {t('ctxAddAudioTrack')}</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </section>
  );
}
