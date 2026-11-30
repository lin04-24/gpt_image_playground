import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useCloseOnEscape } from '../../hooks/useCloseOnEscape'
import { useReduceMotion } from '../../hooks/useReduceMotion'

type DrawerPhase = 'closed' | 'opening' | 'open' | 'closing'

interface GenerationSheetDrawerProps {
  open: boolean
  onClose: () => void
  onElevatedChange?: (elevated: boolean) => void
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

// 生图参数变形卡片容器：点击后自身边框从底部操作条弹性向上扩张，
// 折叠态与展开态文字按钮交叉淡入淡出，减动效由 index.css 全局规则自动降级
export default function GenerationSheetDrawer({
  open,
  onClose,
  onElevatedChange,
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
  const isSettledClosed = phase === 'closed'
  const isSettledOpen = phase === 'open'
  const internalCardRef = useRef<HTMLDivElement>(null)
  const resolvedCardRef = cardRef ?? internalCardRef
  const collapsedRef = useRef<HTMLDivElement>(null)
  const expandedRef = useRef<HTMLDivElement>(null)
  const settleTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(false)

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

  // 在 phase 真正提交到 DOM（折叠态已回到文档流、展开层已脱离文档流）后再清理固定 height，
  // 防止收起动画结束瞬间因先清 height 导致容器闪回展开高度
  useLayoutEffect(() => {
    if (phase !== 'open' && phase !== 'closed') return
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
        onTransitionEnd={(e) => {
          const card = resolvedCardRef.current
          if (e.target !== card || e.propertyName !== 'height') return
          if (settleTimerRef.current != null) {
            window.clearTimeout(settleTimerRef.current)
            settleTimerRef.current = null
          }
          setPhase(open ? 'open' : 'closed')
        }}
        className={`relative flex flex-col justify-end overflow-hidden border border-white/50 backdrop-blur-2xl max-sm:backdrop-blur-none ring-1 ring-black/5 transition-[border-radius,background-color,box-shadow] duration-300 dark:border-white/[0.08] dark:ring-white/10 ${
          open
            ? 'rounded-2xl sm:rounded-3xl bg-white/90 max-sm:bg-white/95 shadow-[0_12px_40px_rgb(0,0,0,0.14)] dark:bg-gray-900/90 max-sm:dark:bg-gray-900/95 dark:shadow-[0_12px_40px_rgb(0,0,0,0.45)]'
            : 'rounded-2xl sm:rounded-[27px] bg-white/70 max-sm:bg-white/95 shadow-[0_8px_30px_rgb(0,0,0,0.08)] dark:bg-gray-900/70 max-sm:dark:bg-gray-900/95 dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)]'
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
          {collapsedContent}
          <div className="my-2 w-px self-stretch bg-gray-200/80 dark:bg-white/[0.08]" aria-hidden="true" />
          <div className="flex items-center pl-1 pr-0.5" aria-hidden="true">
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
          className={`absolute z-20 transition-[bottom,right] duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
            open ? 'bottom-3 right-3 sm:bottom-4 sm:right-4' : 'bottom-1.5 right-2'
          }`}
        >
          {actionButton}
        </div>
      </div>
    </>
  )
}
