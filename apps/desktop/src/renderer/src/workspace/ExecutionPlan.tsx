import { Check, ExternalLink, ListChecks, RotateCcw, ShieldAlert } from 'lucide-react'
import { agentById, modelLabel } from '@/data/mock'
import type { Run } from '@/data/types'
import { useApp } from '@/store/app'
import { useRun } from '@/store/run'
import { Badge, Button, Progress, STEP_ICONS, IconTile } from '@/components/ui'
import { StepStatusMark } from './StepStatus'

export function ExecutionPlan({ run }: { run: Run }): JSX.Element {
  const agents = useApp((s) => s.agents)
  const setPage = useApp((s) => s.setPage)
  const { approve, reject, retry } = useRun.getState()

  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-4 pb-1 pt-3.5">
        <ListChecks className="h-[18px] w-[18px]" strokeWidth={1.8} />
        <h3 className="flex-1 text-[15px] font-semibold">Execution Plan</h3>
        {run.status === 'stopped' && (
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={retry}>
            Retry
          </Button>
        )}
        <Button size="sm" variant="secondary" className="bg-surface-2" onClick={() => setPage('orchestration')}>
          View Workflow <ExternalLink className="h-3.5 w-3.5" />
        </Button>
      </div>
      <ol className="px-4 pb-3">
        {run.steps.map((st, i) => {
          const Icon = STEP_ICONS[st.icon]
          const agent = agentById(st.agentId, agents)
          const last = i === run.steps.length - 1
          return (
            <li key={st.id} className="relative flex items-center gap-3 py-2">
              {!last && <span className="absolute left-[10.5px] top-[calc(50%+14px)] h-[calc(100%-28px)] w-px bg-line" aria-hidden />}
              <StepStatusMark status={st.status} progress={st.progress} />
              <IconTile icon={Icon} active={st.status === 'running' || st.status === 'loading'} className="hidden lg:flex" />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium leading-snug">
                  {i + 1}. {st.title}
                </div>
                <div className="truncate text-[12.5px] text-muted">
                  {agent?.name ?? st.agentId} · {modelLabel(st.modelId)}
                </div>
              </div>
              <div className="flex w-[136px] shrink-0 justify-end xl:w-[210px]">
                {st.status === 'done' && (
                  <Badge tone="green" icon={Check}>
                    Completed ({st.durationSec}s)
                  </Badge>
                )}
                {st.status === 'running' && (
                  <div className="w-full">
                    <div className="tabular mb-1.5 text-right text-[12.5px] font-medium">Running… {Math.floor(st.progress)}%</div>
                    <Progress value={st.progress} />
                  </div>
                )}
                {st.status === 'loading' && <span className="text-[12.5px] font-medium text-brand-ink">Loading {modelLabel(st.modelId)}…</span>}
                {st.status === 'pending' && <span className="text-[13px] text-muted">Pending</span>}
                {st.status === 'cancelled' && <span className="text-[13px] text-danger">Cancelled</span>}
                {st.status === 'awaiting' && (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={reject}>
                      Reject
                    </Button>
                    <Button size="sm" variant="primary" icon={Check} onClick={approve}>
                      Approve
                    </Button>
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {run.status === 'awaiting' && (
        <div data-approval className="mx-4 mb-4 flex items-start gap-2.5 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12.5px] text-warn">
          <ShieldAlert className="mt-px h-4 w-4 shrink-0" />
          <span>
            <strong className="font-semibold">Approval checkpoint.</strong> The next step will write files to your project folder. Review the plan, then approve to continue.
          </span>
        </div>
      )}
    </div>
  )
}
