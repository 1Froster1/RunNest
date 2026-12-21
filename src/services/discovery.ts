import { commands, unwrapResult } from '@/lib/tauri-bindings'
import type { Service } from './workspaces'

export interface Discovery {
  candidates: { kind: string; service: Service; prepare: string }[]
  compose: string[]
  interpreters: string[]
}

export async function discover(root: string): Promise<Discovery> {
  const result = JSON.parse(
    unwrapResult(
      await commands.workspaceRequest(
        JSON.stringify({ action: 'discover', root })
      )
    )
  )
  if (!result.candidates)
    throw new Error(result.error ?? 'Discovery unavailable')
  return result
}

export function pythonParts(command: string) {
  const match = command.match(/^(?:"([^"]+)"|(\S+))(\s.*|$)/)
  const path = match?.[1] || match?.[2] || ''
  if (!/(^|[\\/])python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(path)) return null
  return { path, args: match?.[3] ?? '' }
}
export function pythonCommand(path: string, args: string) {
  return (path === 'python' ? path : '"' + path + '"') + args
}
