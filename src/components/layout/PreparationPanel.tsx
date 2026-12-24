import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import type {
  Workspace,
  EnvironmentCheck,
  PreparationTask,
} from '@/services/workspaces'
import type { useRuntime } from '@/hooks/use-runtime'

const field = 'mt-1 w-full rounded border bg-background p-2 text-sm'
type Editor =
  | { kind: 'check'; value?: EnvironmentCheck }
  | { kind: 'task'; value?: PreparationTask }

export function PreparationPanel({
  project,
  save,
  locked,
  runtime,
}: {
  project: Workspace
  save: (project: Workspace) => Promise<void>
  locked: boolean
  runtime: ReturnType<typeof useRuntime>
}) {
  const { t } = useTranslation()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [confirm, setConfirm] = useState<PreparationTask | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const checks = project.checks ?? []
  const tasks = project.tasks ?? []
  async function persist(next: Workspace) {
    setSaving(true)
    setError('')
    try {
      await save(next)
      setEditor(null)
    } catch (e) {
      setError(String(e))
    } finally {
      setSaving(false)
    }
  }
  function removeCheck(id: string) {
    void persist({
      ...project,
      checks: checks.filter(c => c.id !== id),
      tasks: tasks.map(task => ({
        ...task,
        checks: task.checks.filter(c => c !== id),
      })),
    })
  }
  function removeTask(id: string) {
    void persist({
      ...project,
      tasks: tasks.filter(task => task.id !== id),
      checks: checks.map(c => ({
        ...c,
        tasks: c.tasks.filter(task => task !== id),
      })),
    })
  }
  const disabled = locked || saving
  return (
    <section className="my-5 grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-semibold">{t('prep.title')}</h2>
        <Button
          variant="outline"
          disabled={runtime.pending || saving}
          onClick={() => {
            if (!checks.length) {
              toast.info(
                t(project.services.length ? 'prep.noChecks' : 'prep.noServices')
              )
              return
            }
            void runtime.run('inspect')
          }}
        >
          {t('prep.inspect')}
        </Button>
        <Button
          variant="outline"
          disabled={disabled || !project.services.length}
          onClick={() => {
            setEditor({ kind: 'check' })
            setError('')
          }}
        >
          {t('prep.addCheck')}
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setEditor({ kind: 'task' })
            setError('')
          }}
        >
          {t('prep.addTask')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('prep.hint')}</p>
      {!checks.length && (
        <p
          role="status"
          className="rounded border border-dashed p-3 text-sm text-muted-foreground"
        >
          {t(project.services.length ? 'prep.noChecks' : 'prep.noServices')}
        </p>
      )}
      {editor && (
        <form
          key={editor.kind + (editor.value?.id ?? 'new')}
          className="grid gap-3 rounded border p-3"
          onSubmit={e => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const get = (name: string) => String(data.get(name) ?? '').trim()
            const id = editor.value?.id ?? crypto.randomUUID()
            if (editor.kind === 'check') {
              const check: EnvironmentCheck = {
                id,
                name: get('name'),
                service: get('service'),
                type: get('type') as EnvironmentCheck['type'],
                target: get('target'),
                blocking: data.has('blocking'),
                tasks: data.getAll('tasks').map(String),
              }
              void persist({
                ...project,
                checks: [...checks.filter(c => c.id !== id), check],
              })
            } else {
              const environment: Record<string, string> = {}
              for (const line of get('environment')
                .split(/\r?\n/)
                .filter(Boolean)) {
                const index = line.indexOf('=')
                const key = line.slice(0, index)
                if (
                  index < 1 ||
                  !/^[A-Za-z_][A-Za-z_0-9]*$/.test(key) ||
                  key in environment
                ) {
                  setError(t('dock.badEnv'))
                  return
                }
                environment[key] = line.slice(index + 1)
              }
              const task: PreparationTask = {
                id,
                name: get('name'),
                command: get('command'),
                directory: get('directory') || '.',
                environment,
                timeout: Number(get('timeout')),
                successCode: Number(get('successCode')),
                checks: data.getAll('checks').map(String),
              }
              void persist({
                ...project,
                tasks: [...tasks.filter(task => task.id !== id), task],
              })
            }
          }}
        >
          <label>
            {t('prep.name')}
            <input
              className={field}
              name="name"
              required
              defaultValue={editor.value?.name}
            />
          </label>
          {editor.kind === 'check' ? (
            <>
              <label>
                {t('prep.service')}
                <select
                  className={field}
                  name="service"
                  required
                  defaultValue={editor.value?.service}
                >
                  {project.services.map(s => (
                    <option key={s.name}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('prep.type')}
                <select
                  className={field}
                  name="type"
                  defaultValue={editor.value?.type ?? 'file'}
                >
                  {['file', 'directory', 'command'].map(type => (
                    <option key={type} value={type}>
                      {t('prep.' + type)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('prep.target')}
                <input
                  className={field}
                  name="target"
                  required
                  defaultValue={editor.value?.target}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  name="blocking"
                  defaultChecked={editor.value?.blocking ?? true}
                />{' '}
                {t('prep.blocking')}
              </label>
              <fieldset>
                <legend>{t('prep.relatedTasks')}</legend>
                {tasks.map(task => (
                  <label className="me-3 inline-flex gap-1" key={task.id}>
                    <input
                      type="checkbox"
                      name="tasks"
                      value={task.id}
                      defaultChecked={editor.value?.tasks.includes(task.id)}
                    />
                    {task.name}
                  </label>
                ))}
              </fieldset>
            </>
          ) : (
            <>
              <label>
                {t('dock.command')}
                <textarea
                  className={field}
                  name="command"
                  required
                  defaultValue={editor.value?.command}
                />
              </label>
              <label>
                {t('dock.directory')}
                <input
                  className={field}
                  name="directory"
                  required
                  defaultValue={editor.value?.directory ?? '.'}
                />
              </label>
              <label>
                {t('dock.environment')}
                <textarea
                  className={field}
                  name="environment"
                  defaultValue={Object.entries(editor.value?.environment ?? {})
                    .map(([key, value]) => key + '=' + value)
                    .join('\n')}
                />
              </label>
              <label>
                {t('prep.timeout')}
                <input
                  className={field}
                  name="timeout"
                  type="number"
                  min={1}
                  max={86400}
                  required
                  defaultValue={editor.value?.timeout ?? 600}
                />
              </label>
              <label>
                {t('prep.successCode')}
                <input
                  className={field}
                  name="successCode"
                  type="number"
                  required
                  defaultValue={editor.value?.successCode ?? 0}
                />
              </label>
              <fieldset>
                <legend>{t('prep.recheck')}</legend>
                {checks.map(c => (
                  <label className="me-3 inline-flex gap-1" key={c.id}>
                    <input
                      type="checkbox"
                      name="checks"
                      value={c.id}
                      defaultChecked={editor.value?.checks.includes(c.id)}
                    />
                    {c.name}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => setEditor(null)}
            >
              {t('dock.cancel')}
            </Button>
            <Button disabled={disabled}>{t('dock.save')}</Button>
          </div>
        </form>
      )}
      {checks.map(check => {
        const result = runtime.checks[check.id]
        const related = tasks.filter(
          task =>
            check.tasks.includes(task.id) || task.checks.includes(check.id)
        )
        return (
          <article key={check.id} className="grid gap-2 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{check.name}</strong>
              <span className="text-xs">
                {check.service} ·{' '}
                {t(check.blocking ? 'prep.blocking' : 'prep.advisory')}
              </span>
              <span
                className={
                  result?.state === 'passed'
                    ? 'text-emerald-600'
                    : 'text-amber-600'
                }
              >
                {t('prep.' + (result?.state ?? 'unchecked'))}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => setEditor({ kind: 'check', value: check })}
              >
                {t('dock.edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => removeCheck(check.id)}
              >
                {t('dock.delete')}
              </Button>
            </div>
            <p className="break-all text-xs text-muted-foreground">
              {t('prep.' + check.type)} · {result?.reason ?? check.target}
            </p>
            {result && result.state !== 'passed' && (
              <div className="flex flex-wrap gap-2">
                {related.map(task => (
                  <Button
                    key={task.id}
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => setConfirm(task)}
                  >
                    {t('prep.execute')} · {task.name}
                  </Button>
                ))}
              </div>
            )}
          </article>
        )
      })}
      {tasks.map(task => {
        const status = runtime.states['@task/' + task.id]
        const active = !!status?.pid || status?.state === 'waiting'
        return (
          <article key={task.id} className="grid gap-2 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{task.name}</strong>
              <span>{t('run.' + (status?.state ?? 'idle'))}</span>
              {status?.exit != null && (
                <span>
                  {t('prep.exit')} {status.exit}
                </span>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={runtime.pending || saving || (!active && locked)}
                onClick={() =>
                  active
                    ? void runtime.run('cancel-prepare', task.id)
                    : setConfirm(task)
                }
              >
                {t(active ? 'dock.cancel' : 'prep.execute')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => setEditor({ kind: 'task', value: task })}
              >
                {t('dock.edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => removeTask(task.id)}
              >
                {t('dock.delete')}
              </Button>
            </div>
            <pre className="whitespace-pre-wrap break-all text-xs">
              {task.directory} · {task.command}
            </pre>
            {status?.reason && (
              <p className="text-destructive">{status.reason}</p>
            )}
          </article>
        )
      })}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Dialog
        open={!!confirm}
        onOpenChange={open => {
          if (!open) setConfirm(null)
        }}
      >
        <DialogContent>
          <DialogTitle>{t('prep.confirm')}</DialogTitle>
          <DialogDescription>{t('prep.confirmHint')}</DialogDescription>
          {confirm && (
            <>
              <strong>{confirm.name}</strong>
              <p className="break-all text-xs">
                {project.root} / {confirm.directory}
              </p>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border p-3">
                {confirm.command}
              </pre>
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all text-xs">
                {Object.entries(confirm.environment)
                  .map(([key, value]) => key + '=' + value)
                  .join('\n')}
              </pre>
              <p>
                {t('prep.timeout')}: {confirm.timeout} · {t('prep.successCode')}
                : {confirm.successCode}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirm(null)}>
                  {t('dock.cancel')}
                </Button>
                <Button
                  disabled={disabled}
                  onClick={() => {
                    void runtime.run('prepare', confirm.id)
                    setConfirm(null)
                  }}
                >
                  {t('prep.execute')}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
