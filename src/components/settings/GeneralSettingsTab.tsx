import type { AppSettings } from '../../types'
import Select from '../Select'
import { Switch } from '../Switch'

interface GeneralSettingsTabProps {
  draft: AppSettings
  zipDownloadRouteSummary: string
  commitSettings: (nextDraft: AppSettings) => void
  onOpenZipDownloadRouteManager: () => void
  toggleTaskCompletionNotification: () => Promise<void>
}

export default function GeneralSettingsTab({
  draft,
  zipDownloadRouteSummary,
  commitSettings,
  onOpenZipDownloadRouteManager,
  toggleTaskCompletionNotification,
}: GeneralSettingsTabProps) {
  return (
    <div className="space-y-5 animate-fade-in">
      <section className="rounded-2xl border border-gray-100 bg-gray-50/60 p-4 space-y-4 dark:border-white/[0.06] dark:bg-white/[0.02]">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">输入与提交</h4>
        <div className="hidden sm:block">
          <div className="mb-1 flex items-center justify-between">
            <span className="block text-sm text-gray-600 dark:text-gray-300">任务提交方式</span>
            <div className="w-28 shrink-0">
              <Select
                value={draft.enterSubmit ? 'enter' : 'ctrl-enter'}
                onChange={(val) => commitSettings({ ...draft, enterSubmit: val === 'enter' })}
                options={[
                  { label: navigator.userAgent.includes('Mac') ? '⌘ + Enter' : 'Ctrl + Enter', value: 'ctrl-enter' },
                  { label: 'Enter', value: 'enter' }
                ]}
                className="w-full px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] text-xs transition-all duration-200 shadow-sm text-gray-700 dark:text-gray-200 outline-none"
              />
            </div>
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            选择 {navigator.userAgent.includes('Mac') ? '⌘ + Enter' : 'Ctrl + Enter'} 时，Enter 换行；选择 Enter 时，Shift + Enter 换行。
          </div>
        </div>
        <div className="sm:hidden">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">任务提交方式</span>
            <div className="w-28 shrink-0">
              <Select
                value={draft.enterSubmit ? 'enter' : 'button'}
                onChange={(val) => commitSettings({ ...draft, enterSubmit: val === 'enter' })}
                options={[
                  { label: '发送按钮', value: 'button' },
                  { label: '回车/发送按钮', value: 'enter' }
                ]}
                className="w-full px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] text-xs transition-all duration-200 shadow-sm text-gray-700 dark:text-gray-200 outline-none"
              />
            </div>
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            选择回车/发送按钮时，回车可提交；否则仅使用发送按钮提交。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">提交任务后清空输入框</span>
            <Switch
              checked={draft.clearInputAfterSubmit}
              onChange={() => commitSettings({ ...draft, clearInputAfterSubmit: !draft.clearInputAfterSubmit })}
              ariaLabel="提交任务后清空输入框"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，提交成功创建任务时会清空提示词和参考图。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">重启后加载上次的输入框</span>
            <Switch
              checked={draft.persistInputOnRestart}
              onChange={() => commitSettings({ ...draft, persistInputOnRestart: !draft.persistInputOnRestart })}
              ariaLabel="重启后加载上次的输入框"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            关闭后，不再持久化提示词和参考图，下次启动会使用空输入框。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-gray-50/60 p-4 space-y-4 dark:border-white/[0.06] dark:bg-white/[0.02]">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">任务与下载</h4>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">使用压缩包进行的批量下载途径</span>
            <button
              type="button"
              onClick={onOpenZipDownloadRouteManager}
              className="shrink-0 rounded-xl border border-gray-200/80 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 hover:text-gray-900 active:scale-95 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-gray-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              管理
            </button>
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            {zipDownloadRouteSummary}
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">复用配置时临时复用该任务的 API 配置</span>
            <Switch
              checked={draft.reuseTaskApiProfileTemporarily}
              onChange={() => commitSettings({ ...draft, reuseTaskApiProfileTemporarily: !draft.reuseTaskApiProfileTemporarily })}
              ariaLabel="复用配置时临时复用该任务的 API 配置"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，复用历史任务时会临时使用该任务的 API 配置，找不到该配置时提交会提示；关闭后，会继续使用当前的 API 配置。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">成功任务仍然展示重试按钮</span>
            <Switch
              checked={draft.alwaysShowRetryButton}
              onChange={() => commitSettings({ ...draft, alwaysShowRetryButton: !draft.alwaysShowRetryButton })}
              ariaLabel="成功任务仍然展示重试按钮"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，即使任务成功生成，也会在任务卡片和详情页显示重试按钮。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">允许模型改写优化提示词</span>
            <Switch
              checked={draft.allowPromptRewrite}
              onChange={() => commitSettings({ ...draft, allowPromptRewrite: !draft.allowPromptRewrite })}
              ariaLabel="允许模型改写优化提示词"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，Codex CLI 兼容模式下的 Image API 请求和所有 Responses API 请求都不再附加防改写提示词，允许模型按服务商策略优化提示词。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-gray-50/60 p-4 space-y-4 dark:border-white/[0.06] dark:bg-white/[0.02]">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">通知与无障碍</h4>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">任务完成后发送系统通知</span>
            <Switch
              checked={draft.taskCompletionNotification}
              onChange={() => { void toggleTaskCompletionNotification() }}
              ariaLabel="任务完成后发送系统通知"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，图像生成完成时会发送浏览器系统通知。浏览器可能会请求通知权限或默认拒绝，请查看相关提示。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">删除任务时不再确认</span>
            <Switch
              checked={draft.skipTaskDeletionConfirmation}
              onChange={() => commitSettings({ ...draft, skipTaskDeletionConfirmation: !draft.skipTaskDeletionConfirmation })}
              ariaLabel="删除任务时不再确认"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，点击删除任务会直接删除任务及其未被其他任务引用的图片。
          </div>
        </div>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">强制减弱动态效果</span>
            <Switch
              checked={draft.respectReducedMotion}
              onChange={() => commitSettings({ ...draft, respectReducedMotion: !draft.respectReducedMotion })}
              ariaLabel="强制减弱动态效果"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后强制停用扫光标题、流光边框等每帧重绘的动画并即时呈现过渡，不依赖系统的“减少动态效果”设置；关闭时仅在系统启用该无障碍模式时降级。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-100 bg-gray-50/60 p-4 space-y-4 dark:border-white/[0.06] dark:bg-white/[0.02]">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">隐私</h4>
        <div className="block">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="block text-sm text-gray-600 dark:text-gray-300">隐私模式</span>
            <Switch
              checked={draft.privacyMode}
              onChange={() => commitSettings({ ...draft, privacyMode: !draft.privacyMode })}
              ariaLabel="隐私模式"
            />
          </div>
          <div data-selectable-text className="text-xs text-gray-500 dark:text-gray-500">
            开启后，首页所有卡片不再显示已生成图片的缩略图（显示纯黑占位），点击进入详情页后可正常查看；未成功生成的任务仍显示原有状态。
          </div>
        </div>
      </section>
    </div>
  )
}
