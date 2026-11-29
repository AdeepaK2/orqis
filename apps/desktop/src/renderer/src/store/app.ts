import { create } from 'zustand'
import { AGENTS, PROJECTS, TOOLS } from '@/data/mock'
import type { Agent, PageId, Project, Tool } from '@/data/types'
import { uid } from '@/lib/util'

export type ThemePref = 'light' | 'dark' | 'system'
export type ResidencyPolicy = 'workflow' | 'lru' | 'static'

export interface Settings {
  vramLimit: number
  ramLimit: number
  threads: number
  gpuLayers: number
  batchSize: number
  flashAttention: boolean
  enginePath: string
  residencyPolicy: ResidencyPolicy
  autoRouting: boolean
  approvals: boolean
  fallback: 'smaller-model' | 'cpu-offload' | 'stop'
  contextBudget: number
  simSpeed: number
  saveHistory: boolean
  telemetry: boolean
  redactPaths: boolean
}

interface Toast {
  id: string
  msg: string
}

interface AppState {
  page: PageId
  setPage: (p: PageId) => void
  theme: ThemePref
  setTheme: (t: ThemePref) => void
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
  agents: Agent[]
  updateAgent: (id: string, patch: Partial<Agent>) => void
  addAgent: (a: Omit<Agent, 'id' | 'builtin'>) => void
  removeAgent: (id: string) => void
  tools: Tool[]
  updateTool: (id: string, patch: Partial<Tool>) => void
  projects: Project[]
  activeProjectId: string
  setActiveProject: (id: string) => void
  updateProject: (id: string, patch: Partial<Project>) => void
  addProject: (name: string, folder: string) => void
  toasts: Toast[]
  toast: (msg: string) => void
}

const readTheme = (): ThemePref => {
  try {
    const t = localStorage.getItem('orqis.theme')
    if (t === 'light' || t === 'dark' || t === 'system') return t
  } catch {
    /* storage unavailable */
  }
  return 'light'
}

export const useApp = create<AppState>((set, get) => ({
  page: 'workspace',
  setPage: (page) => set({ page }),
  theme: readTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem('orqis.theme', theme)
    } catch {
      /* ignore */
    }
    set({ theme })
  },
  settings: {
    vramLimit: 8,
    ramLimit: 32,
    threads: 8,
    gpuLayers: 99,
    batchSize: 512,
    flashAttention: true,
    enginePath: 'runtime\\llama.cpp\\llama-server.exe',
    residencyPolicy: 'workflow',
    autoRouting: true,
    approvals: true,
    fallback: 'smaller-model',
    contextBudget: 16000,
    simSpeed: 1,
    saveHistory: true,
    telemetry: false,
    redactPaths: true
  },
  updateSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
  agents: AGENTS,
  updateAgent: (id, patch) => set({ agents: get().agents.map((a) => (a.id === id ? { ...a, ...patch } : a)) }),
  addAgent: (a) => set({ agents: [...get().agents, { ...a, id: uid('agent'), builtin: false }] }),
  removeAgent: (id) => set({ agents: get().agents.filter((a) => a.id !== id) }),
  tools: TOOLS,
  updateTool: (id, patch) => set({ tools: get().tools.map((t) => (t.id === id ? { ...t, ...patch } : t)) }),
  projects: PROJECTS,
  activeProjectId: 'sales',
  setActiveProject: (activeProjectId) => set({ activeProjectId }),
  updateProject: (id, patch) => set({ projects: get().projects.map((p) => (p.id === id ? { ...p, ...patch } : p)) }),
  addProject: (name, folder) => {
    const p: Project = {
      id: uid('proj'),
      name,
      folder,
      description: 'New project',
      instructions: '',
      memory: [],
      files: [],
      updated: 'Just now',
      tasks: 0
    }
    set({ projects: [p, ...get().projects], activeProjectId: p.id })
  },
  toasts: [],
  toast: (msg) => {
    const t = { id: uid('toast'), msg }
    set({ toasts: [...get().toasts, t] })
    setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== t.id) }), 2800)
  }
}))
