import { expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { render, screen } from '@/test/test-utils'
import { DiscoveryPanel } from './DiscoveryPanel'
import { open } from '@tauri-apps/plugin-dialog'

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))
vi.mock('@/services/discovery', async importOriginal => ({
  ...(await importOriginal<object>()),
  discover: async () => ({
    interpreters: ['D:/agent/python.exe'],
    compose: [],
    candidates: ['python', 'java'].map(kind => ({
      kind,
      service: {
        name: kind,
        directory: kind,
        command:
          kind === 'python'
            ? 'python -m uvicorn app.main:app'
            : 'java -jar demo.jar',
        dependencies: [],
      },
      prepare: '',
    })),
  }),
}))
it('imports only confirmed choices and preserves arguments when switching interpreters', async () => {
  const changed = vi.fn()
  render(<DiscoveryPanel root="D:/demo" existing={[]} onChange={changed} />)
  const picker = await screen.findByRole('combobox')
  expect(changed).not.toHaveBeenCalled()
  fireEvent.change(picker, { target: { value: 'D:/agent/python.exe' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /python/ }))
  expect(changed.mock.lastCall?.[0][0].command).toBe(
    '"D:/agent/python.exe" -m uvicorn app.main:app'
  )
  vi.mocked(open).mockResolvedValueOnce('D:/my env/python.exe')
  fireEvent.click(screen.getByText('Browse'))
  await screen.findByDisplayValue(
    '"D:/my env/python.exe" -m uvicorn app.main:app'
  )
  fireEvent.click(screen.getByText('Enter path'))
  fireEvent.change(screen.getByLabelText('Enter path'), {
    target: { value: 'D:/manual/python.exe' },
  })
  fireEvent.click(screen.getByText('Apply path'))
  fireEvent.click(screen.getByRole('checkbox', { name: /java/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /order shown/ }))
  expect(changed.mock.lastCall?.[0][0].command).toBe(
    '"D:/manual/python.exe" -m uvicorn app.main:app'
  )
  expect(changed.mock.lastCall?.[0][1].dependencies).toEqual(['python'])
})
