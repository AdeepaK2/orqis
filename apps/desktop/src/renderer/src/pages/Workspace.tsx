import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Clock, Layers, MessageSquare, MonitorCheck, Paperclip, Pencil, Play, RotateCcw, Route, Share, Square, User } from 'lucide-react'
import { Logo } from '@/components/Sidebar'
import { Badge, Button } from '@/components/ui'
import { modelLabel } from '@/data/mock'
import type { Message } from '@/data/types'
import { downloadText, fmtDuration } from '@/lib/util'
import { useApp } from '@/store/app'
import { useActiveRun, useRun } from '@/store/run'
import { ArtifactsCard } from '@/workspace/Artifacts'
import { Composer } from '@/workspace/Composer'
import { ExecutionPlan } from '@/workspace/ExecutionPlan'
import { LiveExecution, ModelResidency, SystemResources } from '@/workspace/LivePanel'

export function WorkspacePage(): JSX.Element {
  return (
    <div className="flex h-full gap-4 pb-4 pr-4">
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <Header />
        <Thread />
        <Composer />
      </section>
      <aside className="flex w-[330px] shrink-0 flex-col gap-4 overflow-y-auto xl:w-[400px] 2xl:w-[450px]">
        <div className="flex min-h-[280px] flex-1 flex-col">
          <LiveExecution />
        </div>
        <ModelResidency />
        <SystemResources />
      </aside>
    </div>
  )
}

function Header(): JSX.Element {
  const run = useActiveRun()
  const mode = useRun((s) => s.mode)
  const messages = useRun((s) => s.messages)
  const { run: start, stop } = useRun.getState()
  const toast = useApp((s) => s.toast)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(run?.title ?? '')
  useEffect(() => setTitle(run?.title ?? ''), [run?.title])

  const commit = (): void => {
    setEditing(false)
    if (!run || !title.trim()) return
    const s = useRun.getState()
    useRun.setState({ runs: { ...s.runs, [run.id]: { ...run, title: title.trim() } } })
  }

  const exportChat = (): void => {
    const md = messages.map((m) => `**${m.role === 'user' ? 'You' : 'Orqis'}** (${m.time})\n\n${m.target ?? m.content}`).join('\n\n---\n\n')
    downloadText(`${(run?.title ?? 'conversation').replace(/[^\w-]+/g, '_')}.md`, `# ${run?.title ?? 'Conversation'}\n\n${md}\n`, 'text/markdown')
    toast('Conversation exported as Markdown')
  }

  const status = run?.status
  const busy = status === 'running' || status === 'awaiting'

  return (
    <div className="border-b border-line px-5 pb-4 pt-4 xl:px-6 xl:pt-5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {editing ? (
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === 'Enter' && commit()}
                className="w-full max-w-[520px] rounded-lg border border-line bg-surface px-2 py-0.5 text-[22px] font-semibold tracking-[-0.02em] focus:outline-none focus:ring-2 focus:ring-brand/20"
              />
            ) : (
              <>
                <h1 className="truncate text-[19px] font-semibold tracking-[-0.02em] xl:text-[22px]" title={run?.title}>
                  {run?.title ?? 'New conversation'}
                </h1>
                <button aria-label="Rename" onClick={() => setEditing(true)} className="shrink-0 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink">
                  <Pencil className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="lg" iconOnly aria-label="Export conversation" title="Export conversation" onClick={exportChat}>
            <Share className="h-[18px] w-[18px]" />
          </Button>
          <Button variant="primary" size="lg" icon={status === 'stopped' ? RotateCcw : Play} disabled={busy} onClick={start}>
            {status === 'stopped' ? 'Retry' : status === 'done' ? 'Run again' : 'Run'}
          </Button>
          <Button variant="secondary" size="lg" icon={Square} disabled={!busy} onClick={stop}>
            Stop
          </Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone="blue" icon={mode === 'chat' ? MessageSquare : Layers} className="py-1">
              {mode === 'chat' ? 'Chat' : 'Multi-Agent'}
            </Badge>
            <Badge tone="green" icon={MonitorCheck} className="py-1">
              Local (Offline)
            </Badge>
            <Badge tone="outline" icon={Clock} className="tabular py-1">
              Run Time: {fmtDuration(run?.elapsed ?? 0)}
            </Badge>
      </div>
    </div>
  )
}

function Thread(): JSX.Element {
  const messages = useRun((s) => s.messages)
  const runs = useRun((s) => s.runs)
  const scroller = useRef<HTMLDivElement>(null)
  const last = messages[messages.length - 1]
  const lastRun = last?.runId ? runs[last.runId] : undefined

  // Start at the newest message.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  // A new message always scrolls into view.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  // Keep pinned to the bottom while content streams, unless the user scrolled up.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [last?.content.length, lastRun?.artifacts.length])

  // Always bring an approval checkpoint into view.
  const awaiting = Object.values(runs).some((r) => r.status === 'awaiting')
  useEffect(() => {
    if (awaiting) scroller.current?.querySelector('[data-approval]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [awaiting])

  return (
    <div ref={scroller} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 xl:px-6">
      {messages.map((m) => (m.role === 'user' ? <UserMessage key={m.id} m={m} /> : <AssistantMessage key={m.id} m={m} />))}
    </div>
  )
}

function UserMessage({ m }: { m: Message }): JSX.Element {
  return (
    <div className="flex animate-fade-in items-start gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-3 text-ink/70">
        <User className="h-5 w-5" strokeWidth={1.7} />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl bg-surface-2 px-4 py-3">
        <div className="flex gap-4">
          <p className="flex-1 whitespace-pre-wrap text-[14px]">{m.content}</p>
          <span className="shrink-0 pt-0.5 text-[12px] text-muted">{m.time}</span>
        </div>
        {m.attachments && m.attachments.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.attachments.map((a) => (
              <span key={a} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-0.5 text-[12px] text-muted">
                <Paperclip className="h-3 w-3" />
                {a}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function AssistantMessage({ m }: { m: Message }): JSX.Element {
  const run = useRun((s) => (m.runId ? s.runs[m.runId] : undefined))
  const streaming = m.target !== undefined
  const pendingArtifacts = run ? run.steps.filter((s) => s.produces && s.status !== 'done').length : 0
  return (
    <div className="flex animate-fade-in items-start gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-soft">
        <Logo className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[14.5px] font-semibold">Orqis</span>
          {m.routedTo && (
            <Badge tone="gray" icon={Route} className="py-0.5 text-[11.5px]">
              <span title={m.routedTo.reason}>{modelLabel(m.routedTo.modelId)}</span>
            </Badge>
          )}
          <span className="ml-auto text-[12px] text-muted">{m.time}</span>
        </div>
        <div className={streaming ? 'caret prose-chat mt-1 text-[14px]' : 'prose-chat mt-1 text-[14px]'}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
        </div>
        {run && !streaming && (
          <>
            <ExecutionPlan run={run} />
            {(run.artifacts.length > 0 || pendingArtifacts > 0) && <ArtifactsCard artifacts={run.artifacts} pending={pendingArtifacts} />}
          </>
        )}
      </div>
    </div>
  )
}
