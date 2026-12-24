import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from '@/components/ui/resizable'
import { TitleBar } from '@/components/titlebar/TitleBar'
import { LeftSideBar } from './LeftSideBar'
import { RightSideBar } from './RightSideBar'
import { MainWindowContent } from './MainWindowContent'
import { CommandPalette } from '@/components/command-palette/CommandPalette'
import { PreferencesDialog } from '@/components/preferences/PreferencesDialog'
import { Toaster } from 'sonner'
import { useTheme } from '@/hooks/use-theme'
import { useUIStore } from '@/store/ui-store'
import { useMainWindowEventListeners } from '@/hooks/useMainWindowEventListeners'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { open } from '@tauri-apps/plugin-dialog'
import { Button } from '@/components/ui/button'
import { FolderOpen, Plus } from 'lucide-react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import {
  requestWorkspace,
  type Workspace,
  type Service,
} from '@/services/workspaces'
import { DiscoveryPanel } from './DiscoveryPanel'
import { WorkspaceEditor, Notes } from './WorkspaceEditor'
import { toast } from 'sonner'

/**
 * Layout sizing configuration for resizable panels.
 * All values are percentages of total width.
 * Sidebar defaults + main default must equal 100.
 */
const LAYOUT = {
  leftSidebar: { default: 20, min: 15, max: 40 },
  rightSidebar: { default: 20, min: 15, max: 40 },
  main: { min: 30 },
} as const

// Main content default is calculated to ensure totals sum to 100%
const MAIN_CONTENT_DEFAULT =
  100 - LAYOUT.leftSidebar.default - LAYOUT.rightSidebar.default

