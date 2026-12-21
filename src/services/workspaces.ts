import { commands, unwrapResult } from '@/lib/tauri-bindings'

export interface Service {
  name: string
  directory: string
  command: string
  port: number | null
  dependencies: string[]
  environment: Record<string, string>
}
export interface Workspace {
  root: string
  name: string
  note: string
  services: Service[]
}
export type Request =
  | { action: 'list' }
  | { action: 'select'; root: string }
  | { action: 'save'; project: Workspace }

export async function requestWorkspace(request: Request): Promise<Workspace[]> {
  const response = JSON.parse(
    unwrapResult(await commands.workspaceRequest(JSON.stringify(request)))
  )
  if (response.error) throw new Error(response.error)
  return response.projects
}
