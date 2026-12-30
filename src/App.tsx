import { lazy, Suspense, useEffect, useState } from 'react';
import { EditInspector } from './components/EditInspector';
import { MediaPool } from './components/MediaPool';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { ToastHost } from './components/ui/StudioControls';
import { Viewer } from './components/Viewer';
import { WorkspaceTabs } from './components/WorkspaceTabs';
import { tr, useT } from './i18n/translations';
import { useEditorStore } from './store/useEditorStore';

const ColorPage = lazy(() => import('./components/ColorPage').then((m) => ({ default: m.ColorPage })));
const FairlightPage = lazy(() => import('./components/FairlightPage').then((m) => ({ default: m.FairlightPage })));
const TitlesPage = lazy(() => import('./components/TitlesPage').then((m) => ({ default: m.TitlesPage })));
const AiPage = lazy(() => import('./components/AiPage').then((m) => ({ default: m.AiPage })));
const DeliverPage = lazy(() => import('./components/DeliverPage').then((m) => ({ default: m.DeliverPage })));

export default function App() {
  const activePage = useEditorStore((s) => s.activePage);
  const hydrateCustomLuts = useEditorStore((s) => s.hydrateCustomLuts);
  const hydrateGostinSfx = useEditorStore((s) => s.hydrateGostinSfx);
  const hydrateSavedProject = useEditorStore((s) => s.hydrateSavedProject);
  const { t } = useT();
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [mobileEditPanel, setMobileEditPanel] = useState<'timeline' | 'media' | 'inspector'>('timeline');

  useEffect(() => {
    hydrateCustomLuts();
    hydrateGostinSfx();
    void hydrateSavedProject();
  }, [hydrateCustomLuts, hydrateGostinSfx, hydrateSavedProject]);

  useEffect(() => {
    const flush = () => useEditorStore.getState().flushProjectSync();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Prevent browser/Electron from navigating away if user drops an OS file slightly off a dropzone
  useEffect(() => {
    const preventNav = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventNav);
    window.addEventListener('drop', preventNav);
    return () => {
      window.removeEventListener('dragover', preventNav);
      window.removeEventListener('drop', preventNav);
    };
  }, []);

  useEffect(() => {
    const isTextEntryElement = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      if (target.tagName === 'TEXTAREA') return true;
      if (target.tagName === 'INPUT') {
        const type = (target as HTMLInputElement).type.toLowerCase();
        return !['range', 'checkbox', 'radio', 'button', 'color', 'file', 'submit', 'reset'].includes(type);
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const s = useEditorStore.getState();

      // Handle Undo/Redo by physical key code so it works on RU/KZ/UZ/EN layouts
      // and even when focus is on a range slider, checkbox, or button.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
        if (isTextEntryElement(e.target)) return;
        e.preventDefault();
        if (e.code === 'KeyY' || e.shiftKey) s.redo();
        else s.undo(true);
        return;
      }

      if (isTextEntryElement(e.target) || (e.target as HTMLElement)?.tagName === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        s.togglePlay();
      } else if (e.key === 'Home') {
        e.preventDefault();
        s.setCurrentTime(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        s.setCurrentTime(s.getTotalDuration());
      } else if (e.key === 'Escape') {
        s.selectClip(null);
        s.selectAsset(null);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        s.setCurrentTime(s.currentTime - (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        s.setCurrentTime(s.currentTime + (e.shiftKey ? 1 : 1 / 30));
      } else if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        s.splitClipAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.activeFocus === 'media' && s.selectedAssetIds.length > 0) {
          s.removeMediaAssets(s.selectedAssetIds);
        } else {
          s.deleteSelectedClip();
        }
      } else if (e.code === 'KeyS' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        s.setSnapEnabled(!s.snapEnabled);
      } else if (e.code === 'KeyD' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        s.setGlobalBypassColor(!s.globalBypassColor);
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA') {
        e.preventDefault();
        if (s.activeFocus === 'media') {
          s.selectAllAssets();
          const count = useEditorStore.getState().selectedAssetIds.length;
          s.showToast(`${tr(s.lang, 'toastSelectedFiles')} ${count}`);
        } else {
          s.selectAllClips();
          const count = useEditorStore.getState().selectedClipIds.length;
          s.showToast(`${tr(s.lang, 'toastSelectedClips')} ${count}`);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC') {
        e.preventDefault();
        s.copySelectedClips();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') {
        e.preventDefault();
        s.pasteClipsAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        s.duplicateSelectedClip();
      } else if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') {
        s.setTimelineZoom(s.timelineZoom + 16);
      } else if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
        s.setTimelineZoom(s.timelineZoom - 16);
      } else if (e.code === 'KeyK' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        s.setIsPlaying(false);
      } else if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        s.setIsPlaying(true);
      } else if (e.code === 'KeyJ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        s.setIsPlaying(false);
        s.setCurrentTime(Math.max(0, s.currentTime - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="app-shell">
      <TopBar />

      <main className="workspace-body">
        {activePage === 'edit' && (
          <div className="edit-workspace">
            <div className={`edit-top-row ${!leftOpen ? 'left-collapsed' : ''} ${!rightOpen ? 'right-collapsed' : ''}`}>
              <div className={mobileEditPanel === 'media' ? 'mobile-panel-active' : 'mobile-panel-hidden'} style={{ display: 'flex', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
                <MediaPool />
              </div>

              <Viewer
                onToggleLeft={() => setLeftOpen((v) => !v)}
                onToggleRight={() => setRightOpen((v) => !v)}
              />

              <div className={mobileEditPanel === 'inspector' ? 'mobile-panel-active' : 'mobile-panel-hidden'} style={{ display: 'flex', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
                <EditInspector />
              </div>
            </div>

            <div className="mobile-edit-tabs">
              <div className="pill-group" style={{ width: '100%' }}>
                <button
                  className={`pill-btn ${mobileEditPanel === 'timeline' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setMobileEditPanel('timeline')}
                >
                  {t('mobTimeline')}
                </button>
                <button
                  className={`pill-btn ${mobileEditPanel === 'media' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setMobileEditPanel('media')}
                >
                  {t('mobMedia')}
                </button>
                <button
                  className={`pill-btn ${mobileEditPanel === 'inspector' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setMobileEditPanel('inspector')}
                >
                  {t('mobSettings')}
                </button>
              </div>
            </div>

            <Timeline className={mobileEditPanel === 'timeline' ? 'mobile-panel-active' : 'mobile-panel-hidden'} />
          </div>
        )}

        {activePage !== 'edit' && (
          <Suspense
            fallback={
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                {t('loading')}
              </div>
            }
          >
            {activePage === 'color' && <ColorPage />}
            {activePage === 'fairlight' && <FairlightPage />}
            {activePage === 'titles' && <TitlesPage />}
            {activePage === 'ai' && <AiPage />}
            {activePage === 'deliver' && <DeliverPage />}
          </Suspense>
        )}
      </main>

      <WorkspaceTabs />
      <ToastHost />
    </div>
  );
}
