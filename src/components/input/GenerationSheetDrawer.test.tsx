// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useStore } from '../../store'
import { useCloseOnEscape } from '../../hooks/useCloseOnEscape'
import GenerationSheetDrawer from './GenerationSheetDrawer'
import Header from '../Header'
import InputBar from '../InputBar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mockMatchMedia(matches = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

function mockElementHeight(el: HTMLElement, height: number) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      width: 600,
      height,
      top: 0,
      left: 0,
      bottom: height,
      right: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
  })
}

describe('GenerationSheetDrawer', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    })
    vi.useFakeTimers()
    mockMatchMedia(false)
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
    document.body.replaceChildren()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    useStore.setState((state) => ({
      prompt: '',
      inputImages: [],
      maskDraft: null,
      tasks: [],
      selectedTaskIds: [],
      selectedFavoriteCollectionIds: [],
      settings: { ...state.settings, respectReducedMotion: false },
    }))
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('以同一边框容器向上弹性扩张并交叉淡入淡出内容，且不包含抽屉关闭 × 号', () => {
    const onClose = vi.fn()
    const onElevatedChange = vi.fn()

    const renderDrawer = (open: boolean) => {
      root.render(
        <GenerationSheetDrawer
          open={open}
          onClose={onClose}
          onElevatedChange={onElevatedChange}
          collapsedContent={<button type="button">生图参数</button>}
          footerHint={<span>按 Enter 提交</span>}
          actionButton={<button type="button" aria-label="发送">→</button>}
        >
          <div>展开内容</div>
        </GenerationSheetDrawer>,
      )
    }

    act(() => renderDrawer(false))

    const card = container.firstElementChild as HTMLDivElement
    const collapsedLayer = card.children[0] as HTMLDivElement
    const expandedLayer = card.children[1] as HTMLDivElement

    expect(container.querySelector('[aria-label="关闭生图参数"]')).toBeNull()
    expect(collapsedLayer.className).toContain('opacity-100')
    expect(expandedLayer.className).toContain('opacity-0')
    expect(onElevatedChange).toHaveBeenLastCalledWith(false)

    // 模拟真实布局高度：折叠态 52px，展开态 320px
    mockElementHeight(collapsedLayer, 52)
    mockElementHeight(expandedLayer, 320)

    act(() => renderDrawer(true))

    expect(card.getAttribute('role')).toBe('dialog')
    expect(card.style.height).toBe('320px')
    expect(card.style.transition).toContain('cubic-bezier(0.32, 1.14, 0.36, 1)')
    expect(collapsedLayer.className).toContain('opacity-0')
    expect(expandedLayer.className).toContain('opacity-100')
    expect(onElevatedChange).toHaveBeenLastCalledWith(true)

    act(() => {
      vi.advanceTimersByTime(520)
    })

    // 展开过渡完成后释放固定高度以适应输入内容变化
    expect(card.style.height).toBe('')
    expect(card.style.transition).toBe('')

    mockElementHeight(card, 320)

    act(() => renderDrawer(false))

    expect(card.style.height).toBe('52px')
    expect(card.style.transition).toContain('cubic-bezier(0.32, 0.72, 0, 1)')
    expect(collapsedLayer.className).toContain('opacity-100')
    expect(expandedLayer.className).toContain('opacity-0')
    // 弹回期间保持 elevated，结束后回落
    expect(onElevatedChange).toHaveBeenLastCalledWith(true)

    act(() => {
      vi.advanceTimersByTime(440)
    })

    expect(card.style.height).toBe('')
    expect(expandedLayer.className).toContain('absolute')
    expect(expandedLayer.className).toContain('invisible')
    expect(expandedLayer.className).toContain('opacity-0')
    expect(collapsedLayer.className).toContain('relative')
    expect(onElevatedChange).toHaveBeenLastCalledWith(false)
  })

  it('Header 已移除安装为应用与操作指南按钮，仅保留设置按钮', () => {
    act(() => {
      root.render(<Header />)
    })

    expect(container.querySelector('[aria-label="安装为应用"]')).toBeNull()
    expect(container.querySelector('[aria-label="操作指南"]')).toBeNull()
    expect(container.querySelector('[aria-label="设置"]')).toBeTruthy()
  })

  it('点击遮罩或按 Escape 关闭展开卡片，且尊重顶层弹窗的 Escape 栈', () => {
    const onDrawerClose = vi.fn()
    const onTopModalClose = vi.fn()

    function Harness({ topOpen }: { topOpen: boolean }) {
      useCloseOnEscape(topOpen, onTopModalClose)
      return (
        <GenerationSheetDrawer
          open={true}
          onClose={onDrawerClose}
          collapsedContent={<button type="button">生图参数</button>}
          footerHint={<span>按 Enter 提交</span>}
          actionButton={<button type="button" aria-label="发送">→</button>}
        >
          <div>内容</div>
        </GenerationSheetDrawer>
      )
    }

    act(() => {
      root.render(<Harness topOpen={true} />)
    })

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onTopModalClose).toHaveBeenCalledTimes(1)
    expect(onDrawerClose).not.toHaveBeenCalled()

    act(() => {
      root.render(<Harness topOpen={false} />)
    })

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onDrawerClose).toHaveBeenCalledTimes(1)

    const backdrop = document.body.querySelector('[aria-hidden="true"].fixed.inset-0') as HTMLDivElement
    expect(backdrop).toBeTruthy()
    act(() => {
      backdrop.click()
    })
    expect(onDrawerClose).toHaveBeenCalledTimes(2)
  })

  it('InputBar 展开后只保留清空文本的 × 号与原本的圆形发送按钮，并移除方形生成按钮', () => {
    useStore.setState({ prompt: '一只橘猫' })

    act(() => {
      root.render(<InputBar />)
    })

    const bar = container.querySelector('[data-input-bar]') as HTMLDivElement
    const trigger = container.querySelector('[aria-label="打开生图参数抽屉"]') as HTMLButtonElement
    expect(bar.className).toContain('z-30')
    expect(trigger).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    // 只有一个圆形提交按钮，不存在抽屉内的方形“生成图像/前往配置 API”按钮与抽屉关闭 × 号
    expect(container.querySelector('[aria-label="关闭生图参数"]')).toBeNull()
    const submitButtons = container.querySelectorAll('button[aria-label="生成图像"], button[aria-label="遮罩编辑"], button[aria-label="请先配置 API"]')
    expect(submitButtons).toHaveLength(1)
    expect(submitButtons[0].className).toContain('rounded-full')

    const clearPromptBtn = container.querySelector('[aria-label="清空文本"]') as HTMLButtonElement
    expect(clearPromptBtn).toBeTruthy()

    // 点击生图参数，边框容器直接向上展开
    act(() => {
      trigger.click()
    })

    const dialog = container.querySelector('[role="dialog"]') as HTMLDivElement
    expect(dialog).toBeTruthy()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(bar.className).toContain('z-[65]')
    expect(container.querySelectorAll('button[aria-label="生成图像"], button[aria-label="遮罩编辑"], button[aria-label="请先配置 API"]')).toHaveLength(1)

    // 清空文本按钮依然有效
    act(() => {
      clearPromptBtn.click()
    })
    expect(useStore.getState().prompt).toBe('')

    // 点击外部遮罩可弹回
    const backdrop = document.body.querySelector('[aria-hidden="true"].fixed.inset-0') as HTMLDivElement
    act(() => {
      backdrop.click()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })
})
