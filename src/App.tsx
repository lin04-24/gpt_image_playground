import { useEffect, useState } from 'react'
import { initStore } from './store'
import { useStore } from './store'
import { activateFirstImportedProfile, buildSettingsFromUrlParams, clearUrlSettingParams, hasUrlSettingParams } from './lib/urlSettings'
import { isDefaultConfigOnlyEnabled, mergeImportedSettings } from './lib/apiProfiles'
import { getCustomProviderConfigUrl, loadCustomProviderSettingsFromUrl } from './lib/customProviderConfigUrl'
import { useDockerApiUrlMigrationNotice } from './hooks/useDockerApiUrlMigrationNotice'
import { useReduceMotion } from './hooks/useReduceMotion'
import type { AppSettings } from './types'
import Header from './components/Header'
import SearchBar from './components/SearchBar'
import TaskGrid from './components/TaskGrid'
import InputBar from './components/InputBar'
import BackToTopButton from './components/BackToTopButton'
import DetailModal from './components/DetailModal'
import Lightbox from './components/Lightbox'
import SettingsModal from './components/SettingsModal'
import ConfirmDialog from './components/ConfirmDialog'
import Toast from './components/Toast'
import MaskEditorModal from './components/MaskEditorModal'
import ImageContextMenu from './components/ImageContextMenu'
import SupportPromptModal from './components/SupportPromptModal'
import { FavoriteCollectionPickerModal, FavoriteCollectionsView, ManageCollectionsModal } from './components/FavoriteCollections'
import { useGlobalClickSuppression } from './lib/clickSuppression'
import BackendSyncGate from './components/BackendSyncGate'
import TurnstileWidget from './components/TurnstileWidget'
import { getBackendSession, loginBackend } from './lib/backendApi'

let customProviderConfigUrlImportStarted = false

export default function App() {
  const [sessionStatus, setSessionStatus] = useState<'authenticated' | 'login-required' | 'unavailable' | 'checking'>('checking')
  const [sessionError, setSessionError] = useState('')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [password, setPassword] = useState('')
  const [turnstileSiteKey, setTurnstileSiteKey] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0)
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    let active = true
    setSessionStatus('checking')
    void getBackendSession()
      .then((status) => {
        if (!active) return
        setTurnstileSiteKey(status.turnstileSiteKey || '')
        setTurnstileToken('')
        setSessionStatus(status.authenticated ? 'authenticated' : 'login-required')
      })
      .catch(() => {
        if (active) setSessionStatus('unavailable')
      })
    return () => {
      active = false
    }
  }, [retryToken])

  if (sessionStatus === 'checking') return <BackendLoginPage message="正在检查登录状态..." isChecking />
  if (sessionStatus === 'unavailable') {
    return (
      <BackendLoginPage
        message="暂时无法验证工作区访问权限，请检查服务连接后重试。"
        onRetry={() => setRetryToken((count) => count + 1)}
      />
    )
  }
  if (sessionStatus === 'login-required') {
    const turnstileEnabled = Boolean(turnstileSiteKey)
    const submit = async (event: React.FormEvent) => {
      event.preventDefault()
      if (!password || isLoggingIn || (turnstileEnabled && !turnstileToken)) return
      setIsLoggingIn(true)
      setSessionError('')
      let loggedIn = false
      try {
        await loginBackend(password, turnstileEnabled ? turnstileToken : undefined)
        loggedIn = true
        setPassword('')
        setTurnstileToken('')
        setSessionStatus('authenticated')
      } catch (error) {
        setSessionError(error instanceof Error ? error.message : '登录失败')
      } finally {
        setIsLoggingIn(false)
        // Turnstile Token 为一次性凭证，未登录成功时必须重置组件以重新签发
        if (!loggedIn && turnstileEnabled) {
          setTurnstileToken('')
          setTurnstileResetNonce((count) => count + 1)
        }
      }
    }
    return (
      <BackendLoginPage
        password={password}
        onPasswordChange={setPassword}
        onSubmit={submit}
        error={sessionError}
        isLoggingIn={isLoggingIn}
        turnstileSiteKey={turnstileSiteKey}
        turnstileToken={turnstileToken}
        turnstileResetNonce={turnstileResetNonce}
        onTurnstileTokenChange={setTurnstileToken}
      />
    )
  }

  return <WorkspaceApp />
}

