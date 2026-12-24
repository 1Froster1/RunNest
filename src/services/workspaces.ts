import { commands, unwrapResult } from '@/lib/tauri-bindings'

export interface Service {
  name: string
  directory: string
  command: string
  port: number | null
  dependencies: string[]
  environment: Record<string, string>
}
export interface EnvironmentCheck {
  id: string
  name: string
  service: string
  type: 'file' | 'directory' | 'command'
  target: string
  blocking: boolean
  tasks: string[]
}
export interface PreparationTask {
  id: string
  name: string
  command: string
  directory: string
  environment: Record<string, string>
  timeout: number
  successCode: number
  checks: string[]
}
export interface Workspace {
  root: string
  name: string
  note: string
  services: Service[]
  checks?: EnvironmentCheck[]
  tasks?: PreparationTask[]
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
