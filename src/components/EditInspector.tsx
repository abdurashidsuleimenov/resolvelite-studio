import { useState } from 'react';
import { RotateCcw, Sparkles, Volume2, VolumeX, Copy, Trash2, ArrowRight } from 'lucide-react';
import { hasKeyframeNear } from '../engine/keyframes';
import { useT } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import {
  createDefaultClipAnimation,
  type EntranceAnimType,
  type ExitAnimType,
  type LoopAnimType,
  type TransitionType
} from '../types/project';
import { StudioSlider } from './ui/StudioControls';

const LOOP_ANIMS: Array<{ v: LoopAnimType; label: string }> = [
  { v: 'none', label: 'Нет' },
  { v: 'floatAir', label: 'Парение' },
  { v: 'wiggle', label: 'Wiggle' },
  { v: 'pendulum', label: 'Маятник' },
  { v: 'pulse', label: 'Пульс' },
  { v: 'shake', label: 'Тряска' }
];

const ENTRANCE_ANIMS: Array<{ v: EntranceAnimType; label: string }> = [
  { v: 'none', label: 'Нет' },
  { v: 'fadeEase', label: 'Плавное' },
  { v: 'popBounce', label: 'Pop Bounce' },
  { v: 'slideUpEase', label: 'Снизу' },
  { v: 'slideDownEase', label: 'Сверху' },
  { v: 'slideLeftEase', label: 'Сбоку' },
  { v: 'zoomEase', label: 'Zoom' }
];

const EXIT_ANIMS: Array<{ v: ExitAnimType; label: string }> = [
  { v: 'none', label: 'Нет' },
  { v: 'fadeEase', label: 'Плавное' },
  { v: 'slideDownEase', label: 'Вниз' },
  { v: 'zoomOutEase', label: 'Zoom Out' },
  { v: 'popOut', label: 'Pop Out' }
];

const TRANSITIONS: Array<{ v: TransitionType; label: string }> = [
  { v: 'none', label: 'Нет' },
  { v: 'fade', label: 'Fade' },
  { v: 'dissolve', label: 'Dissolve' },
  { v: 'wipeLeft', label: 'Шторка' },
  { v: 'zoomIn', label: 'Zoom In' },
  { v: 'zoomOut', label: 'Zoom Out' },
  { v: 'whipSlide', label: 'Whip Slide' },
  { v: 'glitchFlash', label: 'Glitch Flash' }
];

const CHROMA_SWATCHES = ['#00d15b', '#00ff00', '#0066ff', '#0ea5e9', '#111111'];