interface BackendLoginPageProps {
  message?: string
  password?: string
  onPasswordChange?: (value: string) => void
  onSubmit?: (event: React.FormEvent) => void
  error?: string
  isLoggingIn?: boolean
  isChecking?: boolean
  onRetry?: () => void
  turnstileSiteKey?: string
  turnstileToken?: string
  turnstileResetNonce?: number
  onTurnstileTokenChange?: (token: string) => void
}

export function BackendLoginPage({
  message,
  password = '',
  onPasswordChange,
  onSubmit,
  error = '',
  isLoggingIn = false,
  isChecking = false,
  onRetry,
  turnstileSiteKey = '',
  turnstileToken = '',
  turnstileResetNonce = 0,
  onTurnstileTokenChange,
}: BackendLoginPageProps) {
  const turnstileEnabled = Boolean(turnstileSiteKey)
  const submitDisabled = !password || isLoggingIn || (turnstileEnabled && !turnstileToken)
  return (
    <main className="safe-area-top safe-area-bottom min-h-screen bg-gray-50 px-4 py-8 text-gray-900 dark:bg-gray-950 dark:text-gray-100 sm:flex sm:items-center sm:justify-center sm:px-6">
      <section className="mx-auto flex w-full max-w-md flex-col justify-center rounded-3xl border border-gray-200/80 bg-white/95 p-6 shadow-xl ring-1 ring-black/5 animate-modal-in dark:border-white/[0.08] dark:bg-gray-900/95 dark:ring-white/10 sm:p-8">
        <div className="mb-8">
          <p className="text-sm font-medium text-blue-600 dark:text-blue-400">GPT Image Playground</p>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">登录工作区</h1>
          <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">请输入唯一访问令牌，验证通过后才能读取工作区数据。</p>
        </div>
        {message ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 rounded-xl bg-gray-100/80 px-3.5 py-3 text-sm text-gray-600 dark:bg-white/[0.04] dark:text-gray-300">
              {isChecking && (
                <svg className="h-4 w-4 shrink-0 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              )}
              <span>{message}</span>
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="h-11 w-full rounded-xl border border-gray-200 bg-white px-4 text-sm font-medium text-gray-700 transition hover:bg-gray-50 active:scale-[0.99] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-gray-200 dark:hover:bg-white/[0.08]"
              >
                重新检查连接
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200" htmlFor="workspace-token">访问令牌</label>
            <input
              id="workspace-token"
              type="password"
              value={password}
              onChange={(event) => onPasswordChange?.(event.target.value)}
              autoComplete="current-password"
              autoFocus
              required
              placeholder="输入令牌"
              className="h-12 w-full rounded-xl border border-gray-300 bg-white px-4 text-base text-gray-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
            />
            {turnstileEnabled && onTurnstileTokenChange && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                resetNonce={turnstileResetNonce}
                onTokenChange={onTurnstileTokenChange}
              />
            )}
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <button type="submit" disabled={submitDisabled} className="h-12 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.99] active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              {isLoggingIn ? '验证中...' : '进入工作区'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

function WorkspaceApp() {
  const setSettings = useStore((s) => s.setSettings)
  const reduceMotion = useReduceMotion()
  const filterFavorite = useStore((s) => s.filterFavorite)
  const activeFavoriteCollectionId = useStore((s) => s.activeFavoriteCollectionId)
  const [localReady, setLocalReady] = useState(false)
  useDockerApiUrlMigrationNotice()
  useGlobalClickSuppression()

  // 无障碍优雅降级：应用内开关强制开启，或系统启用"减少动态效果"时，全局压缩装饰性动画
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion)
  }, [reduceMotion])

  useEffect(() => {
    let active = true
    void Promise.resolve(useStore.persist.rehydrate()).then(() => {
      if (!active) return
      const searchParams = new URLSearchParams(window.location.search)
      const customProviderConfigUrl = getCustomProviderConfigUrl()
      const defaultConfigOnly = isDefaultConfigOnlyEnabled()

      const applyUrlSettings = (baseSettings: Partial<AppSettings>) => {
        const nextSettings = buildSettingsFromUrlParams(baseSettings, searchParams)
        return Object.keys(nextSettings).length ? nextSettings : baseSettings
      }

      const clearAppliedUrlSettings = () => {
        if (!hasUrlSettingParams(searchParams)) return

        clearUrlSettingParams(searchParams)

        const nextSearch = searchParams.toString()
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
        window.history.replaceState(null, '', nextUrl)
      }

      if (customProviderConfigUrl && defaultConfigOnly && !customProviderConfigUrlImportStarted) {
        customProviderConfigUrlImportStarted = true
        void loadCustomProviderSettingsFromUrl(customProviderConfigUrl)
          .then((importedSettings) => {
            if (!active) return
            const state = useStore.getState()
            const baseSettings = importedSettings
              ? activateFirstImportedProfile(mergeImportedSettings(state.settings, importedSettings), importedSettings)
              : state.settings
            state.setSettings(applyUrlSettings(baseSettings))
            clearAppliedUrlSettings()
          })
          .catch((error) => {
            console.warn('Failed to import custom provider config URL:', error)
            if (!active) return
            const state = useStore.getState()
            state.setSettings(applyUrlSettings(state.settings))
            clearAppliedUrlSettings()
          })

        void initStore().finally(() => {
          if (active) setLocalReady(true)
        })
        return
      }

      const nextSettings = buildSettingsFromUrlParams(useStore.getState().settings, searchParams)

      setSettings(nextSettings)

      clearAppliedUrlSettings()

      if (customProviderConfigUrl && !customProviderConfigUrlImportStarted) {
        customProviderConfigUrlImportStarted = true
        void loadCustomProviderSettingsFromUrl(customProviderConfigUrl)
          .then((importedSettings) => {
            if (!active || !importedSettings) return
            const state = useStore.getState()
            state.setSettings(mergeImportedSettings(state.settings, importedSettings))
          })
          .catch((error) => {
            console.warn('Failed to import custom provider config URL:', error)
          })
      }

      void initStore().finally(() => {
        if (active) setLocalReady(true)
      })
    })
    return () => {
      active = false
    }
  }, [setSettings])

  useEffect(() => {
    const preventPageImageDrag = (e: DragEvent) => {
      if ((e.target as HTMLElement | null)?.closest('img')) {
        e.preventDefault()
      }
    }

    document.addEventListener('dragstart', preventPageImageDrag)
    return () => document.removeEventListener('dragstart', preventPageImageDrag)
  }, [])

  return (
    <>
      <Header />
      <main data-home-main data-drag-select-surface style={{ paddingBottom: 'calc(var(--input-bar-clearance, 5.5rem) + 3rem)' }}>
        <div className="safe-area-x max-w-7xl mx-auto">
          <SearchBar />
          {filterFavorite && !activeFavoriteCollectionId ? <FavoriteCollectionsView /> : <TaskGrid />}
        </div>
      </main>
      <InputBar />
      <BackToTopButton />
      <DetailModal />
      <Lightbox />
      <SettingsModal />
      <ConfirmDialog />
      <SupportPromptModal />
      <FavoriteCollectionPickerModal />
      <ManageCollectionsModal />
      <Toast />
      <MaskEditorModal />
      <ImageContextMenu />
      <BackendSyncGate localReady={localReady} />
    </>
  )
}
