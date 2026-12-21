import { render, screen } from '@/test/test-utils'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { open } from '@tauri-apps/plugin-dialog'
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }))
import App from './App'

// Tauri bindings are mocked globally in src/test/setup.ts

describe('App', () => {
  it('renders main window layout', () => {
    render(<App />)
    expect(
      screen.getByRole('heading', { name: /devdock/i })
    ).toBeInTheDocument()
  })

  it('opens a selected workspace', async () => {
    vi.mocked(open).mockResolvedValueOnce('D:/work/sample')
    render(<App />)
    const choose = () => {
      const [button] = screen.getAllByRole('button', {
        name: /choose project folder/i,
      })
      if (!button) throw new Error('Missing folder picker')
      fireEvent.click(button)
    }
    choose()
    expect(await screen.findByDisplayValue('sample')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add project' }))
    vi.mocked(open).mockResolvedValueOnce('D:/work/second')
    choose()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('heading', { name: 'sample' })).toBeInTheDocument()
    vi.mocked(open).mockResolvedValueOnce('D:/work/second')
    choose()
    fireEvent.click(await screen.findByRole('button', { name: 'Add project' }))
    fireEvent.click(screen.getByTitle('D:/work/sample'))
    expect(screen.getByRole('heading', { name: 'sample' })).toBeInTheDocument()
  })

  it('renders title bar with traffic light buttons', () => {
    render(<App />)
    // Find specifically the window control buttons in the title bar
    const titleBarButtons = screen
      .getAllByRole('button')
      .filter(
        button =>
          button.getAttribute('aria-label')?.includes('window') ||
          button.className.includes('window-control')
      )
    // Should have at least the window control buttons
    expect(titleBarButtons.length).toBeGreaterThan(0)
  })
})
