import { useEffect, type ComponentType } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Sidebar } from '@/components/Sidebar'
import { TitleBar } from '@/components/TitleBar'
import type { PageId } from '@/data/types'
import { AgentsPage } from '@/pages/Agents'
import { ComingSoonPage } from '@/pages/ComingSoon'
import { HistoryPage } from '@/pages/History'
import { HomePage } from '@/pages/Home'
import { ModelsPage } from '@/pages/Models'
import { OrchestrationPage } from '@/pages/Orchestration'
import { ProjectsPage } from '@/pages/Projects'
import { ResearchLabPage } from '@/pages/ResearchLab'
import { ResourcesPage } from '@/pages/Resources'
import { SettingsPage } from '@/pages/Settings'
import { ToolsPage } from '@/pages/Tools'
import { WorkspacePage } from '@/pages/Workspace'
import { useApp } from '@/store/app'
import { useResources } from '@/store/resources'
import { useRun } from '@/store/run'

const PAGES: Record<PageId, ComponentType> = {
  home: HomePage,
  workspace: WorkspacePage,
  projects: ProjectsPage,
  agents: AgentsPage,
  models: ModelsPage,
  orchestration: OrchestrationPage,
  resources: ResourcesPage,
  tools: ToolsPage,
  history: HistoryPage,
  settings: SettingsPage,
  research: ResearchLabPage,
  automations: ComingSoonPage,
  integrations: ComingSoonPage
}

/** Drives the simulated orchestration engine and resource monitor. */
function useSimulation(): void {
  useEffect(() => {
    const STEP = 250
    let n = 0
    const id = setInterval(() => {
      useRun.getState().tick((STEP / 1000) * useApp.getState().settings.simSpeed)
      if (++n % 4 === 0) useResources.getState().tick()
    }, STEP)
    return () => clearInterval(id)
  }, [])
}

function useThemeAttribute(): void {
  const theme = useApp((s) => s.theme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const resolved = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = resolved
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}

export function App(): JSX.Element {
  useSimulation()
  useThemeAttribute()
  const page = useApp((s) => s.page)
  const toasts = useApp((s) => s.toasts)
  const Page = PAGES[page]

  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <TitleBar />
        <div className="min-h-0 flex-1">
          <Page />
        </div>
      </main>
      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="flex animate-fade-in items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] shadow-pop">
            <CheckCircle2 className="h-4 w-4 text-brand" />
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}