export function MainWindow() {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const [imports, setImports] = useState<Service[]>([])
  const [name, setName] = useState('')
  const client = useQueryClient() //获取 React Query 的客户端对象，用来操作缓存数据。
  const key = ['workspaces']
  const query = useQuery({
    queryKey: key,
    queryFn: () => requestWorkspace({ action: 'list' }),
    retry: false,
    staleTime: Infinity,
  })
  const mutation = useMutation({
    mutationFn: requestWorkspace,
    onSuccess: data => {
      client.setQueryData(key, data)
      setDraft('')
    },
    onError: e => toast.error(String(e)),
  })
  const projects = query.data ?? [] //有值就用，没值才使用默认值
  const current = projects[0]
  const active = current?.root ?? '' //这里的 ?. 是可选链，current存在就用current root存在就用root。如果 current 不存在，不会报错，而是返回 undefined。
  const select = (root: string) => mutation.mutate({ action: 'select', root })
  async function save(project: Workspace) {
    await mutation.mutateAsync({ action: 'save', project })
  }
  const projectName = (path: string) => path.split(/[\\/]/).pop() || path
  async function chooseProject() {
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title: t('dock.add'),
      })
      if (!path) return //用户取消 结束函数
      /*
      检查选择的路径是否已经存在。
      === 严格对等 == 普通对等 1 == ‘1’ 也成立 因为会类型转换
      */
      const existing = projects
        .map(p => p.root)
        .find(
          item =>
            item === path ||
            (/^[A-Za-z]:/.test(path) &&
              item.toLowerCase() === path.toLowerCase())
        )
      if (existing) return select(existing)
      setImports([])
      setDraft(path)
      setName(projectName(path))
    } catch {
      toast.error(t('dock.error'))
    }
  }
  const { theme } = useTheme()
  const leftSidebarVisible = useUIStore(state => state.leftSidebarVisible)
  const rightSidebarVisible = useUIStore(state => state.rightSidebarVisible)

  // Set up global event listeners (keyboard shortcuts, etc.)
  useMainWindowEventListeners()

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden rounded-[var(--app-corner-radius)] bg-background">
      <TitleBar title={t('app.name')} />

      <div className="flex flex-1 overflow-hidden">
        <ResizablePanelGroup direction="horizontal">
          <ResizablePanel
            defaultSize={LAYOUT.leftSidebar.default}
            minSize={LAYOUT.leftSidebar.min}
            maxSize={LAYOUT.leftSidebar.max}
            className={cn(!leftSidebarVisible && 'hidden')}
          >
            <LeftSideBar className="gap-2 overflow-auto bg-muted/30 p-3">
              <h2 className="px-2 py-2 text-xs font-semibold text-muted-foreground">
                {t('dock.projects')}
              </h2>
              {projects.map(({ root: path, name: label }) => (
                <Button
                  key={path}
                  title={path}
                  aria-pressed={active === path}
                  variant={active === path ? 'secondary' : 'ghost'}
                  className="justify-start"
                  disabled={mutation.isPending}
                  onClick={() => select(path)}
                >
                  <FolderOpen />
                  <span className="truncate">{label}</span>
                </Button>
              ))}
              <Button
                variant="ghost"
                className="justify-start"
                disabled={!query.isSuccess || mutation.isPending}
                onClick={chooseProject}
              >
                <Plus />
                {t('dock.add')}
              </Button>
            </LeftSideBar>
          </ResizablePanel>

          <ResizableHandle className={cn(!leftSidebarVisible && 'hidden')} />

          <ResizablePanel
            defaultSize={MAIN_CONTENT_DEFAULT}
            minSize={LAYOUT.main.min}
          >
            <MainWindowContent>
              {current && !draft ? (
                <WorkspaceEditor
                  key={active}
                  project={current}
                  busy={mutation.isPending}
                  save={save}
                />
              ) : (
                <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-auto p-6 text-center">
                  {draft ? (
                    <form
                      className="my-auto grid w-full max-w-xl shrink-0 gap-4 text-start"
                      onSubmit={event => {
                        event.preventDefault()
                        if (!name.trim()) return
                        mutation.mutate({
                          action: 'save',
                          project: {
                            root: draft,
                            name: name.trim(),
                            note: '',
                            services: imports,
                          },
                        })
                      }}
                    >
                      <h1 className="text-xl font-semibold">
                        {t('dock.confirm')}
                      </h1>
                      <p className="break-all text-xs text-muted-foreground">
                        {draft}
                      </p>
                      <label>
                        {t('dock.name')}
                        <input
                          className="mt-2 w-full rounded-md border bg-background p-2"
                          value={name}
                          maxLength={80}
                          onChange={event => setName(event.target.value)}
                        />
                      </label>
                      <DiscoveryPanel
                        key={draft}
                        root={draft}
                        existing={[]}
                        onChange={setImports}
                      />
                      <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-2">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setDraft('')}
                        >
                          {t('dock.cancel')}
                        </Button>
                        <Button disabled={!name.trim() || mutation.isPending}>
                          {t('dock.confirm')}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <FolderOpen className="size-10 text-muted-foreground" />
                      <h1 className="max-w-full truncate text-2xl font-semibold">
                        {t('app.name')}
                      </h1>
                      <p className="text-sm text-muted-foreground">
                        {t(
                          query.isError
                            ? 'dock.offline'
                            : query.isPending
                              ? 'dock.loading'
                              : 'dock.intro'
                        )}
                      </p>
                      <Button
                        disabled={!query.isSuccess || mutation.isPending}
                        onClick={chooseProject}
                      >
                        <Plus />
                        {t('dock.add')}
                      </Button>
                      {query.isError && (
                        <>
                          <pre
                            role="alert"
                            className="max-h-40 max-w-full overflow-auto whitespace-pre-wrap break-all text-start text-xs text-destructive"
                          >
                            {String(query.error)}
                          </pre>
                          <Button onClick={() => query.refetch()}>
                            {t('dock.retry')}
                          </Button>
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
            </MainWindowContent>
          </ResizablePanel>

          <ResizableHandle className={cn(!rightSidebarVisible && 'hidden')} />

          <ResizablePanel
            defaultSize={LAYOUT.rightSidebar.default}
            minSize={LAYOUT.rightSidebar.min}
            maxSize={LAYOUT.rightSidebar.max}
            className={cn(!rightSidebarVisible && 'hidden')}
          >
            <RightSideBar className="gap-3 p-4">
              <h2 className="text-xs font-semibold text-muted-foreground">
                {t('dock.path')}
              </h2>
              <p className="break-all font-mono text-xs">{active}</p>
              {current && !draft && (
                <Notes
                  key={active}
                  project={current}
                  save={save}
                  busy={mutation.isPending}
                />
              )}
            </RightSideBar>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Global UI Components (hidden until triggered) */}
      <CommandPalette />
      <PreferencesDialog />
      <Toaster
        position="bottom-right"
        theme={
          theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : 'system'
        }
        className="toaster group"
        toastOptions={{
          classNames: {
            toast:
              'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
            description: 'group-[.toast]:text-muted-foreground',
            actionButton:
              'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
            cancelButton:
              'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
          },
        }}
      />
    </div>
  )
}
