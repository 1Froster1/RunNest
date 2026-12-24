import { commands, unwrapResult } from '@/lib/tauri-bindings'

export type Action =
  | 'start'
  | 'restart'
  | 'stop'
  | 'inspect'
  | 'prepare'
  | 'cancel-prepare'
export interface CheckResult {
  state: 'passed' | 'failed' | 'unknown'
  reason: string
}
export interface Entry {
  id: number
  time: number
  service: string
  stream: string
  text: string
}
export interface Status {
  state: string
  pid: number | null
  exit: number | null
  reason: string
}
export interface Frame {
  states: Record<string, Status>
  logs: Entry[]
  gap: boolean
  cursor: number
  checks?: Record<string, CheckResult>
}

async function request(payload: object) {
  const data = JSON.parse(
    unwrapResult(await commands.workspaceRequest(JSON.stringify(payload)))
  )
  if (data.error) throw new Error(data.error)
  return data
}

export async function control(root: string, action: Action, name: string) {
  await request({ root, action, name, confirmed: action === 'prepare' })
}

export async function stream(
  root: string,
  cursor: number,
  signal: AbortSignal,
  receive: (frame: Frame) => void
) {
  const { port, token } = await request({ action: 'events' })
  if (!Number.isInteger(port)) throw new Error('Invalid endpoint')
  const response = await fetch('http://127.0.0.1:' + port + '/events', {
    signal,
    headers: {
      Authorization: 'Bearer ' + token,
      'X-Workspace': encodeURIComponent(root),
      'X-Cursor': String(cursor),
    },
  })
  if (!response.ok || !response.body) throw new Error('Stream unavailable')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      const blocks = buffer.split('\n\n')
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        const line = block.split('\n').find(l => l.startsWith('data: '))
        if (line) receive(JSON.parse(line.slice(6)))
      }
    }
  } finally {
    await reader.cancel()
  }
}
