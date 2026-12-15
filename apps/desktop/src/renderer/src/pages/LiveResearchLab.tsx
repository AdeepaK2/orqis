import { useEffect, useMemo, useState } from 'react'
import {
  BatteryWarning,
  Beaker,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  FlaskConical,
  History as HistoryIcon,
  ListChecks,
  Play,
  Route,
  Scale,
  Square,
  Table2,
  Trash2,
  XCircle
} from 'lucide-react'
import { api, BACKEND_URL } from '@/api/client'
import { useWidth } from '@/components/charts'
import { Badge, Button, Card, CardHeader, Empty, Field, FieldGroup, Page, PageHeader, Progress, Segmented, inputCls } from '@/components/ui'
import { cn, downloadText } from '@/lib/util'
import { useApp } from '@/store/app'
import { useLab, type ConditionStats, type LabConfig, type LabRun, type LabTrial, type TraceEvent } from '@/store/lab'
import { useModels } from '@/store/models'

const fmtS = (s: number | null | undefined): string => (s == null ? '–' : s >= 100 ? `${s.toFixed(0)} s` : `${s.toFixed(1)} s`)
const pct = (x: number | null | undefined): string => (x == null ? '–' : `${Math.round(x * 100)}%`)
const when = (ts?: number | null): string =>
  ts ? new Date(ts * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–'

/** Short model label: "Qwen3 8B" → "8B". */
function useModelName(): (id: string | null | undefined) => string {
  const models = useModels((s) => s.models)
  return (id) => {
    if (!id) return '–'
    const name = models.find((m) => m.id === id)?.name ?? id
    return name.replace(/^Qwen3\s*/, '')
  }
}

export function LiveResearchLabPage(): JSX.Element {
  const run = useLab((s) => s.run)
  const runs = useLab((s) => s.runs)
  const toast = useApp((s) => s.toast)

  const download = async (kind: 'csv' | 'json'): Promise<void> => {
    if (!run) return
    try {
      const res = await fetch(`${BACKEND_URL}/api/experiments/runs/${encodeURIComponent(run.id)}/export.${kind}`)
      if (!res.ok) throw new Error(await res.text())
      downloadText(`${run.id}.${kind}`, await res.text(), kind === 'csv' ? 'text/csv' : 'application/json')
      toast(`Exported ${kind.toUpperCase()}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    }
  }

  return (
    <Page>
      <PageHeader
        title="Research Lab"
        subtitle="Orqis Bench: run benchmark experiments on this machine and compare orchestration strategies."
        actions={
          <>
            <Button icon={Download} onClick={() => void download('csv')} disabled={!run}>
              CSV
            </Button>
            <Button icon={FileJson} onClick={() => void download('json')} disabled={!run}>
              JSON
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <div className="grid grid-cols-2 items-start gap-5 xl:grid-cols-1">
          <NewExperiment />
          <RunsList />
        </div>
        <div className="min-w-0 space-y-5 xl:col-span-2">
          {run ? (
            <RunView run={run} />
          ) : (
            <Card>
              <Empty
                icon={FlaskConical}
                title={runs.length ? 'Pick a run' : 'No experiments yet'}
                hint="Start one on the left. Every task runs as a real multi-agent workflow under each strategy and is scored automatically."
              />
            </Card>
          )}
        </div>
      </div>
    </Page>
  )
}

// ---- new experiment ------------------------------------------------------------------------------
function NewExperiment(): JSX.Element {
  const configs = useLab((s) => s.configs)
  const suites = useLab((s) => s.suites)
  const status = useLab((s) => s.status)
  const start = useLab((s) => s.start)
  const usable = configs.filter((c) => !c.error)
  const [file, setFile] = useState('')
  const config = usable.find((c) => c.file === file) ?? usable[0]
  const [conds, setConds] = useState<string[]>([])
  const [suiteSel, setSuiteSel] = useState<string[]>([])
  const [limit, setLimit] = useState(0)
  const [repeats, setRepeats] = useState(1)
  const [seed, setSeed] = useState(0)
  const [allowBattery, setAllowBattery] = useState(false)
  const [preview, setPreview] = useState<{ trials: number; estimate_min: number; hash: string } | null>(null)

  // Reset the form to the chosen config's defaults, only when a different experiment is picked (not on every refresh).
  useEffect(() => {
    if (!config) return
    setConds(config.conditions.map((c) => c.name))
    setSuiteSel(config.suites)
    setLimit(config.limit ?? 0)
    setRepeats(config.repeats)
    setSeed(config.seed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.file, config?.hash])

  const body = config ? { config: config.file, conditions: conds, suites: suiteSel, limit, repeats, seed } : null
  const key = JSON.stringify(body)
  useEffect(() => {
    if (!body || !conds.length || !suiteSel.length) return setPreview(null)
    const t = setTimeout(() => {
      api<{ trials: number; estimate_min: number; hash: string }>('/api/experiments/preview', { method: 'POST', body: key })
        .then(setPreview)
        .catch(() => setPreview(null))
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const toggle = (list: string[], set: (v: string[]) => void, id: string): void => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const onBattery = status?.power.on_battery ?? false

  if (status?.active) return <RunningCard />

  return (
    <Card>
      <CardHeader icon={Beaker} title="New experiment" />
      {!config ? (
        <p className="px-5 pb-5 pt-3 text-[12.5px] text-muted">No experiment configs found in experiments/ablation.</p>
      ) : (
        <div className="space-y-4 px-5 pb-5 pt-4">
          <Field label="Experiment" hint={config.description}>
            <select value={config.file} onChange={(e) => setFile(e.target.value)} className={inputCls}>
              {usable.map((c) => (
                <option key={c.file} value={c.file}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <FieldGroup label="Strategies">
            <div className="space-y-1.5">
              {config.conditions.map((c, i) => (
                <label key={c.name} className="flex items-start gap-2 text-[13px]">
                  <input type="checkbox" checked={conds.includes(c.name)} onChange={() => toggle(conds, setConds, c.name)} className="mt-0.5 accent-[rgb(var(--brand))]" />
                  <span className="min-w-0">
                    <span className="font-medium">{c.name}</span>
                    {i === 0 && <span className="text-muted"> · baseline</span>}
                    <span className="block text-[11.5px] text-muted">{describe(c)}</span>
                  </span>
                </label>
              ))}
            </div>
          </FieldGroup>
          <FieldGroup label="Task suites">
            <div className="space-y-1.5">
              {Object.entries(suites).map(([name, tasks]) => (
                <label key={name} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={suiteSel.includes(name)} onChange={() => toggle(suiteSel, setSuiteSel, name)} className="accent-[rgb(var(--brand))]" />
                  {name.replace(/_/g, ' ')} <span className="text-muted">({tasks.length} tasks)</span>
                </label>
              ))}
            </div>
          </FieldGroup>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Tasks / suite">
              <select value={limit} onChange={(e) => setLimit(+e.target.value)} className={inputCls}>
                <option value={0}>All</option>
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Repeats">
              <input type="number" min={1} max={20} value={repeats} onChange={(e) => setRepeats(Math.max(1, Math.min(20, +e.target.value || 1)))} className={inputCls} />
            </Field>
            <Field label="Seed">
              <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value || 0)} className={inputCls} />
            </Field>
          </div>
          {onBattery && (
            <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[12px]">
              <div className="flex items-center gap-1.5 font-medium">
                <BatteryWarning className="h-4 w-4 text-warn" /> On battery
              </div>
              <p className="mt-0.5 text-muted">The GPU is power-limited: model loads take several times longer, so latencies won't match runs on mains power.</p>
              <label className="mt-1.5 flex items-center gap-2">
                <input type="checkbox" checked={allowBattery} onChange={(e) => setAllowBattery(e.target.checked)} className="accent-[rgb(var(--brand))]" />
                Run anyway (trials are marked)
              </label>
            </div>
          )}
          <Button
            variant="primary"
            icon={Play}
            className="w-full"
            disabled={!body || !conds.length || !suiteSel.length || (onBattery && !allowBattery)}
            onClick={() => body && void start({ ...body, allow_battery: allowBattery })}
          >
            Run {preview ? `${preview.trials} trial${preview.trials === 1 ? '' : 's'}` : 'experiment'}
          </Button>
          <p className="text-[11.5px] text-faint">
            {preview ? `About ${preview.estimate_min < 1 ? '<1' : Math.round(preview.estimate_min)} min · config hash ${preview.hash}` : 'Pick at least one strategy and suite.'}{' '}
            Chat and agent tasks wait while it runs.
          </p>
        </div>
      )}
    </Card>
  )
}

function describe(c: LabConfig['conditions'][number]): string {
  if (c.force_model) return `every agent on ${c.force_model === 'reasoning' ? 'Qwen3 8B' : c.force_model === 'coding' ? 'Qwen3 4B' : c.force_model}`
  const labels: Record<string, string> = {
    adaptive: 'lookahead routing',
    greedy: 'greedy routing (current step only)',
    static: "each agent's own model"
  }
  const router = labels[c.router] ?? c.router
  const policy = { lru: 'LRU', workflow: 'workflow-aware', static: 'one model at a time' }[c.residency_policy] ?? c.residency_policy
  return `${router}, ${policy} residency${c.preload ? ', preload' : ''}`
}

function RunningCard(): JSX.Element {
  const status = useLab((s) => s.status)!
  const stop = useLab((s) => s.stop)
  const [now, setNow] = useState(Date.now() / 1000)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(id)
  }, [])
  const done = status.done ?? 0
  const total = status.total ?? 0
  const elapsed = now - (status.started_at ?? now)
  const eta = done ? (elapsed / done) * (total - done) : null
  return (
    <Card>
      <CardHeader icon={Beaker} title={`Running ${status.name ?? 'experiment'}`} action={<Badge tone="green">Live</Badge>} />
      <div className="space-y-3 px-5 pb-5 pt-4">
        <div>
          <div className="tabular mb-1.5 flex justify-between text-[12.5px] text-muted">
            <span>
              {done} / {total} trials · {status.passed ?? 0} passed
            </span>
            <span>{total ? Math.floor((done / total) * 100) : 0}%</span>
          </div>
          <Progress value={total ? (done / total) * 100 : 0} />
        </div>
        <div className="rounded-lg bg-surface-2 px-3 py-2 text-[12px]">
          {status.current ? (
            <>
              <div className="text-muted">Now running</div>
              <div className="font-medium">
                {status.current.task} · {status.current.condition}
              </div>
              <div className="text-muted">repeat {status.current.repeat}</div>
            </>
          ) : (
            <span className="text-muted">Preparing the next trial…</span>
          )}
        </div>
        <div className="tabular flex justify-between text-[12px] text-muted">
          <span>Elapsed {Math.floor(elapsed / 60)}m {Math.floor(elapsed % 60)}s</span>
          <span>{eta != null ? `~${Math.max(1, Math.round(eta / 60))} min left` : 'estimating…'}</span>
        </div>
        <Button icon={Square} className="w-full" onClick={() => void stop()}>
          Stop (keeps finished trials)
        </Button>
        <p className="text-[11.5px] text-faint">Chat, agent tasks and manual model loads are paused until it finishes.</p>
      </div>
    </Card>
  )
}

// ---- past runs ---------------------------------------------------------------------------------------
function RunsList(): JSX.Element {
  const runs = useLab((s) => s.runs)
  const selected = useLab((s) => s.selected)
  const select = useLab((s) => s.select)
  const remove = useLab((s) => s.remove)
  return (
    <Card>
      <CardHeader icon={HistoryIcon} title="Runs" subtitle="experiments/results" />
      {runs.length === 0 ? (
        <p className="px-5 pb-5 pt-3 text-[12.5px] text-muted">Finished and running experiments appear here.</p>
      ) : (
        <ul className="max-h-[420px] overflow-y-auto px-2 pb-2 pt-2">
          {runs.map((r) => (
            <li key={r.id} className="group relative">
              <button
                onClick={() => void select(r.id)}
                className={cn('w-full rounded-lg px-3 py-2 text-left', selected === r.id ? 'bg-brand-soft/70' : 'hover:bg-surface-2')}
              >
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="truncate font-medium">{r.name}</span>
                  {r.running ? <Badge tone="green">Running</Badge> : !r.finished && <Badge tone="gray">Stopped</Badge>}
                  {r.on_battery && <BatteryWarning className="h-3.5 w-3.5 shrink-0 text-warn" aria-label="Ran on battery" />}
                </div>
                <div className="tabular text-[11.5px] text-muted">
                  {when(r.started_at)} · {r.trials_done}/{r.trials_planned} trials
                </div>
              </button>
              {!r.running && (
                <button
                  onClick={() => void remove(r.id)}
                  className="absolute right-2 top-2 rounded p-1 text-muted opacity-0 hover:bg-surface-2 hover:text-ink group-hover:opacity-100"
                  title="Delete this run"
                  aria-label={`Delete run ${r.id}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// ---- one run -------------------------------------------------------------------------------------------
function RunView({ run }: { run: LabRun }): JSX.Element {
  const m = run.meta
  const names = m.config.conditions.map((c) => c.name)
  const stats = run.summary?.conditions ?? {}
  const battery = run.trials.some((t) => t.on_battery)
  return (
    <>
      <Card className="px-5 py-4">
        <div className="flex items-center gap-2">
          <h2 className="text-[16px] font-semibold">{m.name}</h2>
          {run.running ? <Badge tone="green">Running</Badge> : m.finished ? <Badge tone="gray">Finished</Badge> : <Badge tone="amber">Stopped early</Badge>}
          <span className="tabular ml-auto text-[12px] text-muted">
            {m.trials_done} / {m.trials_planned} trials · {when(m.started_at)}
          </span>
        </div>
        {m.description && <p className="mt-1 text-[12.5px] text-muted">{m.description}</p>}
        <p className="mt-2 text-[11.5px] text-faint">
          {m.hardware.gpu} ({m.hardware.vram_gb} GB, budget {m.hardware.vram_budget_gb} GB) · {m.runtime} · {Object.values(m.models).map((x) => x.name).join(', ')} ·{' '}
          {m.tasks.length} task{m.tasks.length === 1 ? '' : 's'} × {m.config.repeats} repeat{m.config.repeats === 1 ? '' : 's'} · seed {m.config.seed} · config {m.config_hash} · tasks {m.tasks_hash}
          {m.git_commit ? ` · commit ${m.git_commit}${m.git_dirty ? ' (dirty)' : ''}` : ''}
        </p>
        {battery && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-warn">
            <BatteryWarning className="h-4 w-4" /> Some trials ran on battery; their latencies aren't comparable with runs on mains power.
          </p>
        )}
      </Card>
      {!run.summary ? (
        <Card className="p-6 text-center text-[13px] text-muted">No finished trials yet.</Card>
      ) : (
        <>
          <ResultsTable names={names} stats={stats} />
          <ConditionChart names={names} stats={stats} />
          {run.summary.comparisons.length > 0 && <Comparisons run={run} />}
          <SuiteTable names={names} stats={stats} />
          <Trials run={run} />
        </>
      )}
    </>
  )
}

function ResultsTable({ names, stats }: { names: string[]; stats: Record<string, ConditionStats> }): JSX.Element {
  const shown = names.filter((n) => stats[n])
  const best = shown.length > 1 ? Math.max(...shown.map((n) => stats[n].success_rate)) : null
  const fastest = shown.length > 1 ? Math.min(...shown.map((n) => stats[n].latency_p50_s ?? Infinity)) : null
  return (
    <Card>
      <CardHeader icon={Table2} title="Results" subtitle="Per strategy. Latency counts completed trials; success needs every check to pass." />
      <div className="overflow-x-auto">
        <table className="tabular mt-3 w-full text-[12.5px]">
          <thead>
            <tr className="whitespace-nowrap border-y border-line text-left text-[11.5px] text-muted">
              <th className="px-5 py-2 font-medium">Strategy</th>
              <th className="px-2 py-2 text-right font-medium">Success</th>
              <th className="px-2 py-2 text-right font-medium">95% CI</th>
              <th className="px-2 py-2 text-right font-medium">p50</th>
              <th className="px-2 py-2 text-right font-medium">p95</th>
              <th className="px-2 py-2 text-right font-medium">Switches</th>
              <th className="px-2 py-2 text-right font-medium">Loading</th>
              <th className="px-2 py-2 text-right font-medium">Peak VRAM</th>
              <th className="px-5 py-2 text-right font-medium">OOM</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((n, i) => {
              const s = stats[n]
              return (
                <tr key={n} className="whitespace-nowrap border-b border-line last:border-0">
                  <td className="px-5 py-2">
                    <span className="font-medium">{n}</span>
                    {i === 0 && shown.length > 1 && <span className="text-muted"> · baseline</span>}
                  </td>
                  <td className={cn('px-2 py-2 text-right', best != null && s.success_rate === best && 'font-semibold')}>
                    {s.successes}/{s.trials} ({pct(s.success_rate)})
                  </td>
                  <td className="px-2 py-2 text-right text-muted">
                    {pct(s.success_ci95[0])}–{pct(s.success_ci95[1])}
                  </td>
                  <td className={cn('px-2 py-2 text-right', fastest != null && s.latency_p50_s === fastest && 'font-semibold')}>{fmtS(s.latency_p50_s)}</td>
                  <td className="px-2 py-2 text-right">{fmtS(s.latency_p95_s)}</td>
                  <td className="px-2 py-2 text-right">{s.switches_mean ?? '–'}</td>
                  <td className="px-2 py-2 text-right">{fmtS(s.load_s_mean)}</td>
                  <td className="px-2 py-2 text-right">{s.peak_vram_gb != null ? `${s.peak_vram_gb} GB` : '–'}</td>
                  <td className={cn('px-5 py-2 text-right', s.oom_events > 0 && 'text-danger')}>{s.oom_events}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Two aligned panels, one row per strategy: success rate with its 95% interval, and latency p50 → p95.
 *  One hue throughout; strategies are identified by their row labels, not by colour. */
function ConditionChart({ names, stats }: { names: string[]; stats: Record<string, ConditionStats> }): JSX.Element {
  const shown = names.filter((n) => stats[n])
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<string | null>(null)
  const ROW = 34
  const LABEL = 150
  const GAP = 28
  const panel = Math.max(120, (width - LABEL - GAP - 24) / 2)
  const maxLat = Math.max(1, ...shown.map((n) => stats[n].latency_p95_s ?? stats[n].latency_p50_s ?? 0))
  const niceMax = Math.ceil(maxLat / 10) * 10
  const xS = (v: number): number => LABEL + v * panel
  const xL = (v: number): number => LABEL + panel + GAP + (v / niceMax) * panel
  const height = shown.length * ROW + 34
  const ticksS = [0, 0.25, 0.5, 0.75, 1]
  const ticksL = [0, niceMax / 2, niceMax]
  const h = hover ? stats[hover] : null
  return (
    <Card>
      <CardHeader icon={FlaskConical} title="Success and latency" subtitle="Bars: success rate with 95% interval · dots: median latency, line to p95" />
      <div ref={ref} className="relative px-5 pb-4 pt-3">
        {width > 0 && (
          <svg width={width - 40} height={height} role="img" aria-label="Success rate and latency per strategy">
            {/* panel headings and grid */}
            <text x={LABEL} y={12} className="fill-current text-[11px] text-muted">Success rate</text>
            <text x={LABEL + panel + GAP} y={12} className="fill-current text-[11px] text-muted">Latency (s)</text>
            {ticksS.map((t) => (
              <g key={`s${t}`}>
                <line x1={xS(t)} x2={xS(t)} y1={20} y2={height - 14} stroke="var(--grid)" />
                <text x={xS(t)} y={height - 2} textAnchor="middle" className="fill-current text-[10.5px] text-faint">{`${t * 100}%`}</text>
              </g>
            ))}
            {ticksL.map((t) => (
              <g key={`l${t}`}>
                <line x1={xL(t)} x2={xL(t)} y1={20} y2={height - 14} stroke="var(--grid)" />
                <text x={xL(t)} y={height - 2} textAnchor="middle" className="fill-current text-[10.5px] text-faint">{t}</text>
              </g>
            ))}
            {shown.map((n, i) => {
              const s = stats[n]
              const y = 24 + i * ROW
              const cy = y + ROW / 2 - 4
              const active = hover === n
              return (
                <g key={n} onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)} className="cursor-default">
                  <rect x={0} y={y} width={width - 40} height={ROW - 4} fill={active ? 'rgb(var(--surface-2))' : 'transparent'} rx={6} />
                  <text x={8} y={cy + 4} className={cn('fill-current text-[12px]', i === 0 ? 'text-muted' : 'text-ink')}>
                    {n.length > 20 ? `${n.slice(0, 19)}…` : n}
                  </text>
                  {/* success bar + CI whisker */}
                  <rect x={xS(0)} y={cy - 5} width={Math.max(2, s.success_rate * panel)} height={10} rx={3} fill="rgb(var(--brand))" opacity={0.85} />
                  <line x1={xS(s.success_ci95[0])} x2={xS(s.success_ci95[1])} y1={cy} y2={cy} stroke="rgb(var(--text))" strokeWidth={1.5} opacity={0.55} />
                  <line x1={xS(s.success_ci95[0])} x2={xS(s.success_ci95[0])} y1={cy - 4} y2={cy + 4} stroke="rgb(var(--text))" strokeWidth={1.5} opacity={0.55} />
                  <line x1={xS(s.success_ci95[1])} x2={xS(s.success_ci95[1])} y1={cy - 4} y2={cy + 4} stroke="rgb(var(--text))" strokeWidth={1.5} opacity={0.55} />
                  {/* latency p50 → p95 */}
                  {s.latency_p50_s != null && (
                    <>
                      {s.latency_p95_s != null && (
                        <line x1={xL(s.latency_p50_s)} x2={xL(s.latency_p95_s)} y1={cy} y2={cy} stroke="rgb(var(--brand))" strokeWidth={2} opacity={0.5} />
                      )}
                      <circle cx={xL(s.latency_p50_s)} cy={cy} r={5} fill="rgb(var(--brand))" stroke="rgb(var(--surface))" strokeWidth={2} />
                    </>
                  )}
                </g>
              )
            })}
          </svg>
        )}
        {h && hover && (
          <div className="pointer-events-none absolute right-6 top-2 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] shadow-card">
            <div className="font-medium">{hover}</div>
            <div className="tabular text-muted">
              Success {h.successes}/{h.trials} ({pct(h.success_rate)}, CI {pct(h.success_ci95[0])}–{pct(h.success_ci95[1])})
            </div>
            <div className="tabular text-muted">
              Latency p50 {fmtS(h.latency_p50_s)} · p95 {fmtS(h.latency_p95_s)}
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

function Comparisons({ run }: { run: LabRun }): JSX.Element {
  const cmps = run.summary!.comparisons
  return (
    <Card>
      <CardHeader icon={Scale} title={`Paired with ${cmps[0].baseline}`} subtitle="Same task and repeat, so task difficulty cancels out" />
      <div className="overflow-x-auto">
        <table className="tabular mt-3 w-full text-[12.5px]">
          <thead>
            <tr className="whitespace-nowrap border-y border-line text-left text-[11.5px] text-muted">
              <th className="px-5 py-2 font-medium">Strategy</th>
              <th className="px-2 py-2 text-right font-medium">Pairs</th>
              <th className="px-2 py-2 text-right font-medium">Median Δ latency</th>
              <th className="px-2 py-2 text-right font-medium">Faster / slower</th>
              <th className="px-2 py-2 text-right font-medium">Δ switches</th>
              <th className="px-5 py-2 text-right font-medium">Solved only here / only baseline</th>
            </tr>
          </thead>
          <tbody>
            {cmps.map((c) => (
              <tr key={c.condition} className="whitespace-nowrap border-b border-line last:border-0">
                <td className="px-5 py-2 font-medium">{c.condition}</td>
                <td className="px-2 py-2 text-right">{c.pairs}</td>
                <td className={cn('px-2 py-2 text-right', (c.latency_delta_median_s ?? 0) < 0 && 'font-semibold')}>
                  {c.latency_delta_median_s == null ? '–' : `${c.latency_delta_median_s > 0 ? '+' : ''}${c.latency_delta_median_s.toFixed(1)} s`}
                  {c.latency_ratio_median != null && <span className="text-muted"> ({Math.round((c.latency_ratio_median - 1) * 100)}%)</span>}
                </td>
                <td className="px-2 py-2 text-right">
                  {c.faster} / {c.slower}
                </td>
                <td className="px-2 py-2 text-right">{c.switches_delta_mean == null ? '–' : `${c.switches_delta_mean > 0 ? '+' : ''}${c.switches_delta_mean}`}</td>
                <td className="px-5 py-2 text-right">
                  {c.success_only_condition} / {c.success_only_baseline}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 pb-4 pt-2 text-[11.5px] text-faint">Negative Δ means faster than the baseline. With few pairs, treat differences of a few seconds as noise.</p>
    </Card>
  )
}

function SuiteTable({ names, stats }: { names: string[]; stats: Record<string, ConditionStats> }): JSX.Element | null {
  const suites = [...new Set(names.flatMap((n) => Object.keys(stats[n]?.by_suite ?? {})))].sort()
  if (suites.length < 2) return null
  return (
    <Card>
      <CardHeader icon={ListChecks} title="Success by suite" />
      <div className="overflow-x-auto">
        <table className="tabular mt-3 w-full text-[12.5px]">
          <thead>
            <tr className="whitespace-nowrap border-y border-line text-left text-[11.5px] text-muted">
              <th className="px-5 py-2 font-medium">Strategy</th>
              {suites.map((s) => (
                <th key={s} className="px-3 py-2 text-right font-medium last:pr-5">
                  {s.replace(/_/g, ' ')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names
              .filter((n) => stats[n])
              .map((n) => (
                <tr key={n} className="border-b border-line last:border-0">
                  <td className="px-5 py-2 font-medium">{n}</td>
                  {suites.map((s) => {
                    const v = stats[n].by_suite[s]
                    return (
                      <td key={s} className="px-3 py-2 text-right last:pr-5">
                        {v ? `${pct(v.success_rate)} of ${v.trials}` : '–'}
                      </td>
                    )
                  })}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// ---- trials and traces -----------------------------------------------------------------------------------
function Trials({ run }: { run: LabRun }): JSX.Element {
  const trialId = useLab((s) => s.trialId)
  const openTrial = useLab((s) => s.openTrial)
  const name = useModelName()
  const [filter, setFilter] = useState<'all' | 'failed'>('all')
  const [cond, setCond] = useState('')
  const rows = useMemo(
    () => run.trials.filter((t) => (filter === 'all' || !t.success) && (!cond || t.condition === cond)),
    [run.trials, filter, cond]
  )
  return (
    <Card>
      <CardHeader
        icon={Route}
        title="Trials"
        subtitle="Click a trial for its checks and routing trace"
        action={
          <div className="flex items-center gap-2">
            <select value={cond} onChange={(e) => setCond(e.target.value)} className={cn(inputCls, 'h-8 w-auto py-0 text-[12px]')} aria-label="Filter by strategy">
              <option value="">All strategies</option>
              {run.meta.config.conditions.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { id: 'all', label: 'All' },
                { id: 'failed', label: 'Failed' }
              ]}
            />
          </div>
        }
      />
      <div className="mt-3 max-h-[440px] overflow-y-auto">
        <table className="tabular w-full text-[12.5px]">
          <thead className="sticky top-0 bg-surface">
            <tr className="whitespace-nowrap border-y border-line text-left text-[11.5px] text-muted">
              <th className="w-8 px-5 py-2" />
              <th className="px-2 py-2 font-medium">Task</th>
              <th className="px-2 py-2 font-medium">Strategy</th>
              <th className="px-2 py-2 text-right font-medium">Rep</th>
              <th className="px-2 py-2 text-right font-medium">Latency</th>
              <th className="px-2 py-2 text-right font-medium">Switches</th>
              <th className="px-5 py-2 font-medium">Models</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr
                key={t.id}
                onClick={() => void openTrial(trialId === t.id ? null : t.id)}
                className={cn('cursor-pointer whitespace-nowrap border-b border-line last:border-0', trialId === t.id ? 'bg-brand-soft/50' : 'hover:bg-surface-2/60')}
              >
                <td className="px-5 py-2">
                  {t.success ? <CheckCircle2 className="h-4 w-4 text-brand" aria-label="passed" /> : <XCircle className="h-4 w-4 text-danger" aria-label="failed" />}
                </td>
                <td className="px-2 py-2">{t.task}</td>
                <td className="px-2 py-2 text-muted">{t.condition}</td>
                <td className="px-2 py-2 text-right">{t.repeat}</td>
                <td className="px-2 py-2 text-right">{t.status === 'timeout' ? 'timeout' : fmtS(t.latency_s)}</td>
                <td className="px-2 py-2 text-right">{t.switches}</td>
                <td className="max-w-[220px] truncate px-5 py-2 text-muted">{t.step_models.map(name).join(' → ') || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-5 py-4 text-[12.5px] text-muted">No trials match.</p>}
      </div>
      {trialId && <TrialDetail trial={run.trials.find((t) => t.id === trialId)} />}
    </Card>
  )
}

function TrialDetail({ trial }: { trial?: LabTrial }): JSX.Element | null {
  const trace = useLab((s) => s.trace)
  const [showFinal, setShowFinal] = useState(false)
  if (!trial) return null
  return (
    <div className="space-y-3 border-t border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-semibold">{trial.task}</span>
        <span className="text-muted">
          · {trial.condition} · repeat {trial.repeat} · {trial.steps} steps · {trial.tokens.toLocaleString()} tokens · {trial.tool_calls} tool calls
        </span>
        {trial.on_battery && <Badge tone="amber">On battery</Badge>}
      </div>
      <ul className="space-y-1 text-[12.5px]">
        {trial.checks.map((c, i) => (
          <li key={i} className="flex items-start gap-2">
            {c.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />}
            <span>
              <span className="font-medium">{c.type}</span> <span className="text-muted">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {trial.error && <p className="text-[12.5px] text-danger">{trial.error}</p>}
      <button onClick={() => setShowFinal(!showFinal)} className="flex items-center gap-1 text-[12.5px] font-medium text-muted hover:text-ink">
        {showFinal ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Final answer
      </button>
      {showFinal && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-surface-2/50 p-3 text-[12px]">{trial.final || '(empty)'}</pre>}
      <TraceList events={trace} />
    </div>
  )
}

function TraceList({ events }: { events: TraceEvent[] }): JSX.Element {
  const name = useModelName()
  const lines = events.flatMap((e): { t: number; kind: 'route' | 'memory' | 'log' | 'warn'; msg: string }[] => {
    const d = e.data
    switch (e.type) {
      case 'route.decided': {
        const evicted = (d.evicted as { model_id: string; why: string }[]) ?? []
        const sw = d.switch_s as number | null
        return [
          {
            t: e.t,
            kind: 'route',
            msg: `${d.step} → ${name(d.model_id as string)}${sw ? ` (loaded in ${sw}s)` : d.preloaded ? ' (preloaded)' : ''}: ${d.reason}`
          },
          ...evicted.map((x) => ({ t: e.t, kind: 'memory' as const, msg: `evicted ${name(x.model_id)}: ${x.why}` }))
        ]
      }
      // Loads and planned evictions are already on the routing line; only the runtime's own evictions add information.
      case 'model.evicted':
        return [{ t: e.t, kind: 'warn', msg: `${name(d.id as string)} evicted by the runtime: ${d.reason}` }]
      case 'run.log':
        return d.level === 'route' || d.source === 'Residency' || d.source === 'Router'
          ? []
          : [{ t: e.t, kind: d.level === 'warn' || d.level === 'error' ? 'warn' : 'log', msg: `${d.source}: ${d.msg}` }]
      default:
        return []
    }
  })
  const fmtT = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-faint">Routing & memory trace</div>
      {lines.length === 0 ? (
        <p className="text-[12px] text-muted">Loading…</p>
      ) : (
        <ol className="max-h-72 space-y-1.5 overflow-y-auto font-mono text-[11.5px]">
          {lines.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="tabular w-12 shrink-0 text-faint">{fmtT(l.t)}</span>
              <span
                className={cn(
                  'mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full',
                  l.kind === 'route' ? 'bg-info' : l.kind === 'memory' ? 'bg-brand' : l.kind === 'warn' ? 'bg-warn' : 'bg-line'
                )}
              />
              <span className={l.kind === 'log' ? 'text-muted' : ''}>{l.msg}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
