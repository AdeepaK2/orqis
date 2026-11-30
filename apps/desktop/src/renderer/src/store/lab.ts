import { create } from 'zustand'
import { api } from '@/api/client'
import { useApp } from './app'

export interface LabCondition {
  name: string
  router: string
  residency_policy: string
  preload: boolean
  allow_downgrade: boolean
  force_model: string | null
}

export interface LabConfig {
  file: string
  name: string
  description: string
  suites: string[]
  limit: number | null
  repeats: number
  seed: number
  conditions: LabCondition[]
  tasks: number
  trials: number
  estimate_min: number
  hash: string
  error?: string
}

export interface LabSuiteTask {
  id: string
  prompt: string
  tags: string[]
  files: string[]
  checks: string[]
}

export interface LabRunSummary {
  id: string
  name: string
  description: string
  started_at: number
  finished_at: number | null
  finished: boolean
  trials_done: number
  trials_planned: number
  conditions: string[]
  success: Record<string, number>
  on_battery: boolean
  running: boolean
  gpu: string | null
}

export interface LabCheck {
  type: string
  ok: boolean
  detail: string
}

export interface LabTrial {
  id: string
  repeat: number
  task: string
  suite: string
  condition: string
  order: number
  status: 'done' | 'failed' | 'timeout'
  success: boolean
  checks: LabCheck[]
  latency_s: number
  plan_s: number | null
  steps: number
  step_agents: string[]
  step_models: (string | null)[]
  switches: number
  load_s: number
  preloaded: number
  evictions: number
  oom_events: number
  tokens: number
  tool_calls: number
  peak_vram_gb: number | null
  error: string | null
  final: string
  files: string[]
  on_battery?: boolean
}

export interface ConditionStats {
  trials: number
  successes: number
  success_rate: number
  success_ci95: [number, number]
  completed: number
  latency_p50_s: number | null
  latency_p95_s: number | null
  latency_mean_s: number | null
  switches_mean: number | null
  load_s_mean: number | null
  tokens_mean: number | null
  peak_vram_gb: number | null
  oom_events: number
  timeouts: number
  by_suite: Record<string, { trials: number; success_rate: number }>
}

export interface Comparison {
  baseline: string
  condition: string
  pairs: number
  latency_delta_median_s: number | null
  latency_delta_mean_s: number | null
  latency_ratio_median: number | null
  faster: number
  slower: number
  switches_delta_mean: number | null
  success_only_baseline: number
  success_only_condition: number
}

export interface LabRun {
  id: string
  running: boolean
  meta: {
    name: string
    description: string
    config: { conditions: LabCondition[]; repeats: number; seed: number; suites: string[] }
    config_hash: string
    tasks: string[]
    tasks_hash: string
    trials_planned: number
    trials_done: number
    finished: boolean
    started_at: number
    finished_at?: number
    hardware: { gpu: string | null; vram_gb: number | null; vram_budget_gb: number; cpu: string; ram_gb: number; driver: string | null }
    runtime: string | null
    models: Record<string, { name: string; quant: string | null; params: string | null }>
    git_commit: string | null
    git_dirty: boolean | null
    power?: { on_battery: boolean; battery_percent: number | null }
  }
  summary: { conditions: Record<string, ConditionStats>; comparisons: Comparison[] } | null
  trials: LabTrial[]
}

export interface TraceEvent {
  trial: string
  t: number
  type: string
  data: Record<string, unknown>
}

export interface LabStatus {
  active: boolean
  run_id?: string
  name?: string
  total?: number
  done?: number
  passed?: number
  current?: { id: string; task: string; condition: string; repeat: number } | null
  started_at?: number
  power: { on_battery: boolean; battery_percent: number | null; has_battery: boolean }
}

export interface StartBody {
  config: string
  conditions?: string[]
  suites?: string[]
  limit?: number
  repeats?: number
  seed?: number
  allow_battery?: boolean
}

interface LabState {
  status: LabStatus | null
  configs: LabConfig[]
  suites: Record<string, LabSuiteTask[]>
  runs: LabRunSummary[]
  selected: string | null
  run: LabRun | null
  trialId: string | null
  trace: TraceEvent[]
  refresh: () => Promise<void>
  refreshRuns: () => Promise<void>
  select: (runId: string | null) => Promise<void>
  openTrial: (trialId: string | null) => Promise<void>
  start: (body: StartBody) => Promise<boolean>
  stop: () => Promise<void>
  remove: (runId: string) => Promise<void>
  onEvent: (type: string, data: unknown) => void
}

