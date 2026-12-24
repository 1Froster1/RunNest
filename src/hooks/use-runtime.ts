import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  control,
  stream,
  type Action,
  type Entry,
  type Status,
  type CheckResult,
} from '@/services/runtime'

export function useRuntime(root: string) {
  const { t } = useTranslation()
  const [checks, setChecks] = useState<Record<string, CheckResult>>({})
  const [states, setStates] = useState<Record<string, Status>>({})
  const [logs, setLogs] = useState<Entry[]>([])
  const [gap, setGap] = useState(false)
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    let cursor = 0
    let retry: ReturnType<typeof setTimeout>
    let previous: Record<string, Status> = {}
    async function connect() {
      try {
        await stream(root, cursor, abort.signal, frame => {
          if (abort.signal.aborted) return
          setConnected(true)
          cursor = frame.cursor
          for (const [name, status] of Object.entries(frame.states)) {
            if (status.state === 'failed' && previous[name]?.state !== 'failed')
              toast.error(name + ' · ' + status.reason)
          }
          previous = frame.states
          setStates(frame.states)
          setChecks(frame.checks ?? {})
          if (frame.gap) setGap(true)
          if (frame.logs.length)
            setLogs(old => [...old, ...frame.logs].slice(-2000))
        })
      } catch {
        /* retry with the last received sequence */
      }
      if (!abort.signal.aborted) {
        setConnected(false)
        retry = setTimeout(connect, 1500)
      }
    }
    void connect()
    return () => {
      abort.abort()
      clearTimeout(retry)
    }
  }, [root])
  async function run(action: Action, name = '') {
    setPending(true)
    try {
      await control(root, action, name)
    } catch (e) {
      toast.error(String(e))
    } finally {
      setPending(false)
    }
  }
  return {
    states,
    checks,
    logs,
    gap,
    connected,
    pending,
    run,
    clear: () => {
      setLogs([])
      setGap(false)
    },
    t,
  }
}
