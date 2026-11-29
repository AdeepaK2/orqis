import { useState } from 'react'
import { ArrowRight, ArrowUpRight, ChartColumn, CheckCircle2, CircleSlash, FileSearch, FlaskConical, FolderOpen, Sparkles, XCircle } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Page, inputCls } from '@/components/ui'
import { Logo } from '@/components/Sidebar'
import { HISTORY, MODELS } from '@/data/mock'
import { cn } from '@/lib/util'
import { useApp } from '@/store/app'
import { useResources } from '@/store/resources'
import { useRun } from '@/store/run'

const QUICK = [
  { icon: ChartColumn, title: 'Analyse a spreadsheet', text: 'Find trends in a CSV or Excel file and chart them.', prompt: 'Analyse the attached spreadsheet, find the main trends and create charts' },
  { icon: FileSearch, title: 'Summarise documents', text: 'Read PDFs or Word files and write a summary.', prompt: 'Summarise the documents in my project folder into a one-page brief' },
  { icon: Sparkles, title: 'Write and run code', text: 'Generate a Python script and run it in the sandbox.', prompt: 'Write a Python script that cleans duplicate rows and plot the result' },
  { icon: FlaskConical, title: 'Run a benchmark', text: 'Compare orchestration strategies in Research Lab.', page: 'research' as const }
]

export function HomePage(): JSX.Element {
  const setPage = useApp((s) => s.setPage)
  const projects = useApp((s) => s.projects)
  const setActiveProject = useApp((s) => s.setActiveProject)
  const send = useRun((s) => s.send)
  const setMode = useRun((s) => s.setMode)
  const residency = useRun((s) => s.residency)
  const { vram, ram, gpu } = useResources()
  const vramLimit = useApp((s) => s.settings.vramLimit)
  const [text, setText] = useState('')

  const start = (prompt: string): void => {
    setMode('autonomous')
    send(prompt, [])
    setPage('workspace')
  }
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const loaded = MODELS.filter((m) => residency[m.id] === 'loaded').length

  return (
    <Page className="max-w-[1120px]">
      <div className="flex flex-col items-center pb-8 pt-10 text-center">
        <Logo className="h-12 w-12" />
        <h1 className="mt-4 text-[30px] font-semibold tracking-[-0.025em]">{greeting}. What should we work on?</h1>
        <p className="mt-1.5 text-[14px] text-muted">Orqis plans the work, picks the right agents and models, and runs everything on your machine.</p>
        <form
          className="mt-6 flex w-full max-w-[680px] gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) start(text.trim())
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe a task, e.g. “Compare Q3 and Q4 sales by region”" className={cn(inputCls, 'h-12 rounded-2xl px-4 text-[14px] shadow-card')} />
          <Button type="submit" variant="primary" size="lg" className="h-12" disabled={!text.trim()}>
            Start <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </div>

      <div className="grid grid-cols-4 gap-3">
        {QUICK.map((q) => (
          <button
            key={q.title}
            onClick={() => (q.page ? setPage(q.page) : start(q.prompt!))}
            className="group rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-brand/40 hover:bg-brand-soft/40"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
              <q.icon className="h-[18px] w-[18px]" />
            </span>
            <div className="mt-3 flex items-center gap-1 text-[14px] font-semibold">
              {q.title}
              <ArrowUpRight className="h-3.5 w-3.5 text-faint transition-colors group-hover:text-brand" />
            </div>
            <p className="mt-0.5 text-[12.5px] text-muted">{q.text}</p>
          </button>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-3 gap-4">
        <Card className="col-span-2">
          <CardHeader title="Recent tasks" action={<Button size="sm" variant="ghost" onClick={() => setPage('history')}>View all</Button>} />
          <ul className="px-2 pb-2 pt-2">
            {HISTORY.slice(0, 5).map((h) => {
              const Icon = h.status === 'done' ? CheckCircle2 : h.status === 'stopped' ? CircleSlash : XCircle
              return (
                <li key={h.id}>
                  <button onClick={() => setPage('history')} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2">
                    <Icon className={cn('h-[18px] w-[18px] shrink-0', h.status === 'done' ? 'text-brand' : h.status === 'stopped' ? 'text-muted' : 'text-danger')} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium">{h.title}</div>
                      <div className="truncate text-[12px] text-muted">
                        {h.project} · {h.steps} step{h.steps > 1 ? 's' : ''} · {h.duration}
                      </div>
                    </div>
                    <Badge tone={h.kind === 'task' ? 'blue' : 'gray'}>{h.kind === 'task' ? 'Task' : 'Chat'}</Badge>
                    <span className="w-28 text-right text-[12px] text-muted">{h.date}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="System" action={<Button size="sm" variant="ghost" onClick={() => setPage('resources')}>Details</Button>} />
            <dl className="grid grid-cols-3 gap-2 px-5 pb-5 pt-3 text-center">
              {[
                [`${vram.toFixed(1)}`, `of ${vramLimit} GB VRAM`],
                [`${ram.toFixed(0)}`, 'GB RAM in use'],
                [`${Math.round(gpu)}%`, 'GPU']
              ].map(([v, l]) => (
                <div key={l} className="rounded-xl bg-surface-2 py-3">
                  <dd className="tabular text-[19px] font-semibold">{v}</dd>
                  <dt className="text-[11.5px] text-muted">{l}</dt>
                </div>
              ))}
            </dl>
            <p className="-mt-2 px-5 pb-4 text-[12.5px] text-muted">
              {loaded} of {MODELS.length} models resident in VRAM
            </p>
          </Card>
          <Card>
            <CardHeader title="Projects" action={<Button size="sm" variant="ghost" onClick={() => setPage('projects')}>All</Button>} />
            <ul className="px-2 pb-2 pt-2">
              {projects.slice(0, 3).map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => {
                      setActiveProject(p.id)
                      setPage('projects')
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-surface-2"
                  >
                    <FolderOpen className="h-[18px] w-[18px] text-muted" />
                    <span className="flex-1 truncate text-[13.5px]">{p.name}</span>
                    <span className="text-[12px] text-faint">{p.updated}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </Page>
  )
}
