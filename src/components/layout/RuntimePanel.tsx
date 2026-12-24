import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { useRuntime } from '@/hooks/use-runtime'
type Runtime = ReturnType<typeof useRuntime>
export function ServiceActions({
  runtime,
  name,
}: {
  runtime: Runtime
  name: string
}) {
  const { t, states, run, pending } = runtime
  const status = states[name]
  const active = !!status?.pid || status?.state === 'waiting'
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span
        className={
          status?.state === 'running'
            ? 'text-emerald-600'
            : status?.reason
              ? 'text-destructive'
              : 'text-muted-foreground'
        }
      >
        {t('run.' + (status?.state ?? 'idle'))}{' '}
        {status?.pid && 'PID ' + status.pid} {status?.reason}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => run(active ? 'stop' : 'start', name)}
      >
        {t(active ? 'run.stop' : 'run.start')}
      </Button>
      {active && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run('restart', name)}
        >
          {t('run.restart')}
        </Button>
      )}
    </div>
  )
}
export function LogPanel({
  runtime,
  names,
  labels = {},
}: {
  runtime: Runtime
  names: string[]
  labels?: Record<string, string>
}) {
  const { logs, connected, gap, clear, t } = runtime
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [follow, setFollow] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  const shown = logs.filter(
    l =>
      (!filter || l.service === filter) &&
      l.text.toLowerCase().includes(search.toLowerCase())
  )
  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [logs, follow, filter, search])
  return (
    <section className="mt-6 overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-3 p-3 text-xs">
        <strong>{t('run.logs')}</strong>
        <span className={connected ? 'text-emerald-600' : 'text-amber-600'}>
          {t(connected ? 'run.online' : 'run.reconnect')}
        </span>
        <select
          aria-label={t('run.filter')}
          className="max-w-36 rounded border bg-background p-1"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        >
          <option value="">{t('run.all')}</option>
          {names.map(n => (
            <option key={n} value={n}>
              {labels[n] ?? n}
            </option>
          ))}
        </select>
        <input
          className="min-w-24 flex-1 rounded border p-1"
          placeholder={t('run.search')}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <label>
          <input
            type="checkbox"
            checked={follow}
            onChange={e => setFollow(e.target.checked)}
          />{' '}
          {t('run.follow')}
        </label>
        <Button size="sm" variant="ghost" onClick={clear}>
          {t('run.clear')}
        </Button>
      </div>
      {gap && <p className="px-3 text-xs text-amber-600">{t('run.gap')}</p>}
      <div
        ref={ref}
        className="log-output h-64 overflow-auto bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-200"
        onMouseDown={e => {
          if (e.button === 0) setFollow(false)
        }}
        onWheel={e => {
          if (e.deltaY < 0) setFollow(false)
        }}
      >
        {!shown.length && (
          <span className="text-slate-400">{t('run.noLogs')}</span>
        )}
        {shown.map(l => (
          <div key={l.id} className="whitespace-pre-wrap break-all">
            <span className="text-slate-400">
              {new Date(l.time).toLocaleTimeString()}{' '}
            </span>
            <span className="text-sky-300">
              {labels[l.service] ?? l.service}{' '}
            </span>
            <span
              className={
                l.stream === 'stderr'
                  ? 'text-rose-300'
                  : l.stream === 'system'
                    ? 'text-amber-200'
                    : ''
              }
            >
              [{l.stream}] {l.text}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
