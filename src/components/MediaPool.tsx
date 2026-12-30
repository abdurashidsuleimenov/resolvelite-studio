import { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Plus,
  Film,
  Music,
  Image as ImageIcon,
  Trash2,
  Volume2,
  Play,
  Square,
  ExternalLink,
  Search,
  Check,
  CheckSquare,
  AlertTriangle,
  Link2
} from 'lucide-react';
import { parseCubeLut } from '../engine/cubeLutParser';
import { mediaManager } from '../engine/mediaManager';
import {
  canUseFileSystemPicker,
  openLocalMediaPicker,
  saveMediaBlobToDb,
  saveMediaHandleToDb,
  type FileSystemFileHandleLike
} from '../engine/projectStorage';
import {
  CATEGORY_COLORS,
  FREE_SOUND_SITES,
  playSoundUrl
} from '../engine/sfxGenerator';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';

function formatDur(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function MediaPool() {
  const assets = useEditorStore((s) => s.assets);
  const selectedAssetIds = useEditorStore((s) => s.selectedAssetIds);
  const gostinSfx = useEditorStore((s) => s.gostinSfx);
  const gostinCategories = useEditorStore((s) => s.gostinCategories);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const removeMediaAsset = useEditorStore((s) => s.removeMediaAsset);
  const removeMediaAssets = useEditorStore((s) => s.removeMediaAssets);
  const relinkMediaAsset = useEditorStore((s) => s.relinkMediaAsset);
  const reconnectAllStoredHandles = useEditorStore((s) => s.reconnectAllStoredHandles);
  const selectAsset = useEditorStore((s) => s.selectAsset);
  const selectAssets = useEditorStore((s) => s.selectAssets);
  const toggleAssetSelection = useEditorStore((s) => s.toggleAssetSelection);
  const selectAllAssets = useEditorStore((s) => s.selectAllAssets);
  const addSelectedAssetsToTimeline = useEditorStore((s) => s.addSelectedAssetsToTimeline);
  const setActiveFocus = useEditorStore((s) => s.setActiveFocus);
  const addClipFromAsset = useEditorStore((s) => s.addClipFromAsset);
  const addGostinSfxClip = useEditorStore((s) => s.addGostinSfxClip);
  const registerCustomLut = useEditorStore((s) => s.registerCustomLut);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const showToast = useEditorStore((s) => s.showToast);
  const { t, lang } = useT();

  const [tab, setTab] = useState<'media' | 'sfx'>('media');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const relinkInputRef = useRef<HTMLInputElement>(null);
  const relinkTargetRef = useRef<string | null>(null);
  const lastClickedAssetId = useRef<string | null>(null);
  const mediaGridWrapRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startClientX: number;
    startClientY: number;
    didDrag: boolean;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);

  const [sfxQuery, setSfxQuery] = useState('');
  const [activeCat, setActiveCat] = useState<string>('ALL');
  const [playingId, setPlayingId] = useState<string | null>(null);

  const processPickedEntries = async (entries: Array<{ file: File; handle?: FileSystemFileHandleLike }>) => {
    if (entries.length === 0) return;
    setLoading(true);
    try {
      let mediaCount = 0;
      for (const { file, handle } of entries) {
        if (file.name.toLowerCase().endsWith('.cube')) {
          const lut = parseCubeLut(await file.text(), file.name.replace(/\.cube$/i, ''));
          registerCustomLut(lut);
          if (selectedClipId) {
            updateClipColor(selectedClipId, { lutId: lut.id, lutIntensity: 0.85 }, true);
          }
          showToast(`${t('lutSaved')} ${lut.name}`);
          continue;
        }
        const asset = await mediaManager.probeLocalFile(file);
        const storageMode = handle
          ? await saveMediaHandleToDb(asset.id, file, handle)
          : await saveMediaBlobToDb(asset.id, file);
        addMediaAsset({ ...asset, storageMode, missing: false, needsPermission: false });
        mediaCount++;
      }
      if (mediaCount > 0) showToast(`${t('addedFiles')} ${mediaCount}`);
    } finally {
      setLoading(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await processPickedEntries(Array.from(files).map((file) => ({ file })));
  };

  const handleDropzoneClick = async () => {
    if (!canUseFileSystemPicker()) {
      fileInputRef.current?.click();
      return;
    }
    const picked = await openLocalMediaPicker();
    if (picked === null) {
      fileInputRef.current?.click();
      return;
    }
    if (picked.length > 0) {
      await processPickedEntries(picked);
    }
  };

  const filteredSfx = useMemo(() => {
    const q = sfxQuery.trim().toLowerCase();
    return gostinSfx.filter((item) => {
      if (activeCat !== 'ALL' && item.category !== activeCat) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [gostinSfx, activeCat, sfxQuery]);

  const handleTogglePreview = (id: string, url: string) => {
    if (playingId === id) {
      playSoundUrl(url);
      setPlayingId(null);
      return;
    }
    const started = playSoundUrl(url, () => setPlayingId(null));
    setPlayingId(started ? id : null);
  };

  const visibleAssets = assets.filter((a) => !a.isSfx);
  const offlineAssets = visibleAssets.filter((a) => a.missing || a.needsPermission);
  const hasNeedsPermission = offlineAssets.some((a) => a.needsPermission);
  const allVisibleSelected =
    visibleAssets.length > 0 && visibleAssets.every((a) => selectedAssetIds.includes(a.id));

  const handleMediaGridPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement;
    if (
      e.button !== 0 ||
      (e.target !== e.currentTarget && !targetEl.classList.contains('asset-grid'))
    ) {
      return;
    }
    const wrap = mediaGridWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    setActiveFocus('media');
    e.currentTarget.setPointerCapture?.(e.pointerId);
    marqueeRef.current = {
      active: true,
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      startClientX: e.clientX,
      startClientY: e.clientY,
      didDrag: false
    };
  };

  const handleMediaGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const mq = marqueeRef.current;
    const wrap = mediaGridWrapRef.current;
    if (!mq || !mq.active || !wrap) return;
    const dist = Math.hypot(e.clientX - mq.startClientX, e.clientY - mq.startClientY);
    if (dist < 4 && !mq.didDrag) return;
    mq.didDrag = true;

    const wrapRect = wrap.getBoundingClientRect();
    const curX = e.clientX - wrapRect.left;
    const curY = e.clientY - wrapRect.top;
    const left = Math.min(mq.startX, curX);
    const top = Math.min(mq.startY, curY);
    const width = Math.max(1, Math.abs(curX - mq.startX));
    const height = Math.max(1, Math.abs(curY - mq.startY));
    setMarqueeBox({ left, top, width, height });

    const vLeft = Math.min(mq.startClientX, e.clientX);
    const vTop = Math.min(mq.startClientY, e.clientY);
    const vRight = Math.max(mq.startClientX, e.clientX);
    const vBottom = Math.max(mq.startClientY, e.clientY);

    const matched: string[] = [];
    wrap.querySelectorAll<HTMLElement>('[data-asset-id]').forEach((card) => {
      const r = card.getBoundingClientRect();
      if (r.right >= vLeft && r.left <= vRight && r.bottom >= vTop && r.top <= vBottom) {
        const id = card.dataset.assetId;
        if (id) matched.push(id);
      }
    });
    selectAssets(matched);
  };

  const handleMediaGridPointerUp = () => {
    const mq = marqueeRef.current;
    if (mq?.active && !mq.didDrag) {
      selectAsset(null);
    }
    marqueeRef.current = null;
    setMarqueeBox(null);
  };

  const allLabel = lang === 'kk' ? 'Барлығы' : lang === 'en' ? 'All' : 'Все';
  const searchPh =
    lang === 'kk'
      ? 'Іздеу (whoosh, вспышка, click...)'
      : lang === 'en'
      ? 'Search (whoosh, camera, hit...)'
      : 'Поиск (whoosh, вспышка, click...)';

  return (
    <aside className="panel">
      <div className="panel-header" style={{ padding: '6px 8px' }}>
        <div className="pill-group" style={{ width: '100%' }}>
          <button
            className={`pill-btn ${tab === 'media' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('media')}
          >
            {t('files')} ({visibleAssets.length})
          </button>
          <button
            className={`pill-btn ${tab === 'sfx' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('sfx')}
          >
            {t('soundsSfx')} ({gostinSfx.length})
          </button>
        </div>
      </div>

      {tab === 'media' ? (
        <div
          className="panel-scroll"
          onMouseDown={() => setActiveFocus('media')}
          style={{ display: 'flex', flexDirection: 'column' }}
        >
          <div
            className={`asset-dropzone ${dragging ? 'dragging' : ''}`}
            onClick={handleDropzoneClick}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
          >
            <Upload size={18} style={{ marginBottom: 4, color: 'var(--accent)' }} />
            <div style={{ fontSize: 11.5, fontWeight: 600 }}>
              {loading ? t('loading') : t('addMedia')}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
              {t('mediaHint')} · .cube
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={
              typeof navigator !== 'undefined' &&
              (/Android/i.test(navigator.userAgent) || 'Capacitor' in (window as unknown as Record<string, unknown>))
                ? 'video/*,image/*,audio/*'
                : 'video/*,image/*,audio/*,.cube'
            }
            style={{ display: 'none' }}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <input
            ref={relinkInputRef}
            type="file"
            accept="video/*,image/*,audio/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              const targetId = relinkTargetRef.current;
              relinkTargetRef.current = null;
              if (file && targetId) {
                void relinkMediaAsset(targetId, file);
              }
              e.target.value = '';
            }}
          />

          {offlineAssets.length > 0 && (
            <div className="media-offline-banner">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                <AlertTriangle size={12} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t('offlineFiles')} ({offlineAssets.length})
                </span>
              </span>
              {hasNeedsPermission && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '2px 7px', fontSize: 10.5, borderColor: 'rgba(250,204,21,0.55)', color: '#fef08a' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    void reconnectAllStoredHandles();
                  }}
                >
                  <Link2 size={10} /> {t('reconnect')}
                </button>
              )}
            </div>
          )}

          {visibleAssets.length > 0 && (
            <div className="media-bulk-bar">
              <button
                type="button"
                className={`btn btn-sm ${allVisibleSelected ? 'btn-active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (allVisibleSelected) selectAsset(null);
                  else selectAllAssets();
                }}
                title={allVisibleSelected ? t('deselectFilesTitle') : t('selectAllFilesTitle')}
              >
                <CheckSquare size={11} /> {allVisibleSelected ? t('deselect') : t('selectAll')}
              </button>

              {selectedAssetIds.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    onClick={(e) => {
                      e.stopPropagation();
                      addSelectedAssetsToTimeline();
                    }}
                    title={t('addSelectedToTimelineTitle')}
                  >
                    <Plus size={11} /> {t('toTimeline')} (+{selectedAssetIds.length})
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeMediaAssets(selectedAssetIds);
                    }}
                    title={t('deleteSelectedFilesTitle')}
                  >
                    <Trash2 size={11} /> ({selectedAssetIds.length})
                  </button>
                </>
              )}
            </div>
          )}

          <div
            ref={mediaGridWrapRef}
            className="media-grid-wrap"
            onPointerDown={handleMediaGridPointerDown}
            onPointerMove={handleMediaGridPointerMove}
            onPointerUp={handleMediaGridPointerUp}
            onPointerCancel={handleMediaGridPointerUp}
          >
            <div className="asset-grid">
              {visibleAssets.map((asset) => {
                const thumb = asset.thumbnails?.[0];
                const isSelected = selectedAssetIds.includes(asset.id);
                return (
                  <div
                    key={asset.id}
                    data-asset-id={asset.id}
                    draggable
                    className={`asset-card ${isSelected ? 'selected' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveFocus('media');
                      if (e.shiftKey && lastClickedAssetId.current) {
                        const aIdx = visibleAssets.findIndex((x) => x.id === lastClickedAssetId.current);
                        const bIdx = visibleAssets.findIndex((x) => x.id === asset.id);
                        if (aIdx >= 0 && bIdx >= 0) {
                          const start = Math.min(aIdx, bIdx);
                          const end = Math.max(aIdx, bIdx);
                          selectAssets(visibleAssets.slice(start, end + 1).map((x) => x.id));
                        } else {
                          selectAsset(asset.id);
                        }
                      } else if (e.ctrlKey || e.metaKey) {
                        toggleAssetSelection(asset.id);
                      } else {
                        selectAsset(asset.id);
                      }
                      lastClickedAssetId.current = asset.id;
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      addClipFromAsset(asset.id);
                    }}
                    onDragStart={(e) => {
                      if (isSelected && selectedAssetIds.length > 1) {
                        e.dataTransfer.setData(
                          'application/x-resolvelite-assets',
                          JSON.stringify(selectedAssetIds)
                        );
                      }
                      e.dataTransfer.setData('application/x-resolvelite-asset', asset.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title={t('mediaCardHint')}
                  >
                    <div className="asset-thumb">
                      {isSelected && (
                        <span className="asset-check-badge" aria-label="Выбран">
                          <Check size={10} strokeWidth={3.5} />
                        </span>
                      )}
                      {thumb ? (
                        <img src={thumb} alt={asset.name} draggable={false} />
                      ) : asset.kind === 'audio' ? (
                        <Music size={22} color="#10b981" />
                      ) : asset.kind === 'image' ? (
                        <ImageIcon size={22} color="#38bdf8" />
                      ) : (
                        <Film size={22} color="#94a3b8" />
                      )}
                      {(asset.missing || asset.needsPermission) && (
                        <button
                          type="button"
                          className="asset-offline-overlay"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (asset.needsPermission) {
                              void reconnectAllStoredHandles();
                            } else {
                              relinkTargetRef.current = asset.id;
                              relinkInputRef.current?.click();
                            }
                          }}
                          title={t('relinkTooltip')}
                        >
                          <Link2 size={11} />
                          <span>{asset.needsPermission ? t('accessReconnect') : t('fileMissingFind')}</span>
                        </button>
                      )}
                      <span className="asset-dur">{formatDur(asset.duration)}</span>
                    </div>
                    <div className="asset-meta">
                      <span className="asset-title" title={asset.name}>{asset.name}</span>
                      <div style={{ display: 'flex', gap: 2 }}>
                        {(asset.kind === 'video' || asset.kind === 'image' || asset.kind === 'procedural') && (
                          <button
                            type="button"
                            className="btn btn-icon btn-sm"
                            style={{ padding: '2px 4px', fontSize: 9, fontWeight: 700, color: 'var(--purple)' }}
                            onClick={(e) => { e.stopPropagation(); addClipFromAsset(asset.id, 'overlay'); }}
                            title={`${t('overlayBtn')} (V2/V3)`}
                          >
                            V2
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-icon btn-sm"
                          style={{ padding: 3 }}
                          onClick={(e) => { e.stopPropagation(); addClipFromAsset(asset.id); }}
                          title={t('addToTimeline')}
                        >
                          <Plus size={11} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-icon btn-sm btn-danger"
                          style={{ padding: 3 }}
                          onClick={(e) => { e.stopPropagation(); removeMediaAsset(asset.id); }}
                          title={t('delete')}
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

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
      ) : (
        <div className="panel-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#fff' }}>
              <Volume2 size={13} color="var(--emerald)" /> Gostin Sound Pack
            </span>
            <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              {filteredSfx.length} / {gostinSfx.length}
            </span>
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              color="var(--text-muted)"
              style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            />
            <input
              type="text"
              className="st-input"
              placeholder={searchPh}
              value={sfxQuery}
              onChange={(e) => setSfxQuery(e.target.value)}
              style={{ paddingLeft: 28, fontSize: 11.5 }}
            />
          </div>

          <div className="sfx-cats-bar">
            <button
              className={`sfx-cat-chip ${activeCat === 'ALL' ? 'active' : ''}`}
              onClick={() => setActiveCat('ALL')}
            >
              {allLabel} ({gostinSfx.length})
            </button>
            {gostinCategories.map((c) => (
              <button
                key={c.name}
                className={`sfx-cat-chip ${activeCat === c.name ? 'active' : ''}`}
                onClick={() => setActiveCat(c.name)}
              >
                <span className="sfx-cat-dot" style={{ background: CATEGORY_COLORS[c.name] || '#f97316' }} />
                {c.name} ({c.count})
              </button>
            ))}
          </div>

          <div style={{ flex: 1, minHeight: 160, overflowY: 'auto', paddingRight: 2 }}>
            {gostinSfx.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '12px 4px' }}>
                {t('loading')}
              </div>
            ) : filteredSfx.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '12px 4px' }}>
                {lang === 'kk' ? 'Ештеңе табылмады' : lang === 'en' ? 'No sounds found' : 'Ничего не найдено'}
              </div>
            ) : (
              filteredSfx.slice(0, 140).map((item) => {
                const isPlaying = playingId === item.id;
                const col = CATEGORY_COLORS[item.category] || '#f97316';
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-resolvelite-gostin-sfx', JSON.stringify(item));
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className={`sfx-item ${isPlaying ? 'sfx-playing' : ''}`}
                    style={{ padding: '6px 8px', marginBottom: 5, cursor: 'grab' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                      <div className="sfx-badge" style={{ background: col, height: 24, width: 4 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.name}>
                          {item.name}
                        </div>
                        <div style={{ fontSize: 9.5, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                          {item.category} · {item.duration.toFixed(1)}s
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                      <button
                        className={`btn btn-icon btn-sm ${isPlaying ? 'btn-active' : ''}`}
                        onClick={() => handleTogglePreview(item.id, item.url)}
                        title={t('preview')}
                      >
                        {isPlaying ? <Square size={10} fill="currentColor" /> : <Play size={11} />}
                      </button>
                      <button
                        className="btn btn-accent btn-icon btn-sm"
                        onClick={() => addGostinSfxClip(item)}
                        title={t('addToTimeline')}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {filteredSfx.length > 140 && (
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'center', padding: 6 }}>
                + {filteredSfx.length - 140} ({lang === 'kk' ? 'іздеуді қолданыңыз' : lang === 'en' ? 'use search to filter' : 'уточните поиск'})
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
              {t('freeSites')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {FREE_SOUND_SITES.map((site) => (
                <a
                  key={site.name}
                  href={site.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm"
                  style={{ textDecoration: 'none', justifyContent: 'space-between', fontSize: 10 }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{site.name}</span>
                  <ExternalLink size={10} />
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
