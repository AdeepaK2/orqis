import { AlertTriangle, Cpu, Gauge, Layers, MemoryStick, MonitorCog, SlidersHorizontal, Thermometer, Zap } from 'lucide-react'
import { LineChart, StackedBar } from '@/components/charts'
import { Card, CardHeader, Field, Page, PageHeader } from '@/components/ui'
import { MODELS } from '@/data/mock'
import { useApp } from '@/store/app'
import { useResources } from '@/store/resources'
import { useRun, VRAM_OVERHEAD_GB } from '@/store/run'

export function ResourcesPage(): JSX.Element {
  const m = useResources()
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.updateSettings)
  const residency = useRun((s) => s.residency)
  const decisions = useRun((s) => s.decisions)
  const vramPct = (m.vram / settings.vramLimit) * 100
  const ramPct = (m.ram / settings.ramLimit) * 100
  const colors = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)']
  const segments = [
    { name: 'Runtime & KV cache', value: VRAM_OVERHEAD_GB + Math.max(0, m.vram - VRAM_OVERHEAD_GB - MODELS.filter((x) => residency[x.id] === 'loaded' || residency[x.id] === 'loading').reduce((s, x) => s + x.memGB, 0)), color: 'rgb(var(--faint))' },
    ...MODELS.map((x, i) => ({ name: x.name, value: residency[x.id] === 'loaded' || residency[x.id] === 'loading' ? x.memGB : 0, color: colors[i] })).filter((s) => s.value > 0)
  ]

  return (
    <Page>
      <PageHeader title="Resources" subtitle="Live hardware usage and the memory footprint of resident models." />
      {(vramPct > 92 || ramPct > 92) && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <AlertTriangle className="h-[18px] w-[18px] shrink-0" />
          <span>
            <strong className="font-semibold">Memory pressure.</strong> {vramPct > 92 ? `VRAM is at ${Math.round(vramPct)}% of your ${settings.vramLimit} GB limit.` : `RAM is at ${Math.round(ramPct)}% of your limit.`} Orqis will evict idle models before loading new ones.
          </span>
        </div>
      )}
      <div className="mb-5 grid grid-cols-4 gap-4">
        <Tile icon={MonitorCog} label="VRAM" value={`${m.vram.toFixed(1)} GB`} sub={`${Math.round(vramPct)}% of ${settings.vramLimit} GB limit`} />
        <Tile icon={MemoryStick} label="RAM" value={`${m.ram.toFixed(1)} GB`} sub={`${Math.round(ramPct)}% of ${settings.ramLimit} GB limit`} />
        <Tile icon={Zap} label="Inference speed" value={m.tokS ? `${m.tokS.toFixed(0)} tok/s` : 'Idle'} sub={`${Math.round(m.ttftMs)} ms to first token`} />
        <Tile icon={Thermometer} label="Temperature" value={`${Math.round(m.gpuTemp)}°C`} sub={`GPU · CPU ${Math.round(m.cpuTemp)}°C`} />
      </div>
      <div className="mb-5 grid grid-cols-2 gap-4">
        <ChartCard icon={Gauge} title="GPU utilisation" value={`${Math.round(m.gpu)}%`}>
          <LineChart label="GPU utilisation" values={m.history.gpu} max={100} unit="%" />
        </ChartCard>
        <ChartCard icon={Cpu} title="CPU utilisation" value={`${Math.round(m.cpu)}%`}>
          <LineChart label="CPU utilisation" values={m.history.cpu} max={100} unit="%" />
        </ChartCard>
        <ChartCard icon={MonitorCog} title="VRAM in use" value={`${m.vram.toFixed(1)} GB`}>
          <LineChart label="VRAM" values={m.history.vram} max={settings.vramLimit} unit=" GB" digits={1} />
        </ChartCard>
        <ChartCard icon={Zap} title="Inference speed" value={m.tokS ? `${m.tokS.toFixed(0)} tok/s` : 'Idle'}>
          <LineChart label="Tokens per second" values={m.history.tokS} max={100} unit=" tok/s" />
        </ChartCard>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Card className="col-span-2">
          <CardHeader icon={Layers} title="VRAM by model" subtitle={`${m.vram.toFixed(1)} of ${settings.vramLimit} GB`} />
          <div className="px-5 pb-5 pt-4">
            <StackedBar segments={segments} total={settings.vramLimit} />
          </div>
          <table className="w-full border-t border-line text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="px-5 py-2.5 font-medium">Model</th>
                <th className="px-5 py-2.5 text-right font-medium">Memory</th>
                <th className="px-5 py-2.5 text-right font-medium">Speed</th>
                <th className="px-5 py-2.5 text-right font-medium">First token</th>
                <th className="px-5 py-2.5 text-right font-medium">Load time</th>
                <th className="px-5 py-2.5 text-right font-medium">Switches</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {MODELS.map((x) => (
                <tr key={x.id} className="border-t border-line">
                  <td className="px-5 py-2.5">
                    {x.name} ({x.params})
                  </td>
                  <td className="px-5 py-2.5 text-right">{x.memGB} GB</td>
                  <td className="px-5 py-2.5 text-right">{x.tokS} tok/s</td>
                  <td className="px-5 py-2.5 text-right">{x.ttftMs} ms</td>
                  <td className="px-5 py-2.5 text-right">{x.loadSec}s</td>
                  <td className="px-5 py-2.5 text-right">{decisions.filter((d) => d.modelId === x.id && d.switchSec).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader icon={SlidersHorizontal} title="Memory limits" subtitle="Orqis never schedules beyond these budgets" />
          <div className="space-y-5 px-5 pb-5 pt-4">
            <Field label={`VRAM budget — ${settings.vramLimit} GB`}>
              <input type="range" min={4} max={24} step={1} value={settings.vramLimit} onChange={(e) => update({ vramLimit: +e.target.value })} className="w-full" />
            </Field>
            <Field label={`RAM budget — ${settings.ramLimit} GB`}>
              <input type="range" min={8} max={64} step={4} value={settings.ramLimit} onChange={(e) => update({ ramLimit: +e.target.value })} className="w-full" />
            </Field>
            <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[12px] text-muted">
              Detected: 8 GB VRAM GPU · 32 GB RAM · 8 cores / 16 threads. Temperature readings come from the GPU driver where it supports them.
            </p>
          </div>
        </Card>
      </div>
    </Page>
  )
}

function Tile({ icon: Icon, label, value, sub }: { icon: typeof Cpu; label: string; value: string; sub: string }): JSX.Element {
  return (
    <Card className="px-5 py-4">
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <Icon className="h-4 w-4" /> {label}
      </div>
      <div className="tabular mt-1.5 text-[24px] font-semibold tracking-[-0.02em]">{value}</div>
      <div className="text-[12px] text-muted">{sub}</div>
    </Card>
  )
}

function ChartCard({ icon, title, value, children }: { icon: typeof Cpu; title: string; value: string; children: React.ReactNode }): JSX.Element {
  return (
    <Card>
      <CardHeader icon={icon} title={title} action={<span className="tabular text-[14px] font-semibold">{value}</span>} />
      <div className="px-4 pb-3 pt-3">{children}</div>
    </Card>
  )
}
