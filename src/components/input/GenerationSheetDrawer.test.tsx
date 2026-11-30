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

function mockElementRect(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      width,
      height,
      top: 0,
      left: 0,
      bottom: height,
      right: width,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
  })
}

function mockElementHeight(el: HTMLElement, height: number) {
  mockElementRect(el, 600, height)
}

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    writable: true,
    value,
  })
  window.dispatchEvent(new Event('scroll'))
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
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 })
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2400 })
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

  it('生图按钮包含反馈动效类并在点击后触发瞬时 is-clicked 状态，且闭合态不裁剪外溢光晕', () => {
    useStore.setState({ prompt: '一只橘猫' })

    act(() => {
      root.render(<InputBar />)
    })

    const bar = container.querySelector('[data-input-bar]') as HTMLDivElement
    const card = bar.lastElementChild as HTMLDivElement
    const submitButton = container.querySelector('button[aria-label="生成图像"], button[aria-label="请先配置 API"]') as HTMLButtonElement
    expect(submitButton).toBeTruthy()
    expect(submitButton.className).toContain('generate-submit-btn')
    expect(submitButton.className).not.toContain('is-clicked')
    expect(card.className).not.toContain('overflow-hidden')

    act(() => {
      submitButton.click()
    })

    expect(submitButton.className).toContain('is-clicked')

    act(() => {
      vi.advanceTimersByTime(450)
    })

    expect(submitButton.className).not.toContain('is-clicked')
  })

  it('向下浏览时收缩生图参数栏，持续向下刷新 5s 倒计时，暂停 5s 后自动恢复展开', () => {
    useStore.setState({ prompt: '一只橘猫' })

    act(() => {
      root.render(<InputBar />)
    })

    const bar = container.querySelector('[data-input-bar]') as HTMLDivElement
    const card = bar.lastElementChild as HTMLDivElement
    const collapsedLayer = card.children[0] as HTMLDivElement
    const compactClip = collapsedLayer.children[0] as HTMLDivElement
    const submitButton = container.querySelector('button[aria-label="生成图像"], button[aria-label="请先配置 API"]') as HTMLButtonElement

    expect(card.dataset.compact).toBeUndefined()
    expect(bar.className).toContain('pointer-events-none')

    // 向下滚动超过阈值后收缩至右侧生图按钮
    act(() => {
      setScrollY(120)
    })

    expect(card.dataset.compact).toBe('true')
    expect(compactClip.getAttribute('aria-hidden')).toBe('true')
    expect(submitButton.disabled).toBe(false)

    // 3s 后继续向下浏览应刷新 5s 计时器
    act(() => {
      vi.advanceTimersByTime(3000)
      setScrollY(240)
    })
    expect(card.dataset.compact).toBe('true')

    // 距上次向下滚动过去 4.9s 仍保持收缩
    act(() => {
      vi.advanceTimersByTime(4900)
    })
    expect(card.dataset.compact).toBe('true')

    // 暂停满 5s 后自动恢复展开
    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(card.dataset.compact).toBeUndefined()
    expect(compactClip.getAttribute('aria-hidden')).toBe('false')
  })

  it('向上浏览立即展开生图参数栏，触底回弹越界不误触展开', () => {
    act(() => {
      root.render(<InputBar />)
    })

    const bar = container.querySelector('[data-input-bar]') as HTMLDivElement
    const card = bar.lastElementChild as HTMLDivElement

    act(() => {
      setScrollY(600)
    })
    expect(card.dataset.compact).toBe('true')

    // 模拟触底回弹（maxScroll = 2400 - 800 = 1600）：越界到 1630 再回弹到 1600 不应误判向上浏览
    act(() => {
      setScrollY(1630)
      setScrollY(1600)
    })
    expect(card.dataset.compact).toBe('true')

    // 真正向上滚动立即解除收缩态并取消 5s 计时
    act(() => {
      setScrollY(1560)
    })
    expect(card.dataset.compact).toBeUndefined()
  })

  it('支持弹簧动画收缩/扩张，并在快速上下切换时从当前位置优雅打断折返', () => {
    const onClose = vi.fn()
    const renderCompact = (compact: boolean, open = false) => {
      root.render(
        <GenerationSheetDrawer
          open={open}
          onClose={onClose}
          compact={compact}
          collapsedContent={<button type="button">生图参数</button>}
          footerHint={<span>按 Enter 提交</span>}
          actionButton={<button type="button" aria-label="生成图像">→</button>}
        >
          <div>展开内容</div>
        </GenerationSheetDrawer>,
      )
    }

    act(() => renderCompact(false))

    const card = container.firstElementChild as HTMLDivElement
    const collapsedLayer = card.children[0] as HTMLDivElement
    const compactClip = collapsedLayer.children[0] as HTMLDivElement
    const compactInner = compactClip.children[0] as HTMLDivElement
    const actionWrap = card.children[2] as HTMLDivElement

    mockElementRect(card, 600, 56)
    mockElementRect(collapsedLayer, 600, 56)
    mockElementRect(compactClip, 544, 44)
    mockElementRect(actionWrap, 40, 40)

    // 开始向下收缩
    act(() => renderCompact(true))
    expect(card.dataset.compact).toBe('true')
    expect(card.className).toContain('is-compact-morphing')

    // 推进约 6 帧（~96ms）到运动中段
    act(() => {
      vi.advanceTimersByTime(96)
    })
    const midShrinkWidth = parseFloat(card.style.width)
    expect(midShrinkWidth).toBeGreaterThan(56)
    expect(midShrinkWidth).toBeLessThan(580)
    expect(parseFloat(compactInner.style.opacity)).toBeLessThan(1)

    // 在收缩中途立即向上切换：从当前 midShrinkWidth 折返扩张，不跳变回 56px
    act(() => renderCompact(false))
    const immediateReverseWidth = parseFloat(card.style.width)
    expect(Math.abs(immediateReverseWidth - midShrinkWidth)).toBeLessThan(20)

    act(() => {
      vi.advanceTimersByTime(112)
    })
    const expandingWidth = parseFloat(card.style.width)
    expect(expandingWidth).toBeGreaterThan(midShrinkWidth)

    // 再次快速打断：在扩张中途切回收缩
    act(() => renderCompact(true))
    act(() => {
      vi.advanceTimersByTime(950)
    })

    // 最终稳定在圆形收纳态且不裁剪提交按钮外溢光晕
    expect(card.dataset.compact).toBe('true')
    expect(card.style.width).toBe('56px')
    expect(card.style.borderRadius).toBe('9999px')
    expect(actionWrap.style.bottom).toBe('8px')
    expect(actionWrap.style.right).toBe('8px')
    expect(card.className).toContain('is-compact')
    expect(card.className).not.toContain('overflow-hidden')
    expect(compactClip.className).toContain('invisible')

    // 扩张回到原位并结算释放内联宽度
    act(() => renderCompact(false))
    act(() => {
      vi.advanceTimersByTime(950)
    })
    expect(card.dataset.compact).toBeUndefined()
    expect(card.style.width).toBe('')
    expect(card.style.borderRadius).toBe('')
    expect(card.style.transform).toBe('')
  })

  it('强制减动效开启时直接切换收缩态，打开参数抽屉时立即复位横向收缩', () => {
    useStore.setState((state) => ({
      settings: { ...state.settings, respectReducedMotion: true },
    }))
    const onClose = vi.fn()
    const renderCompact = (compact: boolean, open = false) => {
      root.render(
        <GenerationSheetDrawer
          open={open}
          onClose={onClose}
          compact={compact}
          collapsedContent={<button type="button">生图参数</button>}
          footerHint={<span>按 Enter 提交</span>}
          actionButton={<button type="button" aria-label="生成图像">→</button>}
        >
          <div>展开内容</div>
        </GenerationSheetDrawer>,
      )
    }

    act(() => renderCompact(false))

    const card = container.firstElementChild as HTMLDivElement
    const collapsedLayer = card.children[0] as HTMLDivElement
    const compactClip = collapsedLayer.children[0] as HTMLDivElement
    const actionWrap = card.children[2] as HTMLDivElement
    mockElementRect(card, 600, 56)
    mockElementRect(collapsedLayer, 600, 56)
    mockElementRect(compactClip, 544, 44)
    mockElementRect(actionWrap, 40, 40)

    // 减动效模式立即进入最终收纳态，无需等待 rAF
    act(() => renderCompact(true))
    expect(card.className).toContain('is-compact')
    expect(card.className).not.toContain('is-compact-morphing')
    expect(card.style.width).toBe('56px')
    expect(card.style.borderRadius).toBe('9999px')

    // 抽屉打开时立即清理横向收缩样式恢复全宽
    act(() => renderCompact(true, true))
    expect(card.dataset.compact).toBeUndefined()
    expect(card.style.width).toBe('')
    expect(card.style.borderRadius).toBe('')
  })
})
