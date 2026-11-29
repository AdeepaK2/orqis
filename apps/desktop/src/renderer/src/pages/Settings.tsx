import { useState } from 'react'
import { Cpu, Info, Laptop, Moon, Paintbrush, Server, Shield, Sun } from 'lucide-react'
import { Button, Card, Field, Page, PageHeader, Segmented, Toggle, inputCls } from '@/components/ui'
import { Logo } from '@/components/Sidebar'
import { cn } from '@/lib/util'
import { useApp, type Settings, type ThemePref } from '@/store/app'

const SECTIONS = [
  { id: 'hardware', label: 'Hardware budgets', icon: Cpu },
  { id: 'engine', label: 'Inference engine', icon: Server },
  { id: 'appearance', label: 'Appearance', icon: Paintbrush },
  { id: 'privacy', label: 'Privacy', icon: Shield },
  { id: 'about', label: 'About', icon: Info }
] as const

type SectionId = (typeof SECTIONS)[number]['id']

export function SettingsPage(): JSX.Element {
  const [section, setSection] = useState<SectionId>('hardware')
  return (
    <Page className="max-w-[1080px]">
      <PageHeader title="Settings" />
      <div className="grid grid-cols-[220px_1fr] gap-6">
        <nav className="space-y-0.5">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={cn('flex h-9 w-full items-center gap-2.5 rounded-xl px-3 text-[13.5px]', section === s.id ? 'bg-surface font-medium shadow-card' : 'text-muted hover:text-ink')}
            >
              <s.icon className="h-4 w-4" /> {s.label}
            </button>
          ))}
        </nav>
        <Card className="p-6">
          {section === 'hardware' && <Hardware />}
          {section === 'engine' && <Engine />}
          {section === 'appearance' && <Appearance />}
          {section === 'privacy' && <Privacy />}
          {section === 'about' && <About />}
        </Card>
      </div>
    </Page>
  )
}

function useSettings(): [Settings, (p: Partial<Settings>) => void] {
  return [useApp((s) => s.settings), useApp((s) => s.updateSettings)]
}

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <h2 className="text-[16px] font-semibold">{title}</h2>
      {desc && <p className="mt-0.5 text-[12.5px] text-muted">{desc}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </div>
  )
}

function ToggleRow({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void }): JSX.Element {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1">
        <div className="text-[13.5px] font-medium">{title}</div>
        <div className="text-[12.5px] text-muted">{hint}</div>
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} />
    </div>
  )
}

function Hardware(): JSX.Element {
  const [s, update] = useSettings()
  return (
    <Section title="Hardware budgets" desc="Orqis schedules models and context so it never goes over these limits.">
      <div className="grid grid-cols-2 gap-6">
        <Field label={`VRAM budget — ${s.vramLimit} GB`} hint="Detected 8 GB on GPU 0">
          <input type="range" min={4} max={24} value={s.vramLimit} onChange={(e) => update({ vramLimit: +e.target.value })} className="w-full" />
        </Field>
        <Field label={`RAM budget — ${s.ramLimit} GB`} hint="Detected 32 GB">
          <input type="range" min={8} max={64} step={4} value={s.ramLimit} onChange={(e) => update({ ramLimit: +e.target.value })} className="w-full" />
        </Field>
        <Field label={`CPU threads — ${s.threads}`} hint="8 cores / 16 threads available">
          <input type="range" min={1} max={16} value={s.threads} onChange={(e) => update({ threads: +e.target.value })} className="w-full" />
        </Field>
        <Field label={`Default context budget — ${s.contextBudget.toLocaleString()} tokens`}>
          <input type="range" min={4000} max={32000} step={1000} value={s.contextBudget} onChange={(e) => update({ contextBudget: +e.target.value })} className="w-full" />
        </Field>
      </div>
    </Section>
  )
}

function Engine(): JSX.Element {
  const [s, update] = useSettings()
  const toast = useApp((x) => x.toast)
  return (
    <Section title="Inference engine" desc="Orqis runs models with a bundled llama.cpp server.">
      <Field label="Engine binary">
        <div className="flex gap-2">
          <input value={s.enginePath} onChange={(e) => update({ enginePath: e.target.value })} className={cn(inputCls, 'font-mono text-[12.5px]')} />
          <Button onClick={() => toast('llama.cpp b4120 · CUDA 12.4 · OK')}>Test</Button>
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-6">
        <Field label={`GPU layers — ${s.gpuLayers === 99 ? 'all' : s.gpuLayers}`}>
          <input type="range" min={0} max={99} value={s.gpuLayers} onChange={(e) => update({ gpuLayers: +e.target.value })} className="w-full" />
        </Field>
        <Field label="Batch size">
          <select value={s.batchSize} onChange={(e) => update({ batchSize: +e.target.value })} className={inputCls}>
            {[128, 256, 512, 1024, 2048].map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </Field>
      </div>
      <ToggleRow title="Flash attention" hint="Faster and uses less memory on supported GPUs" checked={s.flashAttention} onChange={(v) => update({ flashAttention: v })} />
      <ToggleRow title="Automatic model routing" hint="Let Orqis pick the model for each step. Off: every step uses the agent's assigned model." checked={s.autoRouting} onChange={(v) => update({ autoRouting: v })} />
    </Section>
  )
}

function Appearance(): JSX.Element {
  const theme = useApp((s) => s.theme)
  const setTheme = useApp((s) => s.setTheme)
  return (
    <Section title="Appearance">
      <Field label="Theme">
        <Segmented<ThemePref>
          value={theme}
          onChange={setTheme}
          options={[
            { id: 'light', label: 'Light', icon: Sun },
            { id: 'dark', label: 'Dark', icon: Moon },
            { id: 'system', label: 'System', icon: Laptop }
          ]}
        />
      </Field>
    </Section>
  )
}

function Privacy(): JSX.Element {
  const [s, update] = useSettings()
  const toast = useApp((x) => x.toast)
  return (
    <Section title="Privacy" desc="Orqis works fully offline. Nothing leaves your machine unless you turn it on here.">
      <ToggleRow title="Save conversation history" hint="Stored locally in your user folder" checked={s.saveHistory} onChange={(v) => update({ saveHistory: v })} />
      <ToggleRow title="Redact file paths in logs" hint="Replace your user folder with ~ in exported logs" checked={s.redactPaths} onChange={(v) => update({ redactPaths: v })} />
      <ToggleRow title="Share anonymous usage statistics" hint="Off by default. Never includes prompts, files or outputs." checked={s.telemetry} onChange={(v) => update({ telemetry: v })} />
      <div className="border-t border-line pt-5">
        <Button variant="danger" onClick={() => toast('Local history cleared')}>
          Clear all local history
        </Button>
      </div>
    </Section>
  )
}

function About(): JSX.Element {
  return (
    <div className="flex items-center gap-4">
      <Logo className="h-12 w-12" />
      <div>
        <div className="text-[17px] font-semibold">Orqis Studio</div>
        <div className="text-[12.5px] text-muted">Version 0.1.0 (UI preview) · Local multi-agent AI workspace</div>
        <div className="mt-1 text-[12.5px] text-muted">This build runs on simulated data. No backend is connected yet.</div>
      </div>
    </div>
  )
}
