import { useEffect, useState } from 'react'
import { ChevronRight, Copy, Minus, Square, X } from 'lucide-react'
import type { PageId } from '@/data/types'
import { useApp } from '@/store/app'
import { useActiveRun } from '@/store/run'

const NAMES: Record<PageId, string> = {
  home: 'Home',
  workspace: 'Workspace',
  projects: 'Projects',
  agents: 'Agents',
  models: 'Models',
  orchestration: 'Orchestration',
  resources: 'Resources',
  tools: 'Tools',
  history: 'History',
  settings: 'Settings',
  research: 'Research Lab',
  automations: 'Automations',
  integrations: 'Integrations'
}

export function TitleBar(): JSX.Element {
  const page = useApp((s) => s.page)
  const run = useActiveRun()
  const bridge = window.orqis
  const [maximized, setMaximized] = useState(false)

  useEffect(() => bridge?.window.onMaximizedChange(setMaximized), [bridge])

  return (
    <header className="drag flex h-12 shrink-0 items-center pl-8">
      <nav className="flex min-w-0 items-center gap-2 text-[13.5px]" aria-label="Breadcrumb">
        <span className={page === 'workspace' ? 'text-muted' : 'font-medium text-ink'}>{NAMES[page]}</span>
        {page === 'workspace' && run && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-faint" />
            <span className="truncate font-medium text-ink">{run.title}</span>
          </>
        )}
      </nav>
      <div className="flex-1" />
      {bridge && bridge.platform !== 'darwin' && (
        <div className="no-drag flex h-full">
          <button aria-label="Minimise" onClick={bridge.window.minimize} className="flex h-full w-12 items-center justify-center text-ink/80 hover:bg-surface-3">
            <Minus className="h-4 w-4" strokeWidth={1.6} />
          </button>
          <button aria-label={maximized ? 'Restore' : 'Maximise'} onClick={bridge.window.toggleMaximize} className="flex h-full w-12 items-center justify-center text-ink/80 hover:bg-surface-3">
            {maximized ? <Copy className="h-3.5 w-3.5 -scale-x-100" strokeWidth={1.6} /> : <Square className="h-3.5 w-3.5" strokeWidth={1.6} />}
          </button>
          <button aria-label="Close" onClick={bridge.window.close} className="flex h-full w-12 items-center justify-center text-ink/80 hover:bg-[#e81123] hover:text-white">
            <X className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </button>
        </div>
      )}
    </header>
  )
}