const fail = (e: unknown): void => {
  const msg = e instanceof Error ? e.message : String(e)
  useApp.getState().toast(/\{"detail":"(.*)"\}$/s.exec(msg)?.[1] ?? msg, 'error')
}

let reloadTimer: ReturnType<typeof setTimeout> | null = null

export const useLab = create<LabState>((set, get) => ({
  status: null,
  configs: [],
  suites: {},
  runs: [],
  selected: null,
  run: null,
  trialId: null,
  trace: [],

  refresh: async () => {
    try {
      const [status, configs, suites] = await Promise.all([
        api<LabStatus>('/api/experiments/status'),
        api<{ configs: LabConfig[] }>('/api/experiments/configs'),
        api<{ suites: Record<string, LabSuiteTask[]> }>('/api/experiments/suites')
      ])
      set({ status, configs: configs.configs, suites: suites.suites })
      await get().refreshRuns()
    } catch (e) {
      console.warn('Could not load the Research Lab', e)
    }
  },
  refreshRuns: async () => {
    try {
      const runs = (await api<{ runs: LabRunSummary[] }>('/api/experiments/runs')).runs
      set({ runs })
      const { selected } = get()
      if (!selected || !runs.some((r) => r.id === selected)) await get().select(runs[0]?.id ?? null)
    } catch (e) {
      console.warn('Could not load experiment runs', e)
    }
  },
  select: async (runId) => {
    if (!runId) return set({ selected: null, run: null, trialId: null, trace: [] })
    const changed = runId !== get().selected
    set({ selected: runId, ...(changed ? { trialId: null, trace: [] } : {}) })
    try {
      const run = await api<LabRun>(`/api/experiments/runs/${encodeURIComponent(runId)}`)
      if (get().selected === runId) set({ run })
    } catch (e) {
      fail(e)
    }
  },
  openTrial: async (trialId) => {
    const runId = get().selected
    set({ trialId, trace: [] })
    if (!trialId || !runId) return
    try {
      const r = await api<{ events: TraceEvent[] }>(`/api/experiments/runs/${encodeURIComponent(runId)}/trace?trial=${encodeURIComponent(trialId)}`)
      if (get().trialId === trialId) set({ trace: r.events })
    } catch (e) {
      fail(e)
    }
  },
  start: async (body) => {
    try {
      const status = await api<LabStatus>('/api/experiments', { method: 'POST', body: JSON.stringify(body) })
      set({ status })
      return true
    } catch (e) {
      fail(e)
      return false
    }
  },
  stop: async () => {
    try {
      await api('/api/experiments/stop', { method: 'POST' })
    } catch (e) {
      fail(e)
    }
  },
  remove: async (runId) => {
    try {
      await api(`/api/experiments/runs/${encodeURIComponent(runId)}`, { method: 'DELETE' })
      if (get().selected === runId) set({ selected: null, run: null })
      await get().refreshRuns()
    } catch (e) {
      fail(e)
    }
  },

  onEvent: (type, data) => {
    const d = data as Record<string, unknown>
    const status = get().status
    switch (type) {
      case 'experiment.started':
        set({ status: { ...(status ?? { power: { on_battery: false, battery_percent: null, has_battery: false } }), active: true, run_id: d.run_id as string, total: d.total as number, done: 0, passed: 0, current: null, started_at: Date.now() / 1000 } })
        void get().refreshRuns().then(() => get().select(d.run_id as string))
        break
      case 'experiment.trial': {
        if (!status) break
        if (d.phase === 'started') {
          set({ status: { ...status, current: { id: d.id as string, task: d.task as string, condition: d.condition as string, repeat: d.repeat as number } } })
        } else {
          const r = d.result as { success: boolean }
          set({ status: { ...status, current: null, done: (status.done ?? 0) + 1, passed: (status.passed ?? 0) + (r.success ? 1 : 0) } })
          // Results of the running experiment update as trials finish (throttled).
          if (get().selected === d.run_id && !reloadTimer) {
            reloadTimer = setTimeout(() => {
              reloadTimer = null
              void get().select(d.run_id as string)
              void get().refreshRuns()
            }, 800)
          }
        }
        break
      }
      case 'experiment.finished': {
        set({ status: { ...(status ?? { power: { on_battery: false, battery_percent: null, has_battery: false } }), active: false, current: null } })
        void get().refreshRuns().then(() => get().select(d.run_id as string))
        const toast = useApp.getState().toast
        if (d.error) toast(`Experiment failed: ${String(d.error)}`, 'error')
        else toast(d.stopped ? 'Experiment stopped; finished trials are kept' : 'Experiment finished')
        void api<LabStatus>('/api/experiments/status').then((s) => set({ status: s })).catch(() => undefined)
        break
      }
    }
  }
}))
