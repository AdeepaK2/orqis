import { create } from 'zustand'
import { MODELS, modelById } from '@/data/mock'
import { clamp, jitter } from '@/lib/util'
import { currentStep, useRun, vramUsed } from './run'

export const HISTORY_LEN = 90

export interface Metrics {
  cpu: number
  gpu: number
  ram: number
  vram: number
  gpuTemp: number
  cpuTemp: number
  tokS: number
  ttftMs: number
}

interface ResourceState extends Metrics {
  history: Record<'cpu' | 'gpu' | 'ram' | 'vram' | 'tokS', number[]>
  tick: () => void
}

const seed = (v: number, spread: number): number[] => Array.from({ length: HISTORY_LEN }, () => Math.max(0, v + jitter(spread)))

export const useResources = create<ResourceState>((set, get) => ({
  cpu: 28,
  gpu: 82,
  ram: 21.4,
  vram: 6.8,
  gpuTemp: 71,
  cpuTemp: 58,
  tokS: 29,
  ttftMs: 480,
  history: {
    cpu: seed(26, 6),
    gpu: seed(78, 8),
    ram: seed(21.2, 0.3),
    vram: seed(6.8, 0.05),
    tokS: seed(28, 3)
  },
  tick: () => {
    const r = useRun.getState()
    const run = r.runs[r.activeRunId]
    const step = currentStep(run)
    const busy = run?.status === 'running' && step?.status === 'running'
    const loading = Object.values(r.residency).includes('loading')
    const streaming = r.messages.some((m) => m.target !== undefined)
    const prev = get()

    const ease = (from: number, to: number, k = 0.35): number => from + (to - from) * k
    const gpuTarget = busy || streaming ? 80 + jitter(8) : loading ? 35 + jitter(10) : 4 + jitter(3)
    const cpuTarget = busy ? 26 + jitter(6) : loading ? 45 + jitter(10) : 7 + jitter(3)
    const loadedGB = MODELS.filter((m) => r.residency[m.id] === 'loaded').reduce((s, m) => s + m.sizeGB, 0)
    const ramTarget = 14.6 + loadedGB * 0.6 + (busy ? 1.1 : 0) + jitter(0.15)
    const vram = vramUsed(r.residency) + (busy ? 0.25 : 0) + jitter(0.03)
    const model = step ? modelById(step.modelId) : undefined
    const tokS = busy && model ? model.tokS + jitter(model.tokS * 0.08) : streaming ? 60 + jitter(5) : 0

    const next: Metrics = {
      cpu: clamp(ease(prev.cpu, cpuTarget), 1, 100),
      gpu: clamp(ease(prev.gpu, gpuTarget), 0, 100),
      ram: clamp(ease(prev.ram, ramTarget), 4, 64),
      vram: clamp(vram, 0, 24),
      gpuTemp: clamp(ease(prev.gpuTemp, busy ? 72 + jitter(2) : 46 + jitter(1), 0.12), 30, 95),
      cpuTemp: clamp(ease(prev.cpuTemp, busy ? 61 + jitter(2) : 48 + jitter(1), 0.12), 30, 95),
      tokS: Math.max(0, tokS),
      ttftMs: model ? model.ttftMs + jitter(20) : prev.ttftMs
    }
    const push = (arr: number[], v: number): number[] => [...arr.slice(1 - HISTORY_LEN), v]
    set({
      ...next,
      history: {
        cpu: push(prev.history.cpu, next.cpu),
        gpu: push(prev.history.gpu, next.gpu),
        ram: push(prev.history.ram, next.ram),
        vram: push(prev.history.vram, next.vram),
        tokS: push(prev.history.tokS, next.tokS)
      }
    })
  }
}))
