import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { LogPanel, ServiceActions } from './RuntimePanel'
import { PreparationPanel } from './PreparationPanel'
import { useRuntime } from '@/hooks/use-runtime'
import { DiscoveryPanel, Interpreter } from './DiscoveryPanel'
import { pythonParts } from '@/services/discovery'
import type { Service, Workspace } from '@/services/workspaces'

interface Props {
  project: Workspace
  save: (project: Workspace) => Promise<void>
  busy: boolean
}
const field = 'mt-1 w-full rounded-md border bg-background p-2 text-sm'
export function Notes({ project, save, busy }: Props) {
  const { t } = useTranslation()
  const [note, setNote] = useState(project.note)
  return (
    <>
      <label className="text-sm">
        {t('dock.note')}
        <textarea
          rows={8}
          className={field}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>
      <Button
        disabled={busy || note === project.note}
        onClick={() => save({ ...project, note }).catch(() => undefined)}
      >
        {t('dock.save')}
      </Button>
    </>
  )
}

export function WorkspaceEditor({ project, save, busy }: Props) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<Service | null>(null)
  const [command, setCommand] = useState('')
  const [scan, setScan] = useState(false)
  const [imports, setImports] = useState<Service[]>([])
  const [remove, setRemove] = useState('')
  const [error, setError] = useState('')
  const services = project.services
  const runtime = useRuntime(project.root)
  const locked =
    busy ||
    runtime.pending ||
    Object.values(runtime.states).some(
      status => status.pid || status.state === 'waiting'
    )
  async function commit(next: Service[], renamed?: string) {
    try {
      const checks = (project.checks ?? [])
        .map(check => ({
          ...check,
          service:
            editing?.name && check.service === editing.name
              ? (renamed ?? check.service)
              : check.service,
        }))
        .filter(check => next.some(service => service.name === check.service))
      await save({
        ...project,
        services: next,
        checks,
        tasks: project.tasks?.map(task => ({
          ...task,
          checks: task.checks.filter(id =>
            checks.some(check => check.id === id)
          ),
        })),
      })
      setScan(false)
      setEditing(null)
      setRemove('')
      setError('')
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <div className="h-full overflow-auto p-6 text-sm">
      <header className="mb-6 flex items-center justify-between gap-3">
        <h1 className="truncate text-xl font-semibold">{project.name}</h1>
        {!editing && !scan && (
          <Button
            variant="outline"
            disabled={locked}
            onClick={() => {
              setScan(true)
              setImports([])
              setError('')
            }}
          >
            {t('scan.button')}
          </Button>
        )}
        {!editing && !scan && (
          <Button
            disabled={locked}
            onClick={() => {
              setRemove('')
              setError('')
              setCommand('')
              setEditing({
                name: '',
                directory: '.',
                command: '',
                port: null,
                dependencies: [],
                environment: {},
              })
            }}
          >
            {t('dock.newService')}
          </Button>
        )}
      </header>
      {scan ? (
        <div className="grid gap-4">
          <DiscoveryPanel
            root={project.root}
            existing={services}
            onChange={setImports}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setScan(false)}>
              {t('dock.cancel')}
            </Button>
            <Button
              disabled={locked || !imports.length}
              onClick={() => commit([...services, ...imports])}
            >
              {t('scan.import')} ({imports.length})
            </Button>
          </div>
        </div>
      ) : editing ? (
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            const get = (key: string) => String(values.get(key) ?? '').trim()
            const name = get('name')
            if (
              !name ||
              !get('command') ||
              services.some(s => s !== editing && s.name === name)
            ) {
              setError(t('dock.invalid'))
              return
            }
            const entries = get('environment')
              .split(/\r?\n/)
              .filter(Boolean)
              .map(line => [
                line.slice(0, line.indexOf('=')),
                line.slice(line.indexOf('=') + 1),
              ])
            if (
              entries.some(([key]) => !key || !/^\w+$/.test(key)) ||
              get('environment')
                .split(/\r?\n/)
                .some(line => line && !line.includes('=')) ||
              new Set(entries.map(pair => pair[0])).size !== entries.length
            ) {
              setError(t('dock.badEnv'))
              return
            }
            const next = {
              name,
              command: get('command'),
              directory: get('directory') || '.',
              port: Number(get('port')) || null,
              dependencies: values.getAll('dependency').map(String),
              environment: Object.fromEntries(entries),
            }
            const updated = services.map(s =>
              s === editing
                ? next
                : {
                    ...s,
                    dependencies: s.dependencies.map(d =>
                      d === editing.name ? name : d
                    ),
                  }
            )
            if (!editing.name) updated.push(next)
            void commit(updated, name)
          }}
        >
          {(['name', 'command', 'directory', 'port'] as const).map(key => (
            <label key={key}>
              {t(key === 'name' ? 'dock.serviceName' : 'dock.' + key)}
              <input
                className={field}
                type={key === 'port' ? 'number' : 'text'}
                min={1}
                max={65535}
                required={key === 'name' || key === 'command'}
                name={key}
                {...(key === 'command'
                  ? {
                      value: command,
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                        setCommand(e.target.value),
                    }
                  : { defaultValue: editing[key] ?? '' })}
              />
            </label>
          ))}
          <label>
            {t('dock.environment')}
            <textarea
              className={field}
              name="environment"
              defaultValue={Object.entries(editing.environment)
                .map(([k, v]) => k + '=' + v)
                .join('\n')}
            />
          </label>
          {pythonParts(command) && (
            <Interpreter
              root={project.root}
              command={command}
              change={setCommand}
            />
          )}
          {services.some(s => s !== editing) && (
            <fieldset className="flex flex-wrap gap-3">
              <legend>{t('dock.depends')}</legend>
              {services
                .filter(s => s !== editing)
                .map(s => (
                  <label key={s.name}>
                    <input
                      name="dependency"
                      type="checkbox"
                      value={s.name}
                      defaultChecked={editing.dependencies.includes(s.name)}
                    />{' '}
                    {s.name}
                  </label>
                ))}
            </fieldset>
          )}
          <div className="flex justify-end gap-2">
            <Button
              disabled={busy}
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(null)
                setError('')
              }}
            >
              {t('dock.cancel')}
            </Button>
            <Button disabled={busy}>{t('dock.save')}</Button>
          </div>
        </form>
      ) : (
        <>
          {!services.length && (
            <p className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
              {t('dock.empty')}
            </p>
          )}
          {!!services.length && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={runtime.pending}
                onClick={() => runtime.run('start')}
              >
                {t('run.startAll')}
              </Button>
              <Button
                variant="outline"
                disabled={runtime.pending}
                onClick={() => runtime.run('stop')}
              >
                {t('run.stopAll')}
              </Button>
              {locked && (
                <span className="text-xs text-muted-foreground">
                  {t('run.locked')}
                </span>
              )}
            </div>
          )}
          <PreparationPanel
            project={project}
            save={save}
            locked={locked}
            runtime={runtime}
          />
          {services.map(service => (
            <article
              className="flex items-center gap-2 border-b py-4"
              key={service.name}
            >
              <div className="min-w-0 flex-1">
                <strong>{service.name}</strong>{' '}
                {service.port && <span>:{service.port}</span>}
                <p
                  className="truncate font-mono text-xs text-muted-foreground"
                  title={service.command}
                >
                  {service.command}
                </p>
                {service.dependencies.length > 0 && (
                  <small>
                    {t('dock.depends')} {service.dependencies.join(', ')}
                  </small>
                )}
                <ServiceActions runtime={runtime} name={service.name} />
              </div>
              <Button
                disabled={locked}
                variant="ghost"
                onClick={() => {
                  setEditing(service)
                  setCommand(service.command)
                  setError('')
                  setRemove('')
                }}
              >
                {t('dock.edit')}
              </Button>
              <Button
                disabled={locked}
                variant="outline"
                onClick={() =>
                  remove === service.name
                    ? void commit(services.filter(s => s !== service))
                    : setRemove(service.name)
                }
              >
                {t(
                  remove === service.name ? 'dock.confirmDelete' : 'dock.delete'
                )}
              </Button>
            </article>
          ))}
          {(!!services.length || !!project.tasks?.length) && (
            <LogPanel
              runtime={runtime}
              labels={Object.fromEntries(
                (project.tasks ?? []).map(task => [
                  '@task/' + task.id,
                  task.name,
                ])
              )}
              names={[
                ...services.map(s => s.name),
                ...(project.tasks ?? []).map(task => '@task/' + task.id),
              ]}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
