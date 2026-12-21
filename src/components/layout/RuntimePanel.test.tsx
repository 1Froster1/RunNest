import { fireEvent, waitFor } from '@testing-library/react'
import { render, screen } from '@/test/test-utils'
import { expect, it, vi } from 'vitest'
import { WorkspaceEditor } from './WorkspaceEditor'
import { control, type Frame } from '@/services/runtime'

vi.mock('@/services/runtime', () => ({
  control: vi.fn(),
  stream: async (
    _root: string,
    _cursor: number,
    _signal: AbortSignal,
    receive: (frame: Frame) => void
  ) => {
    receive({
      cursor: 2,
      gap: true,
      states: { api: { pid: 123, exit: null, state: 'running', reason: '' } },
      logs: [
        { id: 1, time: 1, service: 'api', stream: 'stdout', text: 'ready now' },
        {
          id: 2,
          time: 2,
          service: 'web',
          stream: 'stderr',
          text: 'missing file',
        },
      ],
    })
  },
}))
it('routes commands and filters or clears logs without stopping the service', async () => {
  const services = ['api', 'web'].map(name => ({
    name,
    directory: '.',
    dependencies: [],
    port: null,
    environment: {},
    command: 'demo',
  }))
  render(
    <WorkspaceEditor
      project={{ root: 'D:/test', services, note: '', name: 'test' }}
      busy={false}
      save={vi.fn()}
    />
  )
  expect(await screen.findByText(/PID 123/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
  await waitFor(() =>
    expect(control).toHaveBeenCalledWith('D:/test', 'restart', 'api')
  )
  fireEvent.change(screen.getByPlaceholderText('Search logs'), {
    target: { value: 'missing' },
  })
  expect(screen.queryByText(/ready now/)).toBeNull()
  expect(screen.getByText(/missing file/)).toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'api' } })
  expect(screen.queryByText(/missing file/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  fireEvent.change(screen.getByPlaceholderText('Search logs'), {
    target: { value: '' },
  })
  expect(screen.queryByText(/ready now/)).toBeNull()
  expect(control).toHaveBeenCalledTimes(1)
})
