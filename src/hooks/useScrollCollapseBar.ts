import { useCallback, useEffect, useRef, useState } from 'react'

/** 向下滚动累计超过该像素后收缩生图参数栏 */
const SCROLL_COLLAPSE_THRESHOLD = 6
/** 向上滚动累计超过该像素后立即恢复生图参数栏 */
const SCROLL_EXPAND_THRESHOLD = 6
/** 接近页面顶部时强制保持展开状态 */
const TOP_EXPAND_SCROLL_Y = 8
/** 暂停向下浏览后自动恢复展开的等待时间（毫秒） */
const IDLE_RESTORE_MS = 5000

function readNormalizedScrollY() {
  const rawY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0)
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight
  // 仅在文档可滚动时钳制底端回弹越界值，避免 iOS/macOS 触底回弹误判为向上浏览
  if (maxScroll > 0) return Math.min(rawY, maxScroll)
  return rawY
}

// 监听页面纵向滚动方向：
// - 向下浏览旧卡片时收缩参数栏，并在停止向下滚动 5s 后自动恢复
// - 向上浏览新卡片或回到顶部附近时立即取消等待并展开参数栏
export function useScrollCollapseBar(disabled: boolean) {
  const [compact, setCompact] = useState(false)
  const compactRef = useRef(false)
  const lastScrollYRef = useRef(0)
  const scrollAccumRef = useRef(0)
  const idleTimerRef = useRef<number | null>(null)

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current != null) {
      window.clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }, [])

  const scheduleIdleExpand = useCallback(() => {
    clearIdleTimer()
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null
      scrollAccumRef.current = 0
      compactRef.current = false
      setCompact(false)
    }, IDLE_RESTORE_MS)
  }, [clearIdleTimer])

  useEffect(() => {
    if (disabled) {
      clearIdleTimer()
      scrollAccumRef.current = 0
      compactRef.current = false
      setCompact(false)
      return
    }

    lastScrollYRef.current = readNormalizedScrollY()
    scrollAccumRef.current = 0

    const onScroll = () => {
      // 模态弹窗锁住背景滚动时忽略非页面浏览触发的 scroll 事件
      if (document.body.style.overflow === 'hidden') {
        lastScrollYRef.current = readNormalizedScrollY()
        return
      }

      const currentY = readNormalizedScrollY()
      const delta = currentY - lastScrollYRef.current
      lastScrollYRef.current = currentY

      if (delta === 0) return

      if (currentY <= TOP_EXPAND_SCROLL_Y) {
        scrollAccumRef.current = 0
        clearIdleTimer()
        if (compactRef.current) {
          compactRef.current = false
          setCompact(false)
        }
        return
      }

      // 切换浏览方向时立即重置异向累计，让快速折返能及时触发
      if ((delta > 0 && scrollAccumRef.current < 0) || (delta < 0 && scrollAccumRef.current > 0)) {
        scrollAccumRef.current = delta
      } else {
        scrollAccumRef.current += delta
      }

      // 持续向下浏览期间刷新 5s 暂停倒计时
      if (delta > 0 && compactRef.current) {
        scheduleIdleExpand()
      }

      if (scrollAccumRef.current >= SCROLL_COLLAPSE_THRESHOLD) {
        scrollAccumRef.current = 0
        scheduleIdleExpand()
        if (!compactRef.current) {
          compactRef.current = true
          setCompact(true)
        }
        return
      }

      if (scrollAccumRef.current <= -SCROLL_EXPAND_THRESHOLD) {
        scrollAccumRef.current = 0
        clearIdleTimer()
        if (compactRef.current) {
          compactRef.current = false
          setCompact(false)
        }
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      clearIdleTimer()
    }
  }, [disabled, clearIdleTimer, scheduleIdleExpand])

  return disabled ? false : compact
}
