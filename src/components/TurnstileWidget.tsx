import { useEffect, useRef, useState } from 'react'

export interface TurnstileRenderOptions {
  sitekey: string
  action?: string
  theme?: 'auto' | 'light' | 'dark'
  size?: 'normal' | 'flexible' | 'compact'
  callback?: (token: string) => void
  'expired-callback'?: () => void
  'timeout-callback'?: () => void
  'error-callback'?: (errorCode: string) => boolean | void
}

interface TurnstileApi {
  ready?: (callback: () => void) => void
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let turnstileScriptPromise: Promise<TurnstileApi> | null = null

function resolveWhenReady(resolve: (api: TurnstileApi) => void, reject: (error: Error) => void) {
  const api = window.turnstile
  if (!api) {
    reject(new Error('Turnstile API 未就绪'))
    return
  }
  if (typeof api.render === 'function') {
    resolve(api)
    return
  }
  if (typeof api.ready === 'function') {
    api.ready(() => {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        resolve(window.turnstile)
        return
      }
      reject(new Error('Turnstile API 不可用'))
    })
    return
  }
  reject(new Error('Turnstile API 不可用'))
}

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') return Promise.reject(new Error('非浏览器环境'))
  if (window.turnstile) {
    return new Promise((resolve, reject) => resolveWhenReady(resolve, reject))
  }
  if (turnstileScriptPromise) return turnstileScriptPromise

  turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-cf-turnstile-script="true"]')
    const script = existing || document.createElement('script')

    const handleLoad = () => {
      turnstileScriptPromise = null
      resolveWhenReady(resolve, reject)
    }
    const handleError = () => {
      turnstileScriptPromise = null
      script.remove()
      reject(new Error('人机验证组件加载失败'))
    }

    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })

    if (!existing) {
      script.src = TURNSTILE_SCRIPT_SRC
      script.async = true
      script.defer = true
      script.dataset.cfTurnstileScript = 'true'
      document.head.appendChild(script)
    }
  })

  return turnstileScriptPromise
}

interface TurnstileWidgetProps {
  siteKey: string
  resetNonce: number
  onTokenChange: (token: string) => void
}

export default function TurnstileWidget({ siteKey, resetNonce, onTokenChange }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const widgetIdRef = useRef<string | undefined>(undefined)
  const onTokenChangeRef = useRef(onTokenChange)
  const [scriptError, setScriptError] = useState('')
  const [reloadCount, setReloadCount] = useState(0)

  onTokenChangeRef.current = onTokenChange

  useEffect(() => {
    let active = true
    setScriptError('')
    onTokenChangeRef.current('')

    void loadTurnstileScript()
      .then((api) => {
        if (!active || !containerRef.current) return
        containerRef.current.replaceChildren()
        const id = api.render(containerRef.current, {
          sitekey: siteKey,
          action: 'login',
          theme: 'auto',
          size: 'flexible',
          callback: (token) => {
            if (!active) return
            setScriptError('')
            onTokenChangeRef.current(token)
          },
          'expired-callback': () => {
            if (active) onTokenChangeRef.current('')
          },
          'timeout-callback': () => {
            if (active) onTokenChangeRef.current('')
          },
          'error-callback': () => {
            if (active) onTokenChangeRef.current('')
            // 保留 Turnstile 默认自动重试能力
            return false
          },
        })
        if (!active) {
          if (id) api.remove(id)
          return
        }
        widgetIdRef.current = id
      })
      .catch((error) => {
        if (!active) return
        setScriptError(error instanceof Error ? error.message : '人机验证组件加载失败')
      })

    return () => {
      active = false
      const id = widgetIdRef.current
      widgetIdRef.current = undefined
      onTokenChangeRef.current('')
      if (id && window.turnstile?.remove) {
        try {
          window.turnstile.remove(id)
        } catch {
          // 忽略第三方组件卸载时的清理异常
        }
      }
      containerRef.current?.replaceChildren()
    }
  }, [siteKey, reloadCount])

  useEffect(() => {
    if (resetNonce === 0) return
    const id = widgetIdRef.current
    if (id && window.turnstile?.reset) {
      window.turnstile.reset(id)
    }
  }, [resetNonce])

  return (
    <div>
      <div
        ref={containerRef}
        data-testid="turnstile-widget"
        className={scriptError ? 'hidden' : 'min-h-[65px] w-full'}
      />
      {scriptError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <span>{scriptError}，请检查网络后重试</span>
          <button
            type="button"
            onClick={() => setReloadCount((count) => count + 1)}
            className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 font-medium text-white transition hover:bg-amber-700"
          >
            重试
          </button>
        </div>
      )}
    </div>
  )
}
