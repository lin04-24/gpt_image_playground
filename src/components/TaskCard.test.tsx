// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_PARAMS, type TaskRecord } from '../types'
import { DEFAULT_SETTINGS } from '../lib/apiProfiles'
import { useStore } from '../store'
import TaskCard from './TaskCard'
import GeneralSettingsTab from './settings/GeneralSettingsTab'
import { FavoriteCollectionOverviewCard } from './favorites/FavoriteCollectionOverviewCard'

const ensureImageThumbnailCachedMock = vi.fn<(...args: unknown[]) => unknown>()
const ensureImageThumbnailObjectUrlMock = vi.fn<(...args: unknown[]) => unknown>()
const subscribeImageThumbnailMock = vi.fn<(...args: unknown[]) => () => void>(() => () => {})

vi.mock('../lib/imageCache', () => ({
  ensureImageThumbnailCached: (...args: unknown[]) => ensureImageThumbnailCachedMock(...args),
  ensureImageThumbnailObjectUrl: (...args: unknown[]) => ensureImageThumbnailObjectUrlMock(...args),
  subscribeImageThumbnail: (...args: unknown[]) => subscribeImageThumbnailMock(...args),
  ensureImageCached: vi.fn(),
  ensureImageObjectUrl: vi.fn(),
  getCachedImage: vi.fn(),
  cacheImage: vi.fn(),
  cacheThumbnail: vi.fn(),
  clearImageCaches: vi.fn(),
  deleteCachedImage: vi.fn(),
  deleteImageCacheEntry: vi.fn(),
  scheduleThumbnailBackfill: vi.fn(),
}))

vi.mock('./LottieLoading', () => ({
  default: () => <div data-testid="lottie-loading" />,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function createTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: 'task-1',
    prompt: '测试提示词',
    params: DEFAULT_PARAMS,
    inputImageIds: [],
    outputImages: ['img-1'],
    status: 'done',
    error: null,
    createdAt: 1_000,
    finishedAt: 2_000,
    elapsed: 1_000,
    ...overrides,
  }
}

describe('Privacy mode on home cards and settings', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.clearAllMocks()
    ensureImageThumbnailCachedMock.mockResolvedValue({ dataUrl: 'data:image/png;base64,thumb', width: 512, height: 512 })
    ensureImageThumbnailObjectUrlMock.mockResolvedValue('blob:thumb-url')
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
    useStore.setState((state) => ({
      settings: { ...DEFAULT_SETTINGS, ...state.settings, privacyMode: false },
      streamPreviews: {},
    }))
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
  })

  it('在习惯配置中展示隐私模式开关（默认关闭）并支持切换', () => {
    const commitSettings = vi.fn()

    act(() => {
      root.render(
        <GeneralSettingsTab
          draft={{ ...DEFAULT_SETTINGS }}
          zipDownloadRouteSummary="未开启"
          commitSettings={commitSettings}
          onOpenZipDownloadRouteManager={vi.fn()}
          toggleTaskCompletionNotification={vi.fn(async () => {})}
        />,
      )
    })

    const toggle = container.querySelector('[aria-label="隐私模式"]') as HTMLButtonElement
    expect(toggle).toBeTruthy()
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    act(() => {
      toggle.click()
    })

    expect(commitSettings).toHaveBeenCalledWith(expect.objectContaining({ privacyMode: true }))
  })

  it('开启隐私模式后，成功生成的首页任务卡片显示纯黑占位且仍可点击查看详情', async () => {
    useStore.setState((state) => ({
      settings: { ...state.settings, privacyMode: true },
    }))
    const onClick = vi.fn()
    const task = createTask({ status: 'done', outputImages: ['img-secret', 'img-secret-2'] })

    await act(async () => {
      root.render(
        <TaskCard
          task={task}
          onReuse={vi.fn()}
          onEditOutputs={vi.fn()}
          onDelete={vi.fn()}
          onClick={onClick}
        />,
      )
    })

    expect(container.querySelector('[data-privacy-thumbnail]')).toBeTruthy()
    expect(container.querySelector('[data-privacy-thumbnail]')?.className).toContain('bg-black')
    expect(container.querySelector('img')).toBeNull()
    expect(ensureImageThumbnailCachedMock).not.toHaveBeenCalled()
    expect(container.textContent).toContain('2')

    const card = container.querySelector('.task-card') as HTMLDivElement
    act(() => {
      card.click()
    })
    expect(onClick).toHaveBeenCalledWith(task, expect.anything())
  })

  it('开启隐私模式后，失败任务与运行中任务仍显示对应状态而非纯黑占位', async () => {
    useStore.setState((state) => ({
      settings: { ...state.settings, privacyMode: true },
      streamPreviews: { 'task-running': 'data:image/png;base64,partial' },
    }))

    const failedTask = createTask({ id: 'task-error', status: 'error', error: '请求失败', outputImages: [] })
    const runningTask = createTask({ id: 'task-running', status: 'running', outputImages: [] })

    await act(async () => {
      root.render(
        <>
          <TaskCard
            task={failedTask}
            onReuse={vi.fn()}
            onEditOutputs={vi.fn()}
            onDelete={vi.fn()}
            onClick={vi.fn()}
          />
          <TaskCard
            task={runningTask}
            onReuse={vi.fn()}
            onEditOutputs={vi.fn()}
            onDelete={vi.fn()}
            onClick={vi.fn()}
          />
        </>,
      )
    })

    expect(container.querySelector('[data-privacy-thumbnail]')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('失败')
    expect(container.textContent).toContain('生成中...')
  })

  it('开启隐私模式后，首页收藏夹概览卡片有封面图时也显示纯黑占位', async () => {
    useStore.setState((state) => ({
      settings: { ...state.settings, privacyMode: true },
    }))
    const coverTask = createTask({ status: 'done', outputImages: ['img-cover'] })

    await act(async () => {
      root.render(
        <FavoriteCollectionOverviewCard
          card={{ id: 'col-1', name: '我的收藏', tasks: [coverTask] }}
          coverTask={coverTask}
          isVirtualAll={false}
          isDefault={false}
          canDelete={true}
          isSelected={false}
          editingId={null}
          editingName=""
          setEditingName={vi.fn()}
          confirmRename={vi.fn()}
          handleRenameKeyDown={vi.fn()}
          startRename={vi.fn()}
          handleSetDefault={vi.fn()}
          handleDelete={vi.fn()}
          onOpen={vi.fn()}
          onToggleSelection={vi.fn()}
          suppressClickUntilRef={{ current: 0 }}
        />,
      )
    })

    expect(container.querySelector('[data-privacy-thumbnail]')).toBeTruthy()
    expect(container.querySelector('[data-privacy-thumbnail]')?.className).toContain('bg-black')
    expect(container.querySelector('img')).toBeNull()
    expect(ensureImageThumbnailCachedMock).not.toHaveBeenCalled()
  })
})
