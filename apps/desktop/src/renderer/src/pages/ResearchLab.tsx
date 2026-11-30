import { useEffect, useState } from 'react'
import { Beaker, Download, FileJson, FlaskConical, Play, Route, Table2 } from 'lucide-react'
import { ScatterChart, type ScatterSeries } from '@/components/charts'
import { Badge, Button, Card, CardHeader, Field, FieldGroup, Page, PageHeader, Progress, Segmented, inputCls } from '@/components/ui'
import { cn, downloadText } from '@/lib/util'
import { useApp } from '@/store/app'
import { useConnection } from '@/store/connection'
import { LiveResearchLabPage } from './LiveResearchLab'

const DATASETS = ['DataAnalysis-50 (50 tasks)', 'DocQA-mini (80 tasks)', 'CodeFix-30 (30 tasks)', 'Mixed workload (160 tasks)']

/** Three strategies → palette slots 1–3, the all-pairs-safe set. */
const ALGOS = [
  { id: 'static', name: 'Static routing', color: 'var(--series-1)', baseline: true },
  { id: 'lru', name: 'LRU residency', color: 'var(--series-2)', baseline: true },
  { id: 'orqis', name: 'Orqis adaptive', color: 'var(--series-3)', baseline: false }
]

const RESULTS = [
  { algo: 'Static routing', quality: 71.2, p50: 18.4, p95: 41.0, vram: 7.9, switches: 0, oom: 3 },
  { algo: 'LRU residency', quality: 78.6, p50: 14.1, p95: 33.2, vram: 7.4, switches: 41, oom: 0 },
  { algo: 'Orqis adaptive', quality: 83.9, p50: 10.7, p95: 22.5, vram: 7.1, switches: 17, oom: 0 }
]

const CATEGORIES = ['Extraction', 'Analysis', 'Charts', 'Review', 'Reports']
const SCATTER: ScatterSeries[] = ALGOS.map((a, ai) => ({
  name: a.name,
  color: a.color,
  points: CATEGORIES.map((c, ci) => ({
    label: c,
    x: +(6 + ci * 3.2 + (2 - ai) * 2.6 + ((ci * 7 + ai * 3) % 5) * 0.4).toFixed(1),
    y: +(66 + ai * 6.5 + ci * 1.8 + ((ci * 5 + ai) % 4)).toFixed(1)
  }))
}))

const TRACE = [
  { t: '00:00.0', kind: 'route', msg: 'task 12 · step 1 → Qwen3 1.7B (score 0.88)' },
  { t: '00:02.1', kind: 'memory', msg: 'VRAM 2.2 / 8.0 GB · Qwen3 1.7B resident' },
  { t: '00:02.2', kind: 'route', msg: 'task 12 · step 2 → Qwen3 8B (score 0.93)' },
  { t: '00:02.2', kind: 'memory', msg: 'evict Qwen3 4B (next use: step 4) · load Qwen3 8B 4.3s' },
  { t: '00:19.8', kind: 'route', msg: 'task 12 · step 3 → Qwen3 4B (score 0.91)' },
  { t: '00:19.8', kind: 'memory', msg: 'evict Qwen3 1.7B (not used again) · load Qwen3 4B 2.1s' },
  { t: '00:31.0', kind: 'route', msg: 'task 12 · step 4 → Qwen3 8B (resident, no switch)' }
]

