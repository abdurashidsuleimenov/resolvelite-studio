import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Download,
  FolderOpen,
  Undo2,
  Redo2,
  Sparkles,
  Rocket,
  Cpu,
  Globe,
  BookOpen,
  FilePlus2,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Trash2,
  AlertTriangle,
  X
} from 'lucide-react';
import { isAndroidOrCapacitor, saveBlobFile } from '../engine/fileDownload';
import { getStorageUsageSummary } from '../engine/projectStorage';
import { LANG_LABELS, useT, type AppLang } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { AspectPreset, ProxyScale } from '../types/project';

const GuideModal = lazy(() => import('./GuideModal').then((m) => ({ default: m.GuideModal })));

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function TopBar() {
  const projectName = useEditorStore((s) => s.projectName);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const uiMode = useEditorStore((s) => s.uiMode);
  const setUiMode = useEditorStore((s) => s.setUiMode);
  const aspectPreset = useEditorStore((s) => s.aspectPreset);
  const setAspectPreset = useEditorStore((s) => s.setAspectPreset);
  const proxyScale = useEditorStore((s) => s.proxyScale);
  const setProxyScale = useEditorStore((s) => s.setProxyScale);
  const historyPast = useEditorStore((s) => s.historyPast);
  const historyFuture = useEditorStore((s) => s.historyFuture);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const loadDemoProject = useEditorStore((s) => s.loadDemoProject);
  const createEmptyProject = useEditorStore((s) => s.createEmptyProject);
  const clearAppCache = useEditorStore((s) => s.clearAppCache);
  const luts = useEditorStore((s) => s.luts);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const saveProjectNow = useEditorStore((s) => s.saveProjectNow);
  const exportProjectJson = useEditorStore((s) => s.exportProjectJson);
  const importProjectJson = useEditorStore((s) => s.importProjectJson);
  const setActivePage = useEditorStore((s) => s.setActivePage);
  const showToast = useEditorStore((s) => s.showToast);
  const setLang = useEditorStore((s) => s.setLang);
  const { t, lang } = useT();

  const cycleLang = () => {
    const order: AppLang[] = ['ru', 'kk', 'en'];
    setLang(order[(order.indexOf(lang) + 1) % order.length]);
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [cacheModalOpen, setCacheModalOpen] = useState(false);
  const [cacheIncludeExtras, setCacheIncludeExtras] = useState(false);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [cacheInfo, setCacheInfo] = useState<{ usageBytes: number; mediaCount: number; mediaBytes: number } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  useEffect(() => {
    const onClickOut = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', onClickOut);
    return () => document.removeEventListener('mousedown', onClickOut);
  }, [menuOpen]);

  const handleSaveProject = async () => {
    const json = exportProjectJson();
    const blob = new Blob([json], { type: 'application/json' });
    const filename = `${projectName.replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_') || 'project'}.rlproj`;
    setMenuOpen(false);
    try {
      const mode = await saveBlobFile(blob, filename, 'application/json');
      if (mode === 'capacitor') {
        showToast(`${t('savedToDocs')} ${filename}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('openProjectError'));
    }
  };

  const handleImportProject = async (file?: File) => {
    if (!file) return;
    const ok = importProjectJson(await file.text());
    if (!ok) showToast(t('openProjectError'));
    setMenuOpen(false);
  };

  const handleOpenCacheModal = () => {
    setMenuOpen(false);
    setCacheIncludeExtras(false);
    setCacheModalOpen(true);
    getStorageUsageSummary()
      .then((info) => setCacheInfo(info))
      .catch(() => setCacheInfo(null));
  };

  const handleConfirmClearCache = async () => {
    setCacheClearing(true);
    try {
      await clearAppCache(cacheIncludeExtras);
      setCacheModalOpen(false);
    } finally {
      setCacheClearing(false);
    }
  };

  const customLutCount = luts.filter((l) => l.isCustom).length;
  const formatBytesMb = (b: number) => `${(b / (1024 * 1024)).toFixed(1)} ${t('mb')}`;

  return (
    <header className="top-bar">
      <div className="top-group">
        <div className="brand">
          <img src="./icon.svg" alt="" className="brand-dot" />
          <span>ResolveLite</span>
        </div>

        <div className="pill-group" title={t('project')}>
          <button
            className={`pill-btn accent-active ${uiMode === 'simple' ? 'active' : ''}`}
            onClick={() => setUiMode('simple')}
          >
            {t('modeSimple')}
          </button>
          <button
            className={`pill-btn ${uiMode === 'pro' ? 'active' : ''}`}
            onClick={() => setUiMode('pro')}
          >
            {t('modePro')}
          </button>
        </div>

        <div className="pill-group undo-group">
          <button
            type="button"
            className="pill-btn undo-btn"
            onClick={() => undo(true)}
            disabled={historyPast.length === 0}
            title={t('undoTitle')}
            aria-label={t('undoTitle')}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="pill-btn undo-btn"
            onClick={redo}
            disabled={historyFuture.length === 0}
            title={t('redoTitle')}
            aria-label={t('redoTitle')}
          >
            <Redo2 size={14} />
          </button>
        </div>

        <button
          type="button"
          className={`save-pill ${saveStatus}`}
          onClick={() => void saveProjectNow()}
          title={
            saveStatus === 'saving'
              ? t('saveTooltipSaving')
              : saveStatus === 'error'
              ? t('saveTooltipError')
              : t('saveTooltipSaved')
          }
        >
          {saveStatus === 'saving' ? (
            <Loader2 size={12} className="save-pill-spin" />
          ) : saveStatus === 'error' ? (
            <AlertCircle size={12} />
          ) : (
            <CheckCircle2 size={12} />
          )}
          <span className="save-pill-text">
            {saveStatus === 'saving' ? t('saving') : saveStatus === 'error' ? t('saveError') : t('saved')}
          </span>
        </button>
      </div>

      <div className="top-group">
        <div className="pill-group">
          {(['16:9', '9:16', '1:1'] as AspectPreset[]).map((preset) => (
            <button
              key={preset}
              className={`pill-btn ${aspectPreset === preset ? 'active' : ''}`}
              onClick={() => setAspectPreset(preset)}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="pill-group hide-mobile" title={t('proxyTitle')}>
          <Cpu size={12} style={{ marginLeft: 5, color: 'var(--text-muted)' }} />
          {([
            { v: 0.125, label: '1/8' },
            { v: 0.25, label: '1/4' },
            { v: 0.5, label: '1/2' },
            { v: 1, label: 'Full' }
          ] as Array<{ v: ProxyScale; label: string }>).map((p) => (
            <button
              key={p.label}
              className={`pill-btn ${proxyScale === p.v ? 'active' : ''}`}
              onClick={() => setProxyScale(p.v)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="top-group">
        <button className="btn btn-sm" onClick={() => setGuideOpen(true)} title={t('guide')} aria-label={t('guide')}>
          <BookOpen size={13} color="var(--cyan)" />
          <span className="hide-mobile">{t('guide')}</span>
        </button>

        <button className="btn btn-sm" onClick={cycleLang} title={t('language')}>
          <Globe size={12} />
          <span>{LANG_LABELS[lang]}</span>
        </button>

        <div className="popover-anchor" ref={menuRef}>
          <button className="btn btn-sm" onClick={() => setMenuOpen((o) => !o)}>
            {t('project')} <ChevronDown size={12} />
          </button>
          {menuOpen && (
            <div className="popover-menu">
              <div style={{ padding: '2px 4px 6px' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>{t('projectName')}</div>
                <input
                  type="text"
                  className="st-input"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </div>
              <div className="menu-sep" />
              <div style={{ padding: '2px 6px 4px', fontSize: 10, color: 'var(--text-muted)' }}>{t('language')}</div>
              <div className="pill-group" style={{ margin: '0 4px 4px', justifyContent: 'space-between' }}>
                {(['kk', 'ru', 'en'] as AppLang[]).map((code) => (
                  <button
                    key={code}
                    className={`pill-btn ${lang === code ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setLang(code)}
                  >
                    {LANG_LABELS[code]}
                  </button>
                ))}
              </div>
              <div className="menu-sep" />
              <div style={{ padding: '2px 6px 4px', fontSize: 10, color: 'var(--text-muted)' }}>{t('proxyTitle')}</div>
              <div className="pill-group" style={{ margin: '0 4px 4px', justifyContent: 'space-between' }}>
                {([
                  { v: 0.125, label: '1/8' },
                  { v: 0.25, label: '1/4' },
                  { v: 0.5, label: '1/2' },
                  { v: 1, label: 'Full' }
                ] as Array<{ v: ProxyScale; label: string }>).map((p) => (
                  <button
                    key={p.label}
                    className={`pill-btn ${proxyScale === p.v ? 'active' : ''}`}
                    onClick={() => setProxyScale(p.v)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="menu-sep" />
              <button className="menu-item" onClick={() => { createEmptyProject(); setMenuOpen(false); }}>
                <FilePlus2 size={14} color="var(--cyan)" /> {t('newEmptyProject')}
              </button>
              <button className="menu-item" onClick={handleSaveProject}>
                <Download size={14} /> {t('saveProject')}
              </button>
              <button className="menu-item" onClick={() => fileInputRef.current?.click()}>
                <FolderOpen size={14} /> {t('openProject')}
              </button>
              <button className="menu-item" onClick={() => { loadDemoProject(); setMenuOpen(false); }}>
                <Sparkles size={14} color="#f97316" /> {t('demoProject')}
              </button>
              {installPrompt && (
                <>
                  <div className="menu-sep" />
                  <button
                    className="menu-item"
                    style={{ color: '#38bdf8', fontWeight: 600 }}
                    onClick={() => {
                      installPrompt.prompt();
                      setInstallPrompt(null);
                      setMenuOpen(false);
                    }}
                  >
                    <Download size={14} /> {t('installApp')}
                  </button>
                </>
              )}
              <div className="menu-sep" />
              <button
                className="menu-item"
                style={{ color: '#fca5a5' }}
                onClick={handleOpenCacheModal}
              >
                <Trash2 size={14} color="var(--red)" /> {t('clearCache')}
              </button>
            </div>
          )}
        </div>

        <button className="btn btn-accent btn-sm" onClick={() => setActivePage('deliver')}>
          <Rocket size={13} />
          <span>{t('export')}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept={isAndroidOrCapacitor() ? undefined : '.rlproj,.json'}
          style={{ display: 'none' }}
          onChange={(e) => {
            handleImportProject(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {guideOpen && (
        <Suspense fallback={null}>
          <GuideModal onClose={() => setGuideOpen(false)} />
        </Suspense>
      )}

      {cacheModalOpen &&
        createPortal(
          <div className="guide-backdrop" onMouseDown={() => !cacheClearing && setCacheModalOpen(false)}>
            <div className="cache-modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div className="guide-header" style={{ alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <AlertTriangle size={18} color="#f59e0b" />
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
                    {t('clearCacheTitle')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm"
                  disabled={cacheClearing}
                  onClick={() => setCacheModalOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="guide-body">
                {cacheInfo && (
                  <div className="cache-usage-pill">
                    <span>{t('clearCacheUsed')}</span>
                    <strong>~{formatBytesMb(Math.max(cacheInfo.usageBytes, cacheInfo.mediaBytes))}</strong>
                    <span style={{ color: 'var(--text-muted)' }}>
                      ({cacheInfo.mediaCount} media · {customLutCount} LUT)
                    </span>
                  </div>
                )}

                <div style={{ fontSize: 12.5, color: 'var(--text-main)', fontWeight: 600 }}>
                  {t('clearCacheDesc')}
                </div>

                <ul className="cache-warn-list">
                  <li>{t('clearCacheItemProject')}</li>
                  <li>{t('clearCacheItemMedia')}</li>
                  <li>{t('clearCacheItemSw')}</li>
                </ul>

                <label className="cache-extras-check">
                  <input
                    type="checkbox"
                    checked={cacheIncludeExtras}
                    disabled={cacheClearing}
                    onChange={(e) => setCacheIncludeExtras(e.target.checked)}
                  />
                  <span>{t('clearCacheAlsoLutsKeys')}</span>
                </label>

                <div className="cache-safe-note">
                  {t('clearCacheSafeNote')}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={cacheClearing}
                    onClick={() => setCacheModalOpen(false)}
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={cacheClearing}
                    onClick={() => void handleConfirmClearCache()}
                  >
                    <Trash2 size={13} /> {cacheClearing ? t('loading') : t('clearCacheConfirm')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
}
