export type PageId =
  | 'home'
  | 'workspace'
  | 'projects'
  | 'agents'
  | 'models'
  | 'orchestration'
  | 'resources'
  | 'tools'
  | 'history'
  | 'settings'
  | 'research'
  | 'automations'
  | 'integrations'

export type StepIcon = 'folder' | 'chart' | 'code' | 'shield' | 'file' | 'search' | 'brain' | 'pen'

export type StepStatus = 'pending' | 'loading' | 'running' | 'awaiting' | 'done' | 'cancelled'

export interface Artifact {
  id: string
  name: string
  kind: 'chart' | 'pdf' | 'csv' | 'md'
  size: string
}

export interface Step {
  id: string
  title: string
  short: string
  agentId: string
  modelId: string
  icon: StepIcon
  dependsOn: string[]
  status: StepStatus
  progress: number
  /** seconds of work at 1x simulation speed */
  workSec: number
  durationSec?: number
  tokens: number
  tokenBudget: number
  approval?: boolean
  produces?: Artifact
}

export type RunStatus = 'running' | 'awaiting' | 'done' | 'stopped'

export interface Run {
  id: string
  title: string
  prompt: string
  steps: Step[]
  status: RunStatus
  elapsed: number
  artifacts: Artifact[]
  startedAt: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** full text while streaming; content grows toward it */
  target?: string
  time: string
  runId?: string
  routedTo?: { modelId: string; reason: string }
  attachments?: string[]
}

export type Residency = 'loaded' | 'loading' | 'unloading' | 'on-demand'

export interface Model {
  id: string
  name: string
  params: string
  base: string
  quant: string
  sizeGB: number
  memGB: number
  ctx: number
  caps: string[]
  tokS: number
  ttftMs: number
  loadSec: number
}

export interface CatalogModel {
  id: string
  name: string
  publisher: string
  params: string
  quant: string
  sizeGB: number
  ctx: number
  caps: string[]
  downloads: string
}

export interface Agent {
  id: string
  name: string
  role: 'Planner' | 'Executor' | 'Reviewer' | 'Custom'
  description: string
  instructions: string
  modelId: string
  tools: string[]
  active: boolean
  builtin: boolean
}

export type LogLevel = 'info' | 'route' | 'tool' | 'warn' | 'error' | 'ok'

export interface LogEntry {
  id: string
  time: string
  level: LogLevel
  source: string
  msg: string
}

export type Permission = 'allow' | 'ask' | 'deny'

export interface Tool {
  id: string
  name: string
  description: string
  category: 'Files' | 'Execution' | 'Analysis' | 'Output'
  permission: Permission
  destructive: boolean
  sandboxed: boolean
  enabled: boolean
}

export interface FileNode {
  name: string
  type: 'file' | 'dir'
  size?: string
  children?: FileNode[]
  generated?: boolean
}

export interface Project {
  id: string
  name: string
  folder: string
  description: string
  instructions: string
  memory: string[]
  files: FileNode[]
  updated: string
  tasks: number
}

export interface HistoryItem {
  id: string
  title: string
  kind: 'task' | 'chat'
  project: string
  date: string
  duration: string
  status: 'done' | 'stopped' | 'failed'
  agents: string[]
  models: string[]
  steps: number
  tokens: number
  log: { time: string; level: LogLevel; msg: string }[]
}
