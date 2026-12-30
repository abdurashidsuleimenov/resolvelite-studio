import { Scissors, Palette, AudioLines, Type, Wand2, Rocket } from 'lucide-react';
import { useT, type TranslationKey } from '../i18n/translations';
import { useEditorStore } from '../store/useEditorStore';
import type { WorkspacePage } from '../types/project';

const TABS: Array<{ id: WorkspacePage; labelKey: TranslationKey; icon: typeof Scissors; ai?: boolean }> = [
  { id: 'edit', labelKey: 'tabEdit', icon: Scissors },
  { id: 'color', labelKey: 'tabColor', icon: Palette },
  { id: 'fairlight', labelKey: 'tabAudio', icon: AudioLines },
  { id: 'titles', labelKey: 'tabTitles', icon: Type },
  { id: 'ai', labelKey: 'tabAi', icon: Wand2, ai: true },
  { id: 'deliver', labelKey: 'tabDeliver', icon: Rocket }
];

export function WorkspaceTabs() {
  const activePage = useEditorStore((s) => s.activePage);
  const setActivePage = useEditorStore((s) => s.setActivePage);
  const { t } = useT();

  return (
    <nav className="workspace-tabs" aria-label="Разделы редактора">
      {TABS.map(({ id, labelKey, icon: Icon, ai }) => (
        <button
          key={id}
          className={`ws-tab ${ai ? 'ai-tab' : ''} ${activePage === id ? 'active' : ''}`}
          onClick={() => setActivePage(id)}
        >
          <Icon size={15} />
          <span>{t(labelKey)}</span>
        </button>
      ))}
    </nav>
  );
}
