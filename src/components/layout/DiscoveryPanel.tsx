import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { open } from '@tauri-apps/plugin-dialog'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { discover, pythonParts, pythonCommand } from '@/services/discovery'
import type { Service } from '@/services/workspaces'
import { toast } from 'sonner'

function useDiscovery(root: string) {
  return useQuery({
    queryKey: ['discover', root],
    queryFn: () => discover(root),
    retry: false,
    staleTime: 3000,
    refetchOnWindowFocus: false,
  })
}
const field = 'min-w-0 flex-1 rounded border bg-background p-2 text-sm'
export function Interpreter({
  root,
  command,
  change,
}: {
  root: string
  command: string
  change: (cmd: string) => void
}) {
  const { t } = useTranslation()
  const { data } = useDiscovery(root)
  const [manual, setManual] = useState<string | null>(null)
  const parsed = pythonParts(command)
  if (!parsed) return null
  const apply = (file: string) => {
    const path = file.trim().replace(/^"|"$/g, '')
    if (
      !/^(?:.*[\\/])?python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(path) ||
      /["\r\n]/.test(path)
    ) {
      toast.error(t('scan.wrong'))
      return
    }
    setManual(null)
    change(pythonCommand(path, parsed.args))
  }
  const paths = [
    ...new Set(['python', ...(data?.interpreters ?? []), parsed.path]),
  ]
  return (
    <div className="grid gap-1 text-sm">
      <span>{t('scan.python')}</span>
      <div className="flex gap-2">
        <select
          aria-label={t('scan.python')}
          className={field}
          value={parsed.path}
          onChange={e => apply(e.target.value)}
        >
          {paths.map(path => (
            <option value={path} key={path}>
              {path === 'python' ? t('scan.default') : path}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            try {
              const path = await open({
                directory: false,
                multiple: false,
                title: t('scan.python'),
                filters: [{ name: 'Python', extensions: ['exe'] }],
              })
              if (path) {
                if (!/[/\\]python(?:3)?\.exe$/i.test(path))
                  toast.error(t('scan.wrong'))
                else apply(path)
              }
            } catch {
              toast.error(t('dock.error'))
            }
          }}
        >
          {t('scan.browse')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setManual(manual === null ? parsed.path : null)}
        >
          {t(manual === null ? 'scan.manual' : 'dock.cancel')}
        </Button>
      </div>
      {manual !== null && (
        <div className="flex gap-2">
          <input
            aria-label={t('scan.manual')}
            className={field}
            value={manual}
            onChange={e => setManual(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                apply(manual)
              }
            }}
          />
          <Button type="button" onClick={() => apply(manual)}>
            {t('scan.apply')}
          </Button>
        </div>
      )}
    </div>
  )
}

interface Props {
  root: string
  existing: Service[]
  onChange: (services: Service[]) => void
}
export function DiscoveryPanel({ root, existing, onChange }: Props) {
  const { t } = useTranslation()
  const { data, isPending, isError } = useDiscovery(root)
  const [selected, setSelected] = useState<Service[]>([])
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [chain, setChain] = useState(false)
  if (isPending) return <p>{t('scan.scanning')}</p>
  if (isError) return <p>{t('scan.failed')}</p>
  const items = data.candidates.filter(
    ({ service }) =>
      !existing.some(
        s =>
          s.name === service.name ||
          (s.directory === service.directory && s.command === service.command)
      )
  )
  function update(next: Service[], linked = chain) {
    setSelected(next)
    const ordered = items
      .map(x => next.find(s => s.name === x.service.name))
      .filter((s): s is Service => !!s)
    onChange(
      ordered.map((s, i) => ({
        ...s,
        dependencies: linked && i > 0 ? [ordered[i - 1]?.name ?? ''] : [],
      }))
    )
  }
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <p className="text-muted-foreground">
        {t(items.length ? 'scan.review' : 'scan.empty')}
      </p>
      {items.map(({ service, kind, prepare }) => {
        const enabled = selected.some(s => s.name === service.name)
        const command = overrides[service.name] ?? service.command
        const parsed = pythonParts(command)
        const change = (cmd: string) => {
          setOverrides({ ...overrides, [service.name]: cmd })
          if (enabled)
            update(
              selected.map(s =>
                s.name === service.name ? { ...s, command: cmd } : s
              )
            )
        }
        return (
          <div
            key={service.name}
            className="grid min-w-0 gap-2 rounded-lg border p-3"
          >
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={enabled}
                onChange={e =>
                  update(
                    e.target.checked
                      ? [...selected, { ...service, command }]
                      : selected.filter(s => s.name !== service.name)
                  )
                }
              />
              <strong>{service.name}</strong>
              <span className="text-xs text-muted-foreground">
                {service.directory} · {service.port}
              </span>
            </label>
            {kind === 'python' && (
              <Interpreter root={root} command={command} change={change} />
            )}
            <textarea
              aria-label={service.name}
              className={field + ' w-full font-mono text-xs'}
              rows={2}
              value={command}
              onChange={e => change(e.target.value)}
            />
            {prepare && (
              <div className="break-all text-xs text-muted-foreground">
                {t('scan.prepare')}{' '}
                <code className="select-text">
                  {parsed && prepare.startsWith('python ')
                    ? pythonCommand(parsed.path, prepare.slice(6))
                    : prepare}
                </code>
              </div>
            )}
          </div>
        )
      })}
      {items.length > 1 && (
        <label>
          <input
            type="checkbox"
            checked={chain}
            onChange={e => {
              setChain(e.target.checked)
              update(selected, e.target.checked)
            }}
          />{' '}
          {t('scan.chain')}
        </label>
      )}
      {data.compose.length > 0 && (
        <p className="text-muted-foreground">
          {t('scan.compose')} {data.compose.join(' · ')}
        </p>
      )}
    </div>
  )
}
