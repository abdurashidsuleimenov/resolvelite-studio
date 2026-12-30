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
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const s = useEditorStore.getState();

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
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        s.splitClipAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.activeFocus === 'media' && s.selectedAssetIds.length > 0) {
          s.removeMediaAssets(s.selectedAssetIds);
        } else {
          s.deleteSelectedClip();
        }
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        s.setSnapEnabled(!s.snapEnabled);
      } else if (e.key.toLowerCase() === 'd' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        s.setGlobalBypassColor(!s.globalBypassColor);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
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
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        s.copySelectedClips();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        s.pasteClipsAtPlayhead();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        s.duplicateSelectedClip();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (e.key === '+' || e.key === '=') {
        s.setTimelineZoom(s.timelineZoom + 16);
      } else if (e.key === '-') {
        s.setTimelineZoom(s.timelineZoom - 16);
      } else if (e.key.toLowerCase() === 'k') {
        s.setIsPlaying(false);
      } else if (e.key.toLowerCase() === 'l') {
        s.setIsPlaying(true);
      } else if (e.key.toLowerCase() === 'j') {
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
