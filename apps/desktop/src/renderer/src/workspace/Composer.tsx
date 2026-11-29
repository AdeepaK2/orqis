import { useRef, useState } from 'react'
import { Bot, FolderPlus, MessageSquare, Paperclip, SendHorizontal, X } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { MODELS } from '@/data/mock'
import { cn } from '@/lib/util'
import { useRun } from '@/store/run'

export function Composer(): JSX.Element {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const folderRef = useRef<HTMLInputElement>(null)
  const mode = useRun((s) => s.mode)
  const setMode = useRun((s) => s.setMode)
  const modelChoice = useRun((s) => s.modelChoice)
  const setModelChoice = useRun((s) => s.setModelChoice)
  const send = useRun((s) => s.send)

  const submit = (): void => {
    const t = text.trim()
    if (!t) return
    send(t, files)
    setText('')
    setFiles([])
  }

  const addFiles = (list: FileList | null, folder = false): void => {
    if (!list?.length) return
    if (folder) {
      const root = (list[0] as File & { webkitRelativePath: string }).webkitRelativePath.split('/')[0]
      setFiles((f) => [...f, `${root}/ (${list.length} files)`])
    } else {
      setFiles((f) => [...f, ...Array.from(list).map((x) => x.name)])
    }
  }

  return (
    <div className="px-5 pb-4 pt-2 xl:px-6 xl:pb-5">
      <div className="rounded-2xl border border-line bg-surface shadow-card focus-within:border-brand/50 focus-within:ring-4 focus-within:ring-brand/10">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {files.map((f, i) => (
              <span key={`${f}-${i}`} className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 py-1 pl-2.5 pr-1 text-[12px]">
                <Paperclip className="h-3 w-3 text-muted" />
                {f}
                <button aria-label={`Remove ${f}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="rounded p-0.5 text-muted hover:bg-surface-3 hover:text-ink">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 p-2">
          <button onClick={() => fileRef.current?.click()} className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-ink" aria-label="Attach files" title="Attach files">
            <Paperclip className="h-[19px] w-[19px]" />
          </button>
          <button onClick={() => folderRef.current?.click()} className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-ink" aria-label="Attach folder" title="Attach folder">
            <FolderPlus className="h-[19px] w-[19px]" />
          </button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} />
          <input
            ref={folderRef}
            type="file"
            hidden
            onChange={(e) => (addFiles(e.target.files, true), (e.target.value = ''))}
            {...({ webkitdirectory: '' } as Record<string, string>)}
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            rows={1}
            placeholder={mode === 'chat' ? 'Ask anything…' : 'Assign another task…'}
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1 py-2.5 text-[14px] placeholder:text-faint focus:outline-none"
            style={{ height: Math.min(160, 40 + Math.max(0, text.split('\n').length - 1) * 20), overflowY: text.split('\n').length > 6 ? 'auto' : 'hidden' }}
          />
          <button
            onClick={submit}
            disabled={!text.trim()}
            className={cn('flex h-10 w-11 items-center justify-center rounded-xl bg-brand text-on-brand transition-colors hover:bg-brand-strong disabled:opacity-40')}
            aria-label="Send"
          >
            <SendHorizontal className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3 px-1">
        <Segmented
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'autonomous', label: 'Autonomous', icon: Bot }
          ]}
        />
        <label className="flex items-center gap-1.5 text-[12px] text-muted">
          Model
          <select
            value={modelChoice}
            onChange={(e) => setModelChoice(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2 py-1 text-[12px] text-ink focus:outline-none"
          >
            <option value="auto">Auto (routed)</option>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.params})
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto hidden text-[11.5px] text-faint xl:inline">Enter to send · Shift+Enter for a new line</span>
      </div>
    </div>
  )
}
