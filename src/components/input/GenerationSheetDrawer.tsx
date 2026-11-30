import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useCloseOnEscape } from '../../hooks/useCloseOnEscape'
import { useReduceMotion } from '../../hooks/useReduceMotion'

type DrawerPhase = 'closed' | 'opening' | 'open' | 'closing'
type CompactPhase = 'expanded' | 'morphing' | 'compact'

interface CompactMetrics {
  fullWidth: number
  naturalHeight: number
  compactSize: number
  borderY: number
  expandedRadius: number
  expandedInnerWidth: number
  nonContentWidth: number
  btnW: number
  btnH: number
  expandedBtnBottom: number
  expandedBtnRight: number
}

interface GenerationSheetDrawerProps {
  open: boolean
  onClose: () => void
  onElevatedChange?: (elevated: boolean) => void
  compact?: boolean
  cardRef?: RefObject<HTMLDivElement | null>
  collapsedContent: ReactNode
  footerHint: ReactNode
  actionButton: ReactNode
  children: ReactNode
}

const OPEN_DURATION_MS = 440
const CLOSE_DURATION_MS = 360
const OPEN_EASING = 'cubic-bezier(0.32, 1.14, 0.36, 1)'
const CLOSE_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const OPEN_TRANSITION = `height ${OPEN_DURATION_MS}ms ${OPEN_EASING}, border-radius 380ms cubic-bezier(0.16, 1, 0.3, 1), background-color 300ms ease, box-shadow 360ms ease`
const CLOSE_TRANSITION = `height ${CLOSE_DURATION_MS}ms ${CLOSE_EASING}, border-radius ${CLOSE_DURATION_MS}ms ${CLOSE_EASING}, background-color 280ms ease, box-shadow 300ms ease`

// 横向收缩/扩张物理弹簧参数（与抽屉 ~360-440ms 的优雅节奏对齐，轻欠阻尼且可被反向滚动瞬时打断）
const MIN_COMPACT_SIZE = 56
const EXPAND_SPRING_STIFFNESS = 160
const EXPAND_SPRING_DAMPING = 17.7
const COLLAPSE_SPRING_STIFFNESS = 190
const COLLAPSE_SPRING_DAMPING = 19.8

const EMPTY_METRICS: CompactMetrics = {
  fullWidth: 0,
  naturalHeight: 0,
  compactSize: 0,
  borderY: 0,
  expandedRadius: 27,
  expandedInnerWidth: 0,
  nonContentWidth: 0,
  btnW: 40,
  btnH: 40,
  expandedBtnBottom: 6,
  expandedBtnRight: 8,
}

/*
 * 生图参数变形卡片容器：
 * 1. 点击后自身边框从底部操作条弹性向上扩张，折叠态与展开态内容交叉淡入淡出
 * 2. 向下浏览时其余区域弹性收缩至右侧生图按钮，向上浏览或暂停 5s 后弹性扩张回原位
 *
 * 药丸↔圆形按钮收缩扩张动效参考：
 * From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/thin-duck-22
 * MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)
 */
