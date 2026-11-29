import { ArrowRight, GitBranch, Hand, Route, ShieldCheck, Timer, Coins, Shuffle } from 'lucide-react'
import { Badge, Card, CardHeader, Field, Page, PageHeader, Progress, Segmented, STEP_ICONS, Toggle, inputCls } from '@/components/ui'
import { agentById, modelLabel } from '@/data/mock'
import type { Run, Step } from '@/data/types'
import { cn } from '@/lib/util'
import { useWidth } from '@/components/charts'
import { useApp, type ResidencyPolicy } from '@/store/app'
import { useActiveRun, useRun } from '@/store/run'
import { StepStatusMark } from '@/workspace/StepStatus'
import { RUN_BADGE } from '@/workspace/LivePanel'

export function OrchestrationPage(): JSX.Element {
  const run = useActiveRun()
  const decisions = useRun((s) => s.decisions)
  if (!run) return <Page>No active run.</Page>
  const tokens = run.steps.reduce((s, x) => s + x.tokens, 0)
  const budget = run.steps.reduce((s, x) => s + x.tokenBudget, 0)
  const switches = decisions.filter((d) => d.switchSec).length
  const switchTime = decisions.reduce((s, d) => s + (d.switchSec ?? 0), 0)

  return (
    <Page>
      <PageHeader title="Orchestration" subtitle={`How Orqis is decomposing, routing and scheduling “${run.title}”.`} actions={<Badge tone={RUN_BADGE[run.status].tone}>{RUN_BADGE[run.status].label}</Badge>} />
      <div className="mb-5 grid grid-cols-4 gap-4">
        <Stat icon={GitBranch} label="Steps completed" value={`${run.steps.filter((s) => s.status === 'done').length} / ${run.steps.length}`} />
        <Stat icon={Route} label="Routing decisions" value={String(decisions.length)} />
        <Stat icon={Shuffle} label="Model switches" value={`${switches}`} sub={`${switchTime.toFixed(1)}s spent loading`} />
        <Stat icon={Coins} label="Tokens used" value={tokens.toLocaleString()} sub={`of ${budget.toLocaleString()} budgeted`} />
      </div>
      <Card className="mb-5">
        <CardHeader icon={GitBranch} title="Workflow graph" subtitle="Each node is a sub-task; arrows are data dependencies. The scheduler runs a node once all its inputs are done." />
        <WorkflowGraph run={run} />
      </Card>
      <div className="grid grid-cols-5 gap-5">
        <Card className="col-span-3">
          <CardHeader icon={Route} title="Routing decisions" subtitle="Why each step went to the model it did" />
          <ul className="max-h-[520px] divide-y divide-line overflow-y-auto px-5 pb-2 pt-2">
            {[...decisions].reverse().map((d) => (
              <li key={d.id} className="py-3.5">
                <div className="flex items-center gap-2 text-[13.5px]">
                  <span className="font-semibold">{d.step}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-faint" />
                  <Badge tone="green">{modelLabel(d.modelId)}</Badge>
                  <span className="ml-auto text-[12px] text-faint">{d.time}</span>
                </div>
                <p className="mt-1 text-[12.5px] text-muted">
                  {d.agent} · {d.reason}
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-3">
                  {d.candidates.map((c) => (
                    <div key={c.modelId} className="text-[11.5px]">
                      <div className="mb-1 flex justify-between">
                        <span className={c.modelId === d.modelId ? 'font-medium text-ink' : 'text-muted'}>{modelLabel(c.modelId)}</span>
                        <span className="tabular text-muted">{c.score.toFixed(2)}</span>
                      </div>
                      <Progress value={c.score * 100} tone={c.modelId === d.modelId ? 'brand' : 'light'} className="h-1.5" />
                    </div>
                  ))}
                </div>
                {(!!d.switchSec || !!d.evicted?.length) && (
                  <div className="mt-2.5 rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-muted">
                    {!!d.switchSec && (
                      <div className="flex items-center gap-1.5">
                        <Timer className="h-3.5 w-3.5" /> Model switch: loaded in {d.switchSec}s
                      </div>
                    )}
                    {d.evicted?.map((e) => (
                      <div key={e.modelId} className="mt-0.5">
                        Evicted <span className="font-medium text-ink">{modelLabel(e.modelId)}</span> — {e.why}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <div className="col-span-2 space-y-5">
          <TokenBudget run={run} />
          <SchedulerSettings />
        </div>
      </div>
    </Page>
  )
}

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Route; label: string; value: string; sub?: string }): JSX.Element {
  return (
    <Card className="px-5 py-4">
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <Icon className="h-4 w-4" /> {label}
      </div>
      <div className="tabular mt-1.5 text-[24px] font-semibold tracking-[-0.02em]">{value}</div>
      {sub && <div className="text-[12px] text-muted">{sub}</div>}
    </Card>
  )
}

const MAX_NODE_W = 190
const MIN_NODE_W = 108
const NODE_H = 76
const GAP_X = 30
const GAP_Y = 22
const PAD = 24
const ARC = 34

function depthOf(s: Step, steps: Step[]): number {
  return s.dependsOn.length ? 1 + Math.max(...s.dependsOn.map((id) => depthOf(steps.find((x) => x.id === id)!, steps))) : 0
}

function layout(steps: Step[], NODE_W: number): Map<string, { x: number; y: number }> {
  const depth = new Map<string, number>()
  const d = (s: Step): number => {
    if (depth.has(s.id)) return depth.get(s.id)!
    const v = s.dependsOn.length ? 1 + Math.max(...s.dependsOn.map((id) => d(steps.find((x) => x.id === id)!))) : 0
    depth.set(s.id, v)
    return v
  }
  steps.forEach(d)
  const rows = new Map<number, number>()
  const pos = new Map<string, { x: number; y: number }>()
  for (const s of steps) {
    const col = depth.get(s.id)!
    const row = rows.get(col) ?? 0
    rows.set(col, row + 1)
    pos.set(s.id, { x: PAD + col * (NODE_W + GAP_X), y: PAD + ARC + row * (NODE_H + GAP_Y) })
  }
  return pos
}

function WorkflowGraph({ run }: { run: Run }): JSX.Element {
  const agents = useApp((s) => s.agents)
  const [ref, avail] = useWidth<HTMLDivElement>()
  const cols = 1 + Math.max(0, ...run.steps.map((s) => depthOf(s, run.steps)))
  const NODE_W = Math.round(Math.max(MIN_NODE_W, Math.min(MAX_NODE_W, (avail - PAD * 2 - GAP_X * (cols - 1)) / cols)))
  const pos = layout(run.steps, NODE_W)
  const pts = [...pos.values()]
  const width = Math.max(...pts.map((p) => p.x)) + NODE_W + PAD
  const height = Math.max(...pts.map((p) => p.y)) + NODE_H + PAD

  return (
    <div ref={ref} className="overflow-x-auto px-5 pb-5 pt-2">
      <div className="relative mx-auto" style={{ width, height }}>
        <svg width={width} height={height} className="absolute inset-0" aria-hidden>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--axis)" />
            </marker>
          </defs>
          {run.steps.flatMap((s) =>
            s.dependsOn.map((dep) => {
              const a = pos.get(dep)!
              const b = pos.get(s.id)!
              const target = s.status === 'running' || s.status === 'loading'
              const adjacent = b.x - a.x <= NODE_W + GAP_X && a.y === b.y
              const path = adjacent
                ? `M${a.x + NODE_W},${a.y + NODE_H / 2} C${a.x + NODE_W + GAP_X / 2},${a.y + NODE_H / 2} ${b.x - GAP_X / 2},${b.y + NODE_H / 2} ${b.x - 2},${b.y + NODE_H / 2}`
                : `M${a.x + NODE_W / 2},${a.y} C${a.x + NODE_W / 2},${a.y - ARC} ${b.x + NODE_W / 2},${b.y - ARC} ${b.x + NODE_W / 2},${b.y - 2}`
              return (
                <path
                  key={`${dep}-${s.id}`}
                  d={path}
                  fill="none"
                  stroke={target ? 'rgb(var(--brand))' : 'var(--axis)'}
                  strokeWidth={target ? 2 : 1.5}
                  strokeDasharray={target ? '5 4' : undefined}
                  markerEnd="url(#arrow)"
                >
                  {target && <animate attributeName="stroke-dashoffset" from="18" to="0" dur="0.8s" repeatCount="indefinite" />}
                </path>
              )
            })
          )}
        </svg>
        {run.steps.map((s, i) => {
          const p = pos.get(s.id)!
          const Icon = STEP_ICONS[s.icon]
          const active = s.status === 'running' || s.status === 'loading'
          return (
            <div
              key={s.id}
              className={cn(
                'absolute flex flex-col justify-between rounded-xl border bg-surface px-3 py-2.5 shadow-card transition-colors',
                active ? 'border-brand ring-4 ring-brand/10' : s.status === 'awaiting' ? 'border-warn' : s.status === 'done' ? 'border-brand/30' : 'border-line'
              )}
              style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
            >
              <div className="flex items-start gap-1.5" title={`${s.title} · ${agentById(s.agentId, agents)?.name ?? ''}`}>
                <Icon className="mt-px h-4 w-4 shrink-0 text-muted" />
                <span className="line-clamp-2 flex-1 text-[12px] font-semibold leading-tight">
                  {i + 1}. {s.short}
                </span>
                <StepStatusMark status={s.status} progress={s.progress} size={16} />
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="truncate rounded bg-surface-2 px-1.5 py-px">{modelLabel(s.modelId)}</span>
                {s.approval && <Hand className="h-3 w-3 text-warn" aria-label="Approval checkpoint" />}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TokenBudget({ run }: { run: Run }): JSX.Element {
  return (
    <Card>
      <CardHeader icon={Coins} title="Context & token budget" subtitle="Per-step budgets; older context is compressed past 90%" />
      <ul className="space-y-3 px-5 pb-5 pt-4">
        {run.steps.map((s) => {
          const pct = (s.tokens / s.tokenBudget) * 100
          return (
            <li key={s.id}>
              <div className="mb-1 flex justify-between text-[12.5px]">
                <span className={s.status === 'pending' ? 'text-muted' : ''}>{s.short}</span>
                <span className="tabular text-muted">
                  {s.tokens.toLocaleString()} / {(s.tokenBudget / 1000).toFixed(0)}k
                </span>
              </div>
              <Progress value={pct} tone={pct > 90 ? 'warn' : 'brand'} className="h-1.5" />
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function SchedulerSettings(): JSX.Element {
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.updateSettings)
  return (
    <Card>
      <CardHeader icon={ShieldCheck} title="Scheduling & safeguards" />
      <div className="space-y-5 px-5 pb-5 pt-4">
        <Field label="Residency policy" hint={{ workflow: 'Evicts the model whose next use in the plan is furthest away.', lru: 'Evicts the least recently used model.', static: 'Evicts models in a fixed order, ignoring the plan.' }[settings.residencyPolicy]}>
          <Segmented<ResidencyPolicy>
            size="sm"
            value={settings.residencyPolicy}
            onChange={(v) => update({ residencyPolicy: v })}
            options={[
              { id: 'workflow', label: 'Workflow-aware' },
              { id: 'lru', label: 'LRU' },
              { id: 'static', label: 'Static' }
            ]}
          />
        </Field>
        <Field label="Fallback when a model doesn't fit">
          <select value={settings.fallback} onChange={(e) => update({ fallback: e.target.value as typeof settings.fallback })} className={inputCls}>
            <option value="smaller-model">Route to the next-best smaller model</option>
            <option value="cpu-offload">Offload layers to CPU (slower)</option>
            <option value="stop">Stop and ask me</option>
          </select>
        </Field>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <div className="text-[13px] font-medium">Manual approval checkpoints</div>
            <div className="text-[12px] text-muted">Pause before steps that write or delete files</div>
          </div>
          <Toggle checked={settings.approvals} onChange={(v) => update({ approvals: v })} label="Manual approval checkpoints" />
        </div>
        <Field label={`Simulation speed — ${settings.simSpeed}×`} hint="Preview only: speeds up the simulated engine.">
          <input type="range" min={1} max={8} step={1} value={settings.simSpeed} onChange={(e) => update({ simSpeed: +e.target.value })} className="w-full" />
        </Field>
      </div>
    </Card>
  )
}