export function EditInspector() {
  const [tab, setTab] = useState<'frame' | 'audio' | 'anim' | 'chroma' | 'trans' | 'speed'>('frame');

  const uiMode = useEditorStore((s) => s.uiMode);
  const clips = useEditorStore((s) => s.clips);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const currentTime = useEditorStore((s) => s.currentTime);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const updateClipAnimation = useEditorStore((s) => s.updateClipAnimation);
  const resetClipTransform = useEditorStore((s) => s.resetClipTransform);
  const updateClipChromaKey = useEditorStore((s) => s.updateClipChromaKey);
  const toggleKeyframeAtPlayhead = useEditorStore((s) => s.toggleKeyframeAtPlayhead);
  const setClipSpeed = useEditorStore((s) => s.setClipSpeed);
  const setClipTransition = useEditorStore((s) => s.setClipTransition);
  const setClipAudio = useEditorStore((s) => s.setClipAudio);
  const updateClipTitle = useEditorStore((s) => s.updateClipTitle);
  const setActivePage = useEditorStore((s) => s.setActivePage);
  const duplicateSelectedClip = useEditorStore((s) => s.duplicateSelectedClip);
  const deleteSelectedClip = useEditorStore((s) => s.deleteSelectedClip);
  const { t } = useT();

  const clip = clips.find((c) => c.id === selectedClipId) || null;

  if (!clip) {
    return (
      <aside className="panel">
        <div className="panel-header"><span>{t('clipSettings')}</span></div>
        <div className="panel-scroll" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
          {t('selectClipHint')}
        </div>
      </aside>
    );
  }

  const localTime = Math.max(0, currentTime - clip.startTime);
  const tf = clip.transform;
  const ck = clip.chromaKey;
  const anim = { ...createDefaultClipAnimation(), ...(clip.animation || {}) };
  const isVideo = clip.trackId.startsWith('V');
  const isAudio = clip.trackId.startsWith('A');
  const isTitle = clip.trackId.startsWith('T');

  const effectiveTab = isAudio
    ? tab === 'speed'
      ? 'speed'
      : 'audio'
    : isTitle && (tab === 'audio' || tab === 'chroma' || tab === 'trans')
    ? 'frame'
    : tab;

  return (
    <aside className="panel">
      <div className="panel-header">
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {clip.name}
        </span>
        {!isAudio && (
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => resetClipTransform(clip.id)} title={t('reset')}>
            <RotateCcw size={12} />
          </button>
        )}
      </div>

      {selectedClipIds.length > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '6px 10px',
            background: 'rgba(249, 115, 22, 0.1)',
            borderBottom: '1px solid rgba(249, 115, 22, 0.28)',
            fontSize: 11,
            fontWeight: 700,
            color: '#fdba74'
          }}
        >
          <span>{t('selectedClipsCount')} {selectedClipIds.length}</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button className="btn btn-sm" onClick={duplicateSelectedClip} title={`${t('duplicate')} (Ctrl+D)`}>
              <Copy size={11} />
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => deleteSelectedClip()} title={`${t('delete')} (Delete)`}>
              <Trash2 size={11} /> ({selectedClipIds.length})
            </button>
          </div>
        </div>
      )}

      <div style={{ padding: '7px 10px 0', borderBottom: '1px solid var(--border)' }}>
        <div className="pill-group" style={{ width: '100%', marginBottom: 7 }}>
          {!isAudio && (
            <button className={`pill-btn ${effectiveTab === 'frame' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('frame')}>
              {t('inspFrame')}
            </button>
          )}
          {(isAudio || isVideo) && (
            <button className={`pill-btn ${effectiveTab === 'audio' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('audio')}>
              {t('inspAudio')}
            </button>
          )}
          {!isAudio && (
            <button className={`pill-btn ${effectiveTab === 'anim' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('anim')}>
              {t('inspAnim')}
            </button>
          )}
          {isVideo && (
            <button className={`pill-btn ${effectiveTab === 'chroma' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('chroma')}>
              {t('inspChroma')}
            </button>
          )}
          {isVideo && (
            <button className={`pill-btn ${effectiveTab === 'trans' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('trans')}>
              {t('inspTrans')}
            </button>
          )}
          <button className={`pill-btn ${effectiveTab === 'speed' ? 'active' : ''}`} style={{ flex: 1, padding: '4px 5px' }} onClick={() => setTab('speed')}>
            {t('inspSpeed')}
          </button>
        </div>
      </div>

      <div className="panel-scroll">
        {effectiveTab === 'audio' && (isAudio || isVideo) && (
          <div className="ctrl-section" style={{ borderBottom: 'none' }}>
            <div className="card" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12 }}>
                {clip.audio.muted ? <VolumeX size={14} color="var(--red)" /> : <Volume2 size={14} color="var(--emerald)" />}
                <span>{t('clipAudio')}</span>
              </div>
              <button
                className={`btn btn-sm ${clip.audio.muted ? 'btn-danger' : 'btn-active'}`}
                onClick={() => setClipAudio(clip.id, { muted: !clip.audio.muted }, true)}
              >
                {clip.audio.muted ? t('audioMuted') : t('audioEnabled')}
              </button>
            </div>
            <StudioSlider
              label={t('volume')}
              value={clip.audio.volumeDb}
              min={-36}
              max={12}
              step={0.5}
              defaultValue={0}
              bipolar
              format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => setClipAudio(clip.id, { volumeDb: v })}
            />
            <StudioSlider
              label={t('panLR')}
              value={clip.audio.pan}
              min={-1}
              max={1}
              step={0.05}
              defaultValue={0}
              bipolar
              format={(v) => (Math.abs(v) < 0.03 ? t('center') : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`)}
              onChange={(v) => setClipAudio(clip.id, { pan: v })}
            />
            <StudioSlider
              label="Fade In"
              value={clip.audio.fadeIn}
              min={0}
              max={3}
              step={0.05}
              defaultValue={0}
              format={(v) => `${v.toFixed(2)}s`}
              onChange={(v) => setClipAudio(clip.id, { fadeIn: v })}
            />
            <StudioSlider
              label="Fade Out"
              value={clip.audio.fadeOut}
              min={0}
              max={3}
              step={0.05}
              defaultValue={0}
              format={(v) => `${v.toFixed(2)}s`}
              onChange={(v) => setClipAudio(clip.id, { fadeOut: v })}
            />
          </div>
        )}

        {effectiveTab === 'frame' && !isAudio && (
          <>
            {isTitle && clip.titleStyle && (
              <div className="ctrl-section">
                <div className="ctrl-section-title"><span>{t('titleText')}</span></div>
                <input
                  type="text"
                  className="st-input"
                  value={clip.titleStyle.text}
                  onChange={(e) => updateClipTitle(clip.id, { text: e.target.value })}
                  style={{ marginBottom: 7 }}
                />
                <button
                  className="btn btn-sm btn-ai"
                  style={{ width: '100%' }}
                  onClick={() => setActivePage('titles')}
                >
                  {t('stylesAndFonts')} <ArrowRight size={12} />
                </button>
              </div>
            )}
            <div className="ctrl-section">
              <div className="ctrl-section-title">
                <span>{t('posAndSize')}</span>
                {uiMode === 'pro' && (
                  <span style={{ color: 'var(--yellow)', fontSize: 10 }}>◆ {clip.keyframes.length}</span>
                )}
              </div>
              {!isTitle && !isAudio && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                  <span className="st-slider-label">{t('fitModeLabel')}</span>
                  <div className="pill-group">
                    <button
                      type="button"
                      className={`pill-btn ${(!tf.fitMode || tf.fitMode === 'contain') ? 'active' : ''}`}
                      style={{ padding: '3px 8px', fontSize: 10.5 }}
                      onClick={() => updateClipTransform(clip.id, { fitMode: 'contain' }, true)}
                    >
                      {t('fitContain')}
                    </button>
                    <button
                      type="button"
                      className={`pill-btn ${tf.fitMode === 'cover' ? 'active' : ''}`}
                      style={{ padding: '3px 8px', fontSize: 10.5 }}
                      onClick={() => updateClipTransform(clip.id, { fitMode: 'cover' }, true)}
                    >
                      {t('fitCover')}
                    </button>
                  </div>
                </div>
              )}
              <StudioSlider
                label={t('scale')}
                value={tf.scale}
                min={0.2}
                max={3}
                step={0.01}
                defaultValue={1}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateClipTransform(clip.id, { scale: v })}
                keyframeActive={hasKeyframeNear(clip, localTime, 'scale')}
                onToggleKeyframe={uiMode === 'pro' ? () => toggleKeyframeAtPlayhead(clip.id, 'scale') : undefined}
              />
              <StudioSlider
                label={t('posX')}
                value={tf.x}
                min={-1}
                max={1}
                step={0.01}
                defaultValue={0}
                bipolar
                format={(v) => v.toFixed(2)}
                onChange={(v) => updateClipTransform(clip.id, { x: v })}
                keyframeActive={hasKeyframeNear(clip, localTime, 'x')}
                onToggleKeyframe={uiMode === 'pro' ? () => toggleKeyframeAtPlayhead(clip.id, 'x') : undefined}
              />
              <StudioSlider
                label={t('posY')}
                value={tf.y}
                min={-1}
                max={1}
                step={0.01}
                defaultValue={0}
                bipolar
                format={(v) => v.toFixed(2)}
                onChange={(v) => updateClipTransform(clip.id, { y: v })}
                keyframeActive={hasKeyframeNear(clip, localTime, 'y')}
                onToggleKeyframe={uiMode === 'pro' ? () => toggleKeyframeAtPlayhead(clip.id, 'y') : undefined}
              />
              <StudioSlider
                label={t('rotation')}
                value={tf.rotation}
                min={-180}
                max={180}
                step={1}
                defaultValue={0}
                bipolar
                format={(v) => `${Math.round(v)}°`}
                onChange={(v) => updateClipTransform(clip.id, { rotation: v })}
                keyframeActive={hasKeyframeNear(clip, localTime, 'rotation')}
                onToggleKeyframe={uiMode === 'pro' ? () => toggleKeyframeAtPlayhead(clip.id, 'rotation') : undefined}
              />
              {!isTitle && (
                <div style={{ display: 'flex', gap: 5, marginTop: -2, marginBottom: 10 }}>
                  {([-90, 0, 90] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      className={`btn btn-sm ${Math.round(tf.rotation) === deg ? 'btn-active' : ''}`}
                      style={{ flex: 1, padding: '3px 4px', fontSize: 10.5 }}
                      onClick={() => updateClipTransform(clip.id, { rotation: deg }, true)}
                    >
                      {deg > 0 ? `+${deg}°` : `${deg}°`}
                    </button>
                  ))}
                </div>
              )}
              <StudioSlider
                label={t('opacity')}
                value={tf.opacity}
                min={0}
                max={1}
                step={0.01}
                defaultValue={1}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateClipTransform(clip.id, { opacity: v })}
                keyframeActive={hasKeyframeNear(clip, localTime, 'opacity')}
                onToggleKeyframe={uiMode === 'pro' ? () => toggleKeyframeAtPlayhead(clip.id, 'opacity') : undefined}
              />
            </div>

            {isVideo && uiMode === 'pro' && (
              <div className="ctrl-section" style={{ borderBottom: 'none' }}>
                <div className="ctrl-section-title"><span>{t('crop')}</span></div>
                <StudioSlider label={t('top')} value={tf.cropTop} min={0} max={0.45} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipTransform(clip.id, { cropTop: v })} />
                <StudioSlider label={t('bottom')} value={tf.cropBottom} min={0} max={0.45} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipTransform(clip.id, { cropBottom: v })} />
                <StudioSlider label={t('left')} value={tf.cropLeft} min={0} max={0.45} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipTransform(clip.id, { cropLeft: v })} />
                <StudioSlider label={t('right')} value={tf.cropRight} min={0} max={0.45} step={0.01} defaultValue={0} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateClipTransform(clip.id, { cropRight: v })} />
              </div>
            )}
          </>
        )}

        {effectiveTab === 'anim' && !isAudio && (
          <>
            <div className="ctrl-section">
              <div className="ctrl-section-title"><span>{t('animLoopTitle')}</span></div>
              <div className="trans-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 10 }}>
                {LOOP_ANIMS.map((item) => (
                  <button
                    key={item.v}
                    className={`trans-card ${anim.loop === item.v ? 'active' : ''}`}
                    style={{ padding: '6px 4px', fontSize: 10.5 }}
                    onClick={() => updateClipAnimation(clip.id, { loop: item.v }, true)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <StudioSlider
                label={t('animIntensity')}
                value={anim.loopIntensity}
                min={0.1}
                max={2.0}
                step={0.05}
                defaultValue={0.4}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateClipAnimation(clip.id, { loopIntensity: v })}
              />
              <StudioSlider
                label={t('animSpeed')}
                value={anim.loopSpeed}
                min={0.3}
                max={3.0}
                step={0.05}
                defaultValue={1.0}
                format={(v) => `${v.toFixed(1)}x`}
                onChange={(v) => updateClipAnimation(clip.id, { loopSpeed: v })}
              />
            </div>

            <div className="ctrl-section">
              <div className="ctrl-section-title"><span>{t('animInTitle')}</span></div>
              <div className="trans-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 10 }}>
                {ENTRANCE_ANIMS.map((item) => (
                  <button
                    key={item.v}
                    className={`trans-card ${anim.entrance === item.v ? 'active' : ''}`}
                    style={{ padding: '6px 4px', fontSize: 10.5 }}
                    onClick={() => updateClipAnimation(clip.id, { entrance: item.v }, true)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <StudioSlider
                label={t('animInDur')}
                value={anim.entranceDuration}
                min={0.15}
                max={1.5}
                step={0.05}
                defaultValue={0.45}
                format={(v) => `${v.toFixed(2)}s`}
                onChange={(v) => updateClipAnimation(clip.id, { entranceDuration: v })}
              />
            </div>

            <div className="ctrl-section" style={{ borderBottom: 'none' }}>
              <div className="ctrl-section-title"><span>{t('animOutTitle')}</span></div>
              <div className="trans-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 10 }}>
                {EXIT_ANIMS.map((item) => (
                  <button
                    key={item.v}
                    className={`trans-card ${anim.exit === item.v ? 'active' : ''}`}
                    style={{ padding: '6px 4px', fontSize: 10.5 }}
                    onClick={() => updateClipAnimation(clip.id, { exit: item.v }, true)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <StudioSlider
                label={t('animOutDur')}
                value={anim.exitDuration}
                min={0.15}
                max={1.5}
                step={0.05}
                defaultValue={0.4}
                format={(v) => `${v.toFixed(2)}s`}
                onChange={(v) => updateClipAnimation(clip.id, { exitDuration: v })}
              />
            </div>
          </>
        )}

        {effectiveTab === 'chroma' && isVideo && (
          <div className="ctrl-section" style={{ borderBottom: 'none' }}>
            <div className="card" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={13} color="var(--emerald)" /> {t('bgRemovalGpu')}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {t('bgRemovalDesc')}
                </div>
              </div>
              <button
                className={`btn btn-sm ${ck.enabled ? 'btn-accent' : ''}`}
                onClick={() => updateClipChromaKey(clip.id, { enabled: !ck.enabled }, true)}
              >
                {ck.enabled ? t('on') : t('off')}
              </button>
            </div>

            <div style={{ marginBottom: 12 }}>
              <div className="st-slider-label" style={{ marginBottom: 6 }}>{t('keyColor')}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {CHROMA_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    onClick={() => updateClipChromaKey(clip.id, { keyColor: hex, enabled: true }, true)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      background: hex,
                      border: ck.keyColor.toLowerCase() === hex ? '2px solid #fff' : '1px solid rgba(255,255,255,0.2)',
                      cursor: 'pointer'
                    }}
                    title={hex}
                  />
                ))}
                <input
                  type="color"
                  value={ck.keyColor}
                  onChange={(e) => updateClipChromaKey(clip.id, { keyColor: e.target.value, enabled: true })}
                  style={{ width: 28, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
            </div>

            <StudioSlider
              label={t('chromaSim')}
              value={ck.similarity}
              min={0.05}
              max={0.85}
              step={0.01}
              defaultValue={0.34}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateClipChromaKey(clip.id, { similarity: v, enabled: true })}
            />
            <StudioSlider
              label={t('chromaSmooth')}
              value={ck.smoothness}
              min={0.01}
              max={0.6}
              step={0.01}
              defaultValue={0.12}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateClipChromaKey(clip.id, { smoothness: v, enabled: true })}
            />
            <StudioSlider
              label={t('chromaSpill')}
              value={ck.spillSuppression}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.58}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateClipChromaKey(clip.id, { spillSuppression: v, enabled: true })}
            />

            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.4 }}>
              {t('chromaTip')}
            </div>
          </div>
        )}

        {effectiveTab === 'trans' && isVideo && (
          <>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.4, background: 'rgba(249,115,22,0.08)', border: '1px solid rgba(249,115,22,0.22)', borderRadius: 7, padding: '6px 8px' }}>
              {t('dragTransHint')}
            </div>
            <div className="ctrl-section">
              <div className="ctrl-section-title"><span>{t('transIn')}</span></div>
              <div className="trans-grid" style={{ marginBottom: 10 }}>
                {TRANSITIONS.map((trItem) => (
                  <button
                    key={trItem.v}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-resolvelite-transition', trItem.v);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className={`trans-card ${clip.transitionIn.type === trItem.v ? 'active' : ''}`}
                    onClick={() => setClipTransition(clip.id, 'in', { type: trItem.v })}
                    title={t('dragTransHint')}
                  >
                    {trItem.v === 'none' ? t('transNone') : trItem.v === 'wipeLeft' ? t('transWipe') : trItem.label}
                  </button>
                ))}
              </div>
              <StudioSlider
                label={t('transDurIn')}
                value={clip.transitionIn.duration}
                min={0.1}
                max={2}
                step={0.05}
                defaultValue={0.45}
                format={(v) => `${v.toFixed(2)}s`}
                onChange={(v) => setClipTransition(clip.id, 'in', { duration: v })}
              />
            </div>

            <div className="ctrl-section" style={{ borderBottom: 'none' }}>
              <div className="ctrl-section-title"><span>{t('transOut')}</span></div>
              <div className="trans-grid" style={{ marginBottom: 10 }}>
                {TRANSITIONS.map((trItem) => (
                  <button
                    key={trItem.v}
                    className={`trans-card ${clip.transitionOut.type === trItem.v ? 'active' : ''}`}
                    onClick={() => setClipTransition(clip.id, 'out', { type: trItem.v })}
                  >
                    {trItem.v === 'none' ? t('transNone') : trItem.v === 'wipeLeft' ? t('transWipe') : trItem.label}
                  </button>
                ))}
              </div>
              <StudioSlider
                label={t('transDurOut')}
                value={clip.transitionOut.duration}
                min={0.1}
                max={2}
                step={0.05}
                defaultValue={0.45}
                format={(v) => `${v.toFixed(2)}s`}
                onChange={(v) => setClipTransition(clip.id, 'out', { duration: v })}
              />
            </div>
          </>
        )}

        {effectiveTab === 'speed' && (
          <div className="ctrl-section" style={{ borderBottom: 'none' }}>
            <div className="ctrl-section-title"><span>{t('playbackSpeed')}</span></div>
            <div className="trans-grid" style={{ marginBottom: 12 }}>
              {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((spd) => (
                <button
                  key={spd}
                  className={`trans-card ${Math.abs(clip.speed - spd) < 0.01 ? 'active' : ''}`}
                  onClick={() => setClipSpeed(clip.id, spd)}
                >
                  {spd}x
                </button>
              ))}
            </div>
            <StudioSlider
              label={t('exactSpeed')}
              value={clip.speed}
              min={0.25}
              max={4}
              step={0.05}
              defaultValue={1}
              format={(v) => `${v.toFixed(2)}x`}
              onChange={(v) => setClipSpeed(clip.id, v)}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