export default function GenerationSheetDrawer({
  open,
  onClose,
  onElevatedChange,
  compact = false,
  cardRef,
  collapsedContent,
  footerHint,
  actionButton,
  children,
}: GenerationSheetDrawerProps) {
  const reduceMotion = useReduceMotion()
  const [prevOpen, setPrevOpen] = useState(open)
  const [phase, setPhase] = useState<DrawerPhase>(open ? 'open' : 'closed')
  if (open !== prevOpen) {
    setPrevOpen(open)
    setPhase(open ? 'opening' : 'closing')
  }

  const elevated = open || phase === 'closing'
  const effectiveCompact = !elevated && compact
  const [prevCompact, setPrevCompact] = useState(effectiveCompact)
  const [compactPhase, setCompactPhase] = useState<CompactPhase>(effectiveCompact ? 'compact' : 'expanded')
  if (elevated && compactPhase !== 'expanded') {
    setCompactPhase('expanded')
  }
  if (effectiveCompact !== prevCompact) {
    setPrevCompact(effectiveCompact)
    if (!elevated) setCompactPhase('morphing')
  }

  const isSettledClosed = phase === 'closed'
  const isSettledOpen = phase === 'open'
  const isCompactMorphing = !elevated && compactPhase === 'morphing'
  const isSettledCompact = !elevated && compactPhase === 'compact'
  const isCompactActive = isCompactMorphing || isSettledCompact

  const internalCardRef = useRef<HTMLDivElement>(null)
  const resolvedCardRef = cardRef ?? internalCardRef
  const collapsedRef = useRef<HTMLDivElement>(null)
  const compactClipRef = useRef<HTMLDivElement>(null)
  const compactInnerRef = useRef<HTMLDivElement>(null)
  const expandedRef = useRef<HTMLDivElement>(null)
  const actionButtonWrapRef = useRef<HTMLDivElement>(null)
  const settleTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(false)

  const compactPhaseRef = useRef<CompactPhase>(compactPhase)
  compactPhaseRef.current = compactPhase
  const compactMorphMountedRef = useRef(false)
  const compactRafRef = useRef<number | null>(null)
  const compactLastTimeRef = useRef(0)
  const compactSpringRef = useRef({ x: effectiveCompact ? 0 : 1, v: 0, target: effectiveCompact ? 0 : 1 })
  const compactMetricsRef = useRef<CompactMetrics>({ ...EMPTY_METRICS })

  useCloseOnEscape(open, onClose)

  useEffect(() => {
    onElevatedChange?.(elevated)
  }, [elevated, onElevatedChange])

  useEffect(() => {
    if (open) return
    const active = document.activeElement
    if (active instanceof HTMLElement && expandedRef.current?.contains(active)) {
      active.blur()
    }
  }, [open])

  // 收缩隐藏左侧参数触发区前移出内部焦点，避免 aria-hidden 后代保留焦点
  useEffect(() => {
    if (!effectiveCompact) return
    const active = document.activeElement
    if (active instanceof HTMLElement && compactClipRef.current?.contains(active)) {
      active.blur()
    }
  }, [effectiveCompact])

  const cancelCompactFrame = useCallback(() => {
    if (compactRafRef.current != null) {
      window.cancelAnimationFrame(compactRafRef.current)
      compactRafRef.current = null
    }
  }, [])

  const clearCompactStyles = useCallback(() => {
    const card = resolvedCardRef.current
    const compactInner = compactInnerRef.current
    const actionWrap = actionButtonWrapRef.current
    if (card) {
      card.style.width = ''
      card.style.height = ''
      card.style.borderRadius = ''
      card.style.transform = ''
      card.style.willChange = ''
    }
    if (compactInner) {
      compactInner.style.width = ''
      compactInner.style.flexShrink = ''
      compactInner.style.opacity = ''
      compactInner.style.transform = ''
      compactInner.style.willChange = ''
    }
    if (actionWrap) {
      actionWrap.style.bottom = ''
      actionWrap.style.right = ''
    }
  }, [resolvedCardRef])

  const measureCompactMetrics = useCallback(() => {
    const card = resolvedCardRef.current
    const collapsed = collapsedRef.current
    const compactClip = compactClipRef.current
    const actionWrap = actionButtonWrapRef.current
    if (!card || !collapsed || !compactClip || !actionWrap) return

    const cardRect = card.getBoundingClientRect()
    const collapsedRect = collapsed.getBoundingClientRect()
    const clipRect = compactClip.getBoundingClientRect()
    const btnRect = actionWrap.getBoundingClientRect()
    const cardStyle = window.getComputedStyle(card)
    const actionStyle = window.getComputedStyle(actionWrap)

    const borderY = Math.max(0, card.offsetHeight - card.clientHeight)
    const naturalHeight = collapsedRect.height > 0 ? collapsedRect.height + borderY : cardRect.height
    const compactSize = naturalHeight > 0 ? Math.max(MIN_COMPACT_SIZE, naturalHeight) : 0
    const fullWidth = cardRect.width
    const expandedInnerWidth = clipRect.width
    const nonContentWidth = Math.max(0, fullWidth - expandedInnerWidth)
    const parsedRadius = parseFloat(cardStyle.borderTopLeftRadius)
    const expandedRadius = Number.isFinite(parsedRadius) && parsedRadius > 0
      ? parsedRadius
      : window.innerWidth >= 640 ? 27 : 16
    const parsedBottom = parseFloat(actionStyle.bottom)
    const parsedRight = parseFloat(actionStyle.right)

    compactMetricsRef.current = {
      fullWidth,
      naturalHeight,
      compactSize,
      borderY,
      expandedRadius,
      expandedInnerWidth,
      nonContentWidth,
      btnW: btnRect.width > 0 ? btnRect.width : 40,
      btnH: btnRect.height > 0 ? btnRect.height : 40,
      expandedBtnBottom: Number.isFinite(parsedBottom) ? parsedBottom : 6,
      expandedBtnRight: Number.isFinite(parsedRight) ? parsedRight : 8,
    }
  }, [resolvedCardRef])

  const applyCompactProgress = useCallback((x: number, settled = false) => {
    const card = resolvedCardRef.current
    const compactInner = compactInnerRef.current
    const actionWrap = actionButtonWrapRef.current
    const m = compactMetricsRef.current
    if (!card || !compactInner || !actionWrap || m.compactSize <= 0 || m.fullWidth <= 0) return

    const clamped = Math.max(0, Math.min(1, x))
    const overshoot = x - clamped

    const width = m.compactSize + (m.fullWidth - m.compactSize) * clamped
    const circleRadius = m.compactSize / 2
    const radius = circleRadius + (m.expandedRadius - circleRadius) * clamped

    card.style.width = `${width.toFixed(2)}px`
    if (m.compactSize > m.naturalHeight) {
      const height = m.compactSize + (m.naturalHeight - m.compactSize) * clamped
      card.style.height = `${height.toFixed(2)}px`
    } else if (!settled) {
      card.style.height = `${m.compactSize.toFixed(2)}px`
    } else {
      card.style.height = ''
    }
    card.style.borderRadius = settled && clamped === 0 ? '9999px' : `${radius.toFixed(2)}px`

    if (!settled && Math.abs(overshoot) > 0.0005) {
      // 过冲期间施加轻量体积守恒挤压/拉伸，避免宽度负向越界裁切内部圆形按钮
      const bounce = overshoot < 0
        ? Math.min(0.08, Math.abs(overshoot) * 1.25)
        : Math.min(0.02, overshoot * 0.3)
      const scaleX = overshoot < 0 ? 1 - bounce : 1 + bounce
      const scaleY = overshoot < 0 ? 1 + bounce * 0.85 : 1 - bounce * 0.7
      card.style.transform = `scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`
    } else {
      card.style.transform = ''
    }
    card.style.willChange = settled ? '' : 'width, border-radius, transform'

    if (settled && clamped === 0) {
      compactInner.style.width = ''
      compactInner.style.flexShrink = ''
      compactInner.style.opacity = '0'
      compactInner.style.transform = ''
      compactInner.style.willChange = ''
    } else {
      // 运动中锁定内容容器展开宽度，防止宽度收窄时文字反复折行闪烁
      compactInner.style.width = `${m.expandedInnerWidth.toFixed(2)}px`
      compactInner.style.flexShrink = '0'
      compactInner.style.willChange = 'transform, opacity'
      const contentProgress = Math.max(0, Math.min(1, (clamped - 0.18) / 0.82))
      compactInner.style.opacity = contentProgress.toFixed(3)
      compactInner.style.transform = `translateX(${((1 - contentProgress) * 20).toFixed(2)}px)`
    }

    const innerCompactSize = Math.max(m.btnW, m.compactSize - m.borderY)
    const centerBottom = Math.max(0, (innerCompactSize - m.btnH) / 2)
    const centerRight = Math.max(0, (innerCompactSize - m.btnW) / 2)
    const btnBottom = m.expandedBtnBottom + (centerBottom - m.expandedBtnBottom) * (1 - clamped)
    const btnRight = m.expandedBtnRight + (centerRight - m.expandedBtnRight) * (1 - clamped)
    actionWrap.style.bottom = `${btnBottom.toFixed(2)}px`
    actionWrap.style.right = `${btnRight.toFixed(2)}px`
  }, [resolvedCardRef])

  const startCompactSpringLoop = useCallback(() => {
    if (compactRafRef.current != null) return
    compactLastTimeRef.current = performance.now() - 16

    const tick = (now: number) => {
      compactRafRef.current = null
      const spring = compactSpringRef.current
      const frameDt = Math.min(0.032, Math.max(0.001, (now - compactLastTimeRef.current) / 1000))
      compactLastTimeRef.current = now

      const stiffness = spring.target === 1 ? EXPAND_SPRING_STIFFNESS : COLLAPSE_SPRING_STIFFNESS
      const damping = spring.target === 1 ? EXPAND_SPRING_DAMPING : COLLAPSE_SPRING_DAMPING
      const steps = Math.ceil(frameDt / 0.004)
      const subDt = frameDt / steps

      for (let i = 0; i < steps; i++) {
        const accel = stiffness * (spring.target - spring.x) - damping * spring.v
        spring.v += accel * subDt
        spring.x += spring.v * subDt
      }

      if (Math.abs(spring.target - spring.x) < 0.001 && Math.abs(spring.v) < 0.005) {
        spring.x = spring.target
        spring.v = 0
        if (spring.target === 1) {
          clearCompactStyles()
          setCompactPhase('expanded')
        } else {
          applyCompactProgress(0, true)
          setCompactPhase('compact')
        }
        return
      }

      applyCompactProgress(spring.x, false)
      compactRafRef.current = window.requestAnimationFrame(tick)
    }

    compactRafRef.current = window.requestAnimationFrame(tick)
  }, [applyCompactProgress, clearCompactStyles])

  // 卸载时清理横向弹簧循环
  useEffect(() => () => cancelCompactFrame(), [cancelCompactFrame])

  // 视口尺寸变化时同步更新收缩/展开目标宽度（尤其在收纳态下跨断点缩放时）
  useEffect(() => {
    const parent = resolvedCardRef.current?.parentElement
    if (!parent || typeof ResizeObserver === 'undefined') return

    const syncParentWidth = () => {
      const m = compactMetricsRef.current
      if (m.fullWidth <= 0) return
      const style = window.getComputedStyle(parent)
      const nextWidth = parent.clientWidth - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0')
      if (nextWidth <= 0) return
      m.fullWidth = nextWidth
      m.expandedInnerWidth = Math.max(0, nextWidth - m.nonContentWidth)
      m.expandedRadius = window.innerWidth >= 640 ? 27 : 16
    }

    const observer = new ResizeObserver(syncParentWidth)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [resolvedCardRef])

  // 必须在抽屉高度过渡的 useLayoutEffect 之前执行，确保打开抽屉时先清掉横向收缩内联样式
  useLayoutEffect(() => {
    const card = resolvedCardRef.current
    const collapsed = collapsedRef.current
    const compactClip = compactClipRef.current
    const compactInner = compactInnerRef.current
    const actionWrap = actionButtonWrapRef.current
    if (!card || !collapsed || !compactClip || !compactInner || !actionWrap) return

    if (elevated) {
      cancelCompactFrame()
      compactSpringRef.current = { x: 1, v: 0, target: 1 }
      clearCompactStyles()
      return
    }

    const nextTarget = effectiveCompact ? 0 : 1

    if (!compactMorphMountedRef.current) {
      compactMorphMountedRef.current = true
      compactSpringRef.current = { x: nextTarget, v: 0, target: nextTarget }
      if (effectiveCompact) {
        measureCompactMetrics()
        if (compactMetricsRef.current.compactSize > 0) applyCompactProgress(0, true)
        setCompactPhase('compact')
      }
      return
    }

    const spring = compactSpringRef.current
    if (compactRafRef.current == null && spring.target === nextTarget && Math.abs(spring.x - nextTarget) < 0.001) {
      return
    }

    if (compactRafRef.current == null && spring.x >= 0.999) {
      measureCompactMetrics()
    } else if (compactMetricsRef.current.fullWidth <= 0) {
      measureCompactMetrics()
    }

    const metrics = compactMetricsRef.current
    const canAnimate = !reduceMotion && metrics.fullWidth > metrics.compactSize + 4 && metrics.compactSize > 0

    if (!canAnimate) {
      cancelCompactFrame()
      compactSpringRef.current = { x: nextTarget, v: 0, target: nextTarget }
      if (nextTarget === 1) {
        clearCompactStyles()
        setCompactPhase('expanded')
      } else {
        if (metrics.compactSize > 0 && metrics.fullWidth > 0) {
          applyCompactProgress(0, true)
        } else {
          clearCompactStyles()
        }
        setCompactPhase('compact')
      }
      return
    }

    // 反向滚动及时打断：保留当前进度并柔和衰减反向初速度，再立刻反向发力
    if ((nextTarget - spring.x) * spring.v < 0) {
      spring.v *= 0.35
    }
    spring.target = nextTarget

    applyCompactProgress(spring.x, false)
    startCompactSpringLoop()
  }, [
    effectiveCompact,
    elevated,
    reduceMotion,
    resolvedCardRef,
    cancelCompactFrame,
    clearCompactStyles,
    measureCompactMetrics,
    applyCompactProgress,
    startCompactSpringLoop,
  ])

  // 在 phase 真正提交到 DOM（折叠态已回到文档流、展开层已脱离文档流）后再清理固定 height，
  // 防止收起动画结束瞬间因先清 height 导致容器闪回展开高度
  useLayoutEffect(() => {
    if (phase !== 'open' && phase !== 'closed') return
    if (phase === 'closed' && compactPhaseRef.current !== 'expanded') return
    const card = resolvedCardRef.current
    if (!card) return
    card.style.transition = ''
    card.style.height = ''
  }, [phase, resolvedCardRef])

  useLayoutEffect(() => {
    const card = resolvedCardRef.current
    const collapsed = collapsedRef.current
    const expanded = expandedRef.current
    if (!card || !collapsed || !expanded) return

    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }

    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }

    const borderY = card.offsetHeight - card.clientHeight
    const isCurrentlyAnimating = card.style.height !== ''
    const fromHeight = isCurrentlyAnimating
      ? card.getBoundingClientRect().height
      : (open ? collapsed : expanded).getBoundingClientRect().height + borderY
    const toHeight = (open ? expanded : collapsed).getBoundingClientRect().height + borderY

    if (reduceMotion || fromHeight <= 0 || toHeight <= 0 || Math.abs(toHeight - fromHeight) < 1) {
      card.style.transition = ''
      card.style.height = ''
      setPhase(open ? 'open' : 'closed')
      return
    }

    card.style.transition = 'none'
    card.style.height = `${fromHeight}px`
    void card.offsetHeight

    card.style.transition = open ? OPEN_TRANSITION : CLOSE_TRANSITION
    card.style.height = `${toHeight}px`

    const duration = open ? OPEN_DURATION_MS : CLOSE_DURATION_MS
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null
      setPhase(open ? 'open' : 'closed')
    }, duration + 60)

    return () => {
      if (settleTimerRef.current != null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
    }
  }, [open, reduceMotion, resolvedCardRef])

  return (
    <>
      {createPortal(
        <div
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 z-[60] bg-black/35 dark:bg-black/50 transition-opacity ease-out ${
            elevated ? 'backdrop-blur-[2px]' : ''
          } ${
            open
              ? 'duration-300 opacity-100'
              : 'duration-[260ms] pointer-events-none opacity-0'
          }`}
        />,
        document.body,
      )}
      <div
        ref={resolvedCardRef}
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
        aria-label={open ? '生图参数' : undefined}
        data-compact={isCompactActive ? 'true' : undefined}
        onTransitionEnd={(e) => {
          const card = resolvedCardRef.current
          if (e.target !== card || e.propertyName !== 'height') return
          if (settleTimerRef.current != null) {
            window.clearTimeout(settleTimerRef.current)
            settleTimerRef.current = null
          }
          setPhase(open ? 'open' : 'closed')
        }}
        className={`generation-sheet-card relative ml-auto flex flex-col justify-end pointer-events-auto ${
          isSettledClosed ? '' : 'overflow-hidden '
        }border border-white/50 backdrop-blur-2xl max-sm:backdrop-blur-none ring-1 ring-black/5 ${
          isCompactMorphing
            ? 'is-compact-morphing '
            : 'transition-[border-radius,background-color,box-shadow] duration-300 '
        }dark:border-white/[0.08] dark:ring-white/10 ${
          open
            ? 'w-full rounded-2xl sm:rounded-3xl bg-white/90 max-sm:bg-white/95 shadow-[0_12px_40px_rgb(0,0,0,0.14)] dark:bg-gray-900/90 max-sm:dark:bg-gray-900/95 dark:shadow-[0_12px_40px_rgb(0,0,0,0.45)]'
            : `${isSettledCompact ? 'is-compact ' : 'w-full '}rounded-2xl sm:rounded-[27px] bg-white/70 max-sm:bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.08)] dark:bg-gray-900/70 max-sm:dark:bg-gray-900/95 dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)]`
        }`}
      >
        <div
          ref={collapsedRef}
          aria-hidden={open}
          inert={open}
          className={`${isSettledClosed ? 'relative' : 'absolute inset-x-0 bottom-0'} flex items-stretch p-1.5 transition-opacity ${
            isSettledOpen ? 'invisible ' : ''
          }${
            open
              ? 'pointer-events-none opacity-0 duration-[180ms] ease-out'
              : 'opacity-100 duration-[220ms] delay-[100ms] ease-out'
          }`}
        >
          <div
            ref={compactClipRef}
            aria-hidden={effectiveCompact}
            inert={effectiveCompact}
            className={`flex min-w-0 flex-1 items-stretch justify-end ${
              isCompactMorphing || isSettledCompact ? 'overflow-hidden ' : ''
            }${
              effectiveCompact ? 'pointer-events-none ' : ''
            }${
              isSettledCompact ? 'invisible opacity-0' : ''
            }`}
          >
            <div ref={compactInnerRef} className="flex min-w-0 w-full items-stretch">
              {collapsedContent}
              <div className="my-2 mr-1 w-px shrink-0 self-stretch bg-gray-200/80 dark:bg-white/[0.08]" aria-hidden="true" />
            </div>
          </div>
          <div className="flex items-center pr-0.5" aria-hidden="true">
            <div className="h-10 w-10 shrink-0" />
          </div>
        </div>

        <div
          ref={expandedRef}
          aria-hidden={!open}
          inert={!open}
          className={`generation-drawer-panel ${
            isSettledClosed ? 'absolute inset-x-0 bottom-0 invisible' : 'relative shrink-0'
          } flex flex-col transition-opacity ${
            open
              ? 'opacity-100 duration-[280ms] delay-[70ms] ease-out'
              : 'pointer-events-none opacity-0 duration-[160ms] ease-out'
          }`}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar px-3 pt-3 sm:px-4 sm:pt-4">
            {children}
          </div>
          <div className="shrink-0 px-3 pb-3 pt-3 sm:px-4 sm:pb-4">
            <div className="flex items-center justify-between gap-3 border-t border-gray-100/80 pt-3 dark:border-white/[0.06]">
              <div className="min-w-0 flex-1">{footerHint}</div>
              <div className="h-10 w-10 shrink-0" aria-hidden="true" />
            </div>
          </div>
        </div>

        <div
          ref={actionButtonWrapRef}
          className={`absolute z-20 ${
            isCompactMorphing || isSettledCompact
              ? ''
              : 'transition-[bottom,right] duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] '
          }${
            open ? 'bottom-3 right-3 sm:bottom-4 sm:right-4' : 'bottom-1.5 right-2'
          }`}
        >
          {actionButton}
        </div>
      </div>
    </>
  )
}
