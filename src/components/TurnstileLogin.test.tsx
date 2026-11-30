// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getBackendSessionMock = vi.fn<() => Promise<{ authenticated: boolean; csrfToken?: string; turnstileSiteKey?: string }>>()
const loginBackendMock = vi.fn<(password: string, turnstileToken?: string) => Promise<{ authenticated: boolean; csrfToken?: string }>>()

vi.mock('../store', async () => {
  const actual = await vi.importActual<typeof import('../store')>('../store')
  return {
    ...actual,
    initStore: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('../lib/backendApi', async () => {
  const actual = await vi.importActual<typeof import('../lib/backendApi')>('../lib/backendApi')
  return {
    ...actual,
    getBackendSession: () => getBackendSessionMock(),
    loginBackend: (password: string, turnstileToken?: string) => loginBackendMock(password, turnstileToken),
  }
})

vi.mock('./Header', () => ({ default: () => <div data-testid="workspace-header" /> }))
vi.mock('./SearchBar', () => ({ default: () => null }))
vi.mock('./TaskGrid', () => ({ default: () => null }))
vi.mock('./InputBar', () => ({ default: () => null }))
vi.mock('./BackToTopButton', () => ({ default: () => null }))
vi.mock('./DetailModal', () => ({ default: () => null }))
vi.mock('./Lightbox', () => ({ default: () => null }))
vi.mock('./SettingsModal', () => ({ default: () => null }))
vi.mock('./ConfirmDialog', () => ({ default: () => null }))
vi.mock('./SupportPromptModal', () => ({ default: () => null }))
vi.mock('./FavoriteCollections', () => ({
  FavoriteCollectionPickerModal: () => null,
  FavoriteCollectionsView: () => null,
  ManageCollectionsModal: () => null,
}))
vi.mock('./Toast', () => ({ default: () => null }))
vi.mock('./MaskEditorModal', () => ({ default: () => null }))
vi.mock('./ImageContextMenu', () => ({ default: () => null }))
vi.mock('./BackendSyncGate', () => ({ default: () => null }))

import App from '../App'
import type { TurnstileRenderOptions } from './TurnstileWidget'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('Login page Cloudflare Turnstile integration', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.clearAllMocks()
    delete window.turnstile
    document.head.querySelectorAll('script[data-cf-turnstile-script="true"]').forEach((el) => el.remove())
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    delete window.turnstile
    document.head.querySelectorAll('script[data-cf-turnstile-script="true"]').forEach((el) => el.remove())
  })

  it('未配置 Turnstile 时不加载外部脚本，直接凭令牌登录', async () => {
    getBackendSessionMock.mockResolvedValue({ authenticated: false })
    loginBackendMock.mockResolvedValue({ authenticated: true, csrfToken: 'csrf-1' })

    act(() => {
      root.render(<App />)
    })
    await flushMicrotasks()

    expect(document.head.querySelector('script[data-cf-turnstile-script="true"]')).toBeNull()
    expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull()

    const input = container.querySelector('#workspace-token') as HTMLInputElement
    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement
    expect(button.disabled).toBe(true)

    act(() => {
      setInputValue(input, 'my-secret')
    })
    expect(button.disabled).toBe(false)

    await act(async () => {
      container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })

    expect(loginBackendMock).toHaveBeenCalledWith('my-secret', undefined)
    expect(container.querySelector('[data-testid="workspace-header"]')).not.toBeNull()
  })

  it('启用 Turnstile 时动态加载脚本、阻塞未验证提交，并在登录失败后重置一次性令牌', async () => {
    getBackendSessionMock.mockResolvedValue({ authenticated: false, turnstileSiteKey: '0xTEST_SITE_KEY' })
    loginBackendMock
      .mockRejectedValueOnce(new Error('口令错误'))
      .mockResolvedValueOnce({ authenticated: true, csrfToken: 'csrf-2' })

    let capturedOptions: TurnstileRenderOptions | undefined
    const resetMock = vi.fn()
    const removeMock = vi.fn()
    const renderMock = vi.fn((_el: HTMLElement, options: TurnstileRenderOptions) => {
      capturedOptions = options
      return 'widget-1'
    })

    act(() => {
      root.render(<App />)
    })
    await flushMicrotasks()

    const script = document.head.querySelector('script[data-cf-turnstile-script="true"]') as HTMLScriptElement
    expect(script).not.toBeNull()
    expect(script.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')

    window.turnstile = {
      render: renderMock,
      reset: resetMock,
      remove: removeMock,
    }
    act(() => {
      script.dispatchEvent(new Event('load'))
    })
    await flushMicrotasks()

    expect(renderMock).toHaveBeenCalledTimes(1)
    expect(capturedOptions?.sitekey).toBe('0xTEST_SITE_KEY')
    expect(capturedOptions?.action).toBe('login')
    expect(capturedOptions?.theme).toBe('auto')
    expect(capturedOptions?.size).toBe('flexible')

    const input = container.querySelector('#workspace-token') as HTMLInputElement
    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement

    // 仅填写口令但未通过 Turnstile 时不可提交
    act(() => {
      setInputValue(input, 'wrong-pass')
    })
    expect(button.disabled).toBe(true)

    // Turnstile 回调签发令牌后允许提交
    act(() => {
      ;(capturedOptions?.callback as (token: string) => void)('cf-tok-1')
    })
    expect(button.disabled).toBe(false)

    // 登录失败后清空令牌并调用 turnstile.reset(widgetId)
    await act(async () => {
      container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })

    expect(loginBackendMock).toHaveBeenNthCalledWith(1, 'wrong-pass', 'cf-tok-1')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('口令错误')
    expect(resetMock).toHaveBeenCalledWith('widget-1')
    expect(button.disabled).toBe(true)

    // 过期回调也会清空令牌
    act(() => {
      ;(capturedOptions?.callback as (token: string) => void)('cf-tok-expired')
    })
    expect(button.disabled).toBe(false)
    act(() => {
      ;(capturedOptions?.['expired-callback'] as () => void)()
    })
    expect(button.disabled).toBe(true)

    // 重新签发新令牌并输入正确口令后成功进入工作区，并销毁 widget
    act(() => {
      setInputValue(input, 'right-pass')
      ;(capturedOptions?.callback as (token: string) => void)('cf-tok-2')
    })
    await act(async () => {
      container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })

    expect(loginBackendMock).toHaveBeenNthCalledWith(2, 'right-pass', 'cf-tok-2')
    expect(container.querySelector('[data-testid="workspace-header"]')).not.toBeNull()
    expect(removeMock).toHaveBeenCalledWith('widget-1')
  })

  it('Turnstile 脚本加载失败时显示重试提示并允许重新加载', async () => {
    getBackendSessionMock.mockResolvedValue({ authenticated: false, turnstileSiteKey: '0xTEST_SITE_KEY' })

    act(() => {
      root.render(<App />)
    })
    await flushMicrotasks()

    const firstScript = document.head.querySelector('script[data-cf-turnstile-script="true"]') as HTMLScriptElement
    act(() => {
      firstScript.dispatchEvent(new Event('error'))
    })
    await flushMicrotasks()

    expect(container.textContent).toContain('人机验证组件加载失败')
    const retryBtn = Array.from(container.querySelectorAll('button')).find((btn) => btn.textContent === '重试')
    expect(retryBtn).toBeDefined()

    const renderMock = vi.fn(() => 'widget-retry')
    act(() => {
      retryBtn?.click()
    })
    await flushMicrotasks()

    const secondScript = document.head.querySelector('script[data-cf-turnstile-script="true"]') as HTMLScriptElement
    expect(secondScript).not.toBeNull()
    window.turnstile = {
      render: renderMock,
      reset: vi.fn(),
      remove: vi.fn(),
    }
    act(() => {
      secondScript.dispatchEvent(new Event('load'))
    })
    await flushMicrotasks()

    expect(renderMock).toHaveBeenCalledTimes(1)
  })
})
