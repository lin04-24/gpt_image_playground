import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { useVersionCheck } from '../hooks/useVersionCheck'
import { useTooltip } from '../hooks/useTooltip'
import ViewportTooltip from './ViewportTooltip'
import { useFavoriteCollectionTitle } from './FavoriteCollections'
import { SettingsIcon } from './icons'

export default function Header() {
  const setShowSettings = useStore((s) => s.setShowSettings)
  const activeFavoriteCollectionId = useStore((s) => s.activeFavoriteCollectionId)
  const favoriteCollectionTitle = useFavoriteCollectionTitle()
  const showFavoriteCollectionTitle = Boolean(activeFavoriteCollectionId)
  const { hasUpdate, latestRelease, dismiss } = useVersionCheck()
  const [isScrolled, setIsScrolled] = useState(false)
  const settingsTooltip = useTooltip()

  // 头部阴影渐变：偏离顶部（>10px）后渐显底部投影，贴顶时去除；React 对相同布尔值会跳过重渲染
  useEffect(() => {
    const onScroll = () => { setIsScrolled(window.scrollY > 10) }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll) }
  }, [])

  return (
    <>
      {/* 手机端禁用常驻毛玻璃：fixed 元素带 backdrop-filter 时手机 GPU 每帧都要对滚动到其下方的整块内容重新模糊，改为提高背景不透明度兜底观感 */}
      <header data-no-drag-select className={`safe-area-top fixed top-0 left-0 right-0 z-40 bg-white/80 dark:bg-gray-950/80 backdrop-blur max-sm:backdrop-blur-none max-sm:bg-white/95 max-sm:dark:bg-gray-950/95 border-b border-gray-200 dark:border-white/[0.08] header-scroll-shadow${isScrolled ? ' is-scrolled' : ''}`}>
        <div className="safe-area-x safe-header-inner max-w-7xl mx-auto flex items-center justify-between relative">
          <div className="flex-1 min-w-0 pr-2 flex items-center gap-2">
            <h1 className="inline-flex min-w-0 items-start relative mr-2">
              {showFavoriteCollectionTitle && (
                <span className="min-w-0 truncate text-[17px] font-bold tracking-tight text-gray-800 dark:text-gray-100 sm:hidden" title={favoriteCollectionTitle}>
                  {favoriteCollectionTitle}
                </span>
              )}
              <a
                href="https://github.com/CookSleep/gpt_image_playground"
                target="_blank"
                rel="noopener noreferrer"
                className={`metallic-shimmer-text text-[17px] sm:text-lg font-bold tracking-tight text-gray-800 dark:text-gray-100 ${showFavoriteCollectionTitle ? 'hidden sm:inline-block' : ''}`}
              >
                GPT Image Playground
              </a>
              {hasUpdate && latestRelease && (
                <a
                  href={latestRelease.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={dismiss}
                  className={`absolute -right-1 -top-1 translate-x-full -translate-y-1/4 px-1 py-0.5 rounded-[4px] border border-red-500/30 text-[9px] font-black bg-red-500 text-white hover:bg-red-600 transition-all animate-fade-in leading-none shadow-sm ${showFavoriteCollectionTitle ? 'hidden sm:inline-flex' : ''}`}
                >
                  NEW
                </a>
              )}
            </h1>
            {showFavoriteCollectionTitle && <div className="absolute left-1/2 top-1/2 hidden max-w-[30%] -translate-x-1/2 -translate-y-1/2 sm:flex"><div className="truncate rounded px-2 py-1 text-sm font-semibold text-gray-700 dark:text-gray-300" title={favoriteCollectionTitle}>{favoriteCollectionTitle}</div></div>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <div className="relative" {...settingsTooltip.handlers}><button onClick={() => setShowSettings(true)} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-900 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 transition" aria-label="设置"><SettingsIcon className="w-5 h-5 text-gray-600 dark:text-gray-400" /></button><ViewportTooltip visible={settingsTooltip.visible} className="whitespace-nowrap">设置</ViewportTooltip></div>
          </div>
        </div>
      </header>
      <div className="safe-area-top invisible pointer-events-none" aria-hidden="true"><div className="safe-header-inner" /></div>
    </>
  )
}