function DemoResearchLabPage(): JSX.Element {
  const toast = useApp((s) => s.toast)
  const [dataset, setDataset] = useState(DATASETS[0])
  const [baselines, setBaselines] = useState<Record<string, boolean>>({ static: true, lru: true })
  const [repeats, setRepeats] = useState(3)
  const [seed, setSeed] = useState(42)
  const [progress, setProgress] = useState<number | null>(null)
  const [hasResults, setHasResults] = useState(true)
  const [view, setView] = useState<'chart' | 'table'>('chart')

  useEffect(() => {
    if (progress === null) return
    if (progress >= 100) {
      setProgress(null)
      setHasResults(true)
      toast('Experiment finished — results updated')
      return
    }
    const id = setTimeout(() => setProgress((p) => (p === null ? null : Math.min(100, p + 4 + Math.random() * 6))), 250)
    return () => clearTimeout(id)
  }, [progress, toast])

  const shown = RESULTS.filter((r) => {
    const a = ALGOS.find((x) => x.name === r.algo)!
    return !a.baseline || baselines[a.id]
  })
  const series = SCATTER.filter((s) => shown.some((r) => r.algo === s.name))
  const config = { dataset, baselines: Object.keys(baselines).filter((k) => baselines[k]), algorithm: 'orqis-adaptive', repeats, seed, hardware: '8GB-VRAM/32GB-RAM' }

  const exportCsv = (): void => {
    const head = 'algorithm,quality_pct,latency_p50_s,latency_p95_s,peak_vram_gb,model_switches,oom_events'
    const rows = shown.map((r) => [r.algo, r.quality, r.p50, r.p95, r.vram, r.switches, r.oom].join(','))
    downloadText('orqis-bench-results.csv', [head, ...rows].join('\n'), 'text/csv')
    toast('Exported CSV')
  }
  const exportJson = (): void => {
    downloadText('orqis-bench-results.json', JSON.stringify({ config, results: shown, trace: TRACE }, null, 2), 'application/json')
    toast('Exported JSON')
  }

  return (
    <Page>
      <PageHeader
        title="Research Lab"
        subtitle="Orqis Bench — compare orchestration strategies on repeatable workloads."
        actions={
          <>
            <Badge tone="blue">Phase 2 preview</Badge>
            <Button icon={Download} onClick={exportCsv} disabled={!hasResults}>
              CSV
            </Button>
            <Button icon={FileJson} onClick={exportJson} disabled={!hasResults}>
              JSON
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-3 gap-5">
        <Card>
          <CardHeader icon={Beaker} title="Experiment" />
          <div className="space-y-4 px-5 pb-5 pt-4">
            <Field label="Benchmark dataset">
              <select value={dataset} onChange={(e) => setDataset(e.target.value)} className={inputCls}>
                {DATASETS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </Field>
            <FieldGroup label="Baselines">
              <div className="space-y-1.5">
                {ALGOS.filter((a) => a.baseline).map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={!!baselines[a.id]} onChange={(e) => setBaselines({ ...baselines, [a.id]: e.target.checked })} className="accent-[rgb(var(--brand))]" />
                    {a.name}
                  </label>
                ))}
                <label className="flex items-center gap-2 text-[13px] text-muted">
                  <input type="checkbox" checked disabled /> Orqis adaptive (always included)
                </label>
              </div>
            </FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Repeats">
                <input type="number" min={1} max={10} value={repeats} onChange={(e) => setRepeats(+e.target.value)} className={inputCls} />
              </Field>
              <Field label="Seed">
                <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} className={inputCls} />
              </Field>
            </div>
            {progress !== null ? (
              <div>
                <div className="tabular mb-1.5 flex justify-between text-[12.5px] text-muted">
                  <span>Running {repeats}× on {dataset.split(' (')[0]}…</span>
                  <span>{Math.floor(progress)}%</span>
                </div>
                <Progress value={progress} />
              </div>
            ) : (
              <Button variant="primary" icon={Play} className="w-full" onClick={() => setProgress(0)}>
                Run experiment
              </Button>
            )}
            <p className="text-[11.5px] text-faint">Config hash {(seed * 2654435761 >>> 0).toString(16).slice(0, 8)} · hardware 8 GB VRAM / 32 GB RAM</p>
          </div>
        </Card>
        <Card className="col-span-2">
          <CardHeader
            icon={FlaskConical}
            title="Quality vs latency"
            subtitle="Each point is one task category (median of repeats). Up and to the left is better."
            action={
              <Segmented
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { id: 'chart', label: 'Chart' },
                  { id: 'table', label: 'Table', icon: Table2 }
                ]}
              />
            }
          />
          <div className={cn('px-5 pb-5 pt-4', progress !== null && 'opacity-50')}>
            {view === 'chart' ? (
              <ScatterChart series={series} xLabel="Median latency per task (s)" yLabel="Task success (%)" xUnit="s" yUnit="%" />
            ) : (
              <table className="tabular w-full text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th className="py-2 font-medium">Strategy</th>
                    {CATEGORIES.map((c) => (
                      <th key={c} className="py-2 text-right font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {series.map((s) => (
                    <tr key={s.name} className="border-b border-line last:border-0">
                      <td className="py-2">{s.name}</td>
                      {s.points.map((p) => (
                        <td key={p.label} className="py-2 text-right">
                          {p.y}% · {p.x}s
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
        <Card className="col-span-2">
          <CardHeader icon={Table2} title="Results" subtitle={dataset} />
          <table className="tabular mt-3 w-full text-[13px]">
            <thead>
              <tr className="whitespace-nowrap border-y border-line text-left text-[12px] text-muted">
                <th className="px-5 py-2.5 font-medium">Strategy</th>
                <th className="px-3 py-2.5 text-right font-medium">Quality</th>
                <th className="px-3 py-2.5 text-right font-medium">p50 latency</th>
                <th className="px-3 py-2.5 text-right font-medium">p95 latency</th>
                <th className="px-3 py-2.5 text-right font-medium">Peak VRAM</th>
                <th className="px-3 py-2.5 text-right font-medium">Switches</th>
                <th className="px-5 py-2.5 text-right font-medium">OOM</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const best = r.algo === 'Orqis adaptive'
                return (
                  <tr key={r.algo} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: ALGOS.find((a) => a.name === r.algo)!.color }} />
                        <span className={best ? 'font-semibold' : ''}>{r.algo}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{r.quality}%</td>
                    <td className="px-3 py-2.5 text-right">{r.p50}s</td>
                    <td className="px-3 py-2.5 text-right">{r.p95}s</td>
                    <td className="px-3 py-2.5 text-right">{r.vram} GB</td>
                    <td className="px-3 py-2.5 text-right">{r.switches}</td>
                    <td className={cn('px-5 py-2.5 text-right', r.oom > 0 && 'text-danger')}>{r.oom}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader icon={Route} title="Routing & memory trace" subtitle="Orqis adaptive · task 12" />
          <ol className="space-y-2 px-5 pb-5 pt-3 font-mono text-[11.5px]">
            {TRACE.map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="tabular shrink-0 text-faint">{e.t}</span>
                <span className={cn('mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full', e.kind === 'route' ? 'bg-info' : 'bg-warn')} />
                <span>{e.msg}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </Page>
  )
}

export function ResearchLabPage(): JSX.Element {
  const live = useConnection((s) => s.status === 'live')
  return live ? <LiveResearchLabPage /> : <DemoResearchLabPage />
}
