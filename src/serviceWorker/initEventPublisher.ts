/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
import { DomainEventPublisher } from '#domain/eventPublisher'
import DownloadInterruptReason from '#enums/downloadInterruptReason'
import Platform from '#enums/platform'
import {
  broadcastDeliveryStatus,
  broadcastDownloadFailed,
  checkCompletedDownload,
  cleanDownloadRecord as cleanDownloadRecordHandler,
  cleanDownloadRecordOnReason,
  handleBrowserDispatchFailed,
  ignoreFilenameOverwritten,
  increaseUsageStatistics,
  initClient,
  notifyDeliveryOutcome,
  notifyDownloadFailed,
  notifyFilenameIsOverwritten,
  notifyThreadsDownloadFailed,
  notifyTweetApiError,
  notifyTweetParsingFailed,
  openDiagnosticsPageInNewTab,
  openFailedThreadsPostInNewTab,
  openFailedTweetInNewTab,
  openTweetOfFailedDownloadInNewTab,
  publishDownloadFailed,
  recordDispatchedDownloadConfiguration,
  reportInterruptedThreadsDownload,
  retryFailedDownload,
  setMonitorUser,
  showClientInfoInConsole,
  showUpdateMessageInConsole,
  syncClient,
  updateSolutionQuota,
  warnInsufficientNativeSolutionQuota,
} from '#eventHandlers'
import { countEvent } from '#eventHandlers/countEvent'
import { getNotifier } from '#infra/browserNotifier'
import { getEventPublisher } from '#infra/eventPublisher'
import { BrowserDownloadMediaFile } from '#infra/useCases/browserDownloadMediaFile'
import LockCriteria from '#libs/locks/enums'
import { acquireWebLock } from '#libs/locks/nativeWebLock'
import { broadcastTabMessage } from '#libs/webExtMessage'
import {
  blobUrlDelivery,
  clientRepo,
  deliveryCoordinator,
  downloadRecordRepo,
  downloadRepo,
  downloadSettingsRepo,
  mediaPipeline,
  nativeFetchTweetSolution,
  solutionQuotaRepo,
  usageStatisticsRepo,
  warningSettingsRepo,
} from '#provider'
import { getVersion } from '#utils/runtime'
import { metrics } from '@sentry/browser'
import { runtime } from 'webextension-polyfill'

/** Interruptions that are not failures. */
const INTERRUPT_REASONS_TO_IGNORE = [DownloadInterruptReason.UserCanceled]

/** Where the X content script runs: the same as its `matches` in the manifests. */
const X_CONTENT_SCRIPT_URLS = [
  '*://twitter.com/*',
  '*://mobile.twitter.com/*',
  '*://tweetdeck.twitter.com/*',
  '*://x.com/*',
]

/** Where the Threads content script runs: the same as its `matches` in the manifests. */
const THREADS_CONTENT_SCRIPT_URLS = [
  '*://*.threads.com/*',
  '*://*.threads.net/*',
]

const initEventPublisher = (eventPublisher?: DomainEventPublisher) => {
  const publisher = eventPublisher ?? getEventPublisher()
  const notifier = getNotifier()

  const cleanDownloadRecord = cleanDownloadRecordHandler(downloadRecordRepo)
  const increaseUsageStats = increaseUsageStatistics(
    usageStatisticsRepo,
    downloadRepo
  )
  const syncClientInfoWithLock = syncClient(() =>
    acquireWebLock(LockCriteria.ClientSync, {
      ifAvailable: true,
      mode: 'exclusive',
    })
  )(clientRepo)
  const setUser = setMonitorUser(clientRepo)

  publisher
    .register('runtime:status:installed', [
      initClient(clientRepo, runtime.setUninstallURL),
      showClientInfoInConsole(clientRepo),
      setUser,
    ])
    .register('runtime:status:updated', [
      showUpdateMessageInConsole,
      showClientInfoInConsole(clientRepo),
      setUser,
      async () => await nativeFetchTweetSolution.clearCacheStorage(),
      async () =>
        await warningSettingsRepo.save({ ignoreFilenameOverwritten: false }),
    ])
    .register('download:status:dispatched:aria2', [
      increaseUsageStats,
      syncClientInfoWithLock,
    ])
    .register('download:status:dispatched:browser', [
      recordDispatchedDownloadConfiguration(downloadRecordRepo),
      async event => await deliveryCoordinator.onDownloadDispatched(event),
    ])
    .register('download:status:completed', [
      async event => await blobUrlDelivery.revokeForDownload(event.downloadId),
      checkCompletedDownload(downloadRepo, downloadRecordRepo),
      async event => {
        await deliveryCoordinator.onDownloadCompleted(event)
      },
      increaseUsageStats,
      syncClientInfoWithLock,
      cleanDownloadRecord,
    ])
    .register('download:status:interrupted', [
      async event => await blobUrlDelivery.revokeForDownload(event.downloadId),
      async (event, eventPub) => {
        const handled = await deliveryCoordinator.onDownloadInterrupted(event)
        if (handled) return

        await publishDownloadFailed(downloadRecordRepo, {
          ignoredReasons: INTERRUPT_REASONS_TO_IGNORE,
        })(event, eventPub)
        await reportInterruptedThreadsDownload(downloadRecordRepo)(
          event,
          eventPub
        )
        await cleanDownloadRecordOnReason(
          downloadRecordRepo,
          INTERRUPT_REASONS_TO_IGNORE
        )(event, eventPub)
      },
    ])
    .register('delivery:job:status-changed', [
      broadcastDeliveryStatus({
        [Platform.X]: broadcastTabMessage(X_CONTENT_SCRIPT_URLS),
        [Platform.Threads]: broadcastTabMessage(THREADS_CONTENT_SCRIPT_URLS),
      }),
      notifyDeliveryOutcome(notifier),
    ])
    .register('download:status:failed', [
      notifyDownloadFailed(notifier),
      broadcastDownloadFailed(broadcastTabMessage(X_CONTENT_SCRIPT_URLS)),
    ])
    .register('filename:overwritten', [
      notifyFilenameIsOverwritten(notifier, warningSettingsRepo),
    ])
    .register('api:twitter:failed', [notifyTweetApiError(notifier)])
    .register('parse:tweet:failed', [notifyTweetParsingFailed(notifier)])
    .register('notification:downloadFailed:self:closed', cleanDownloadRecord)
    .register('notification:downloadFailed:retryButton:clicked', [
      retryFailedDownload(
        downloadSettingsRepo,
        downloadRecordRepo,
        params =>
          new BrowserDownloadMediaFile(
            params.targetTweet,
            params.shouldPrompt,
            params.platform,
            params.platform === Platform.X
              ? {
                  embedMetadata: params.embedMetadata,
                  mediaPipeline,
                  blobUrlDelivery,
                }
              : undefined
          ),
        downloadId => deliveryCoordinator.retryJobFromNotification(downloadId)
      ),
      cleanDownloadRecord,
    ])
    .register('notification:downloadFailed:viewButton:clicked', [
      openTweetOfFailedDownloadInNewTab(downloadRecordRepo),
      cleanDownloadRecord,
    ])
    .register('notification:tweetFetchError:self:closed', [])
    .register(
      'notification:tweetFetchError:self:clicked',
      openFailedTweetInNewTab
    )
    .register(
      'notification:tweetFetchError:viewButton:clicked',
      openFailedTweetInNewTab
    )
    .register('threads:download:failed', [
      notifyThreadsDownloadFailed(notifier),
    ])
    .register(
      'notification:threadsDownloadFailed:self:clicked',
      openFailedThreadsPostInNewTab
    )
    .register('client:synced', setUser)
    .register('download:status:dispatch-failed:browser', [
      handleBrowserDispatchFailed(deliveryCoordinator),
    ])
    .register('tweetSolution:quota:insufficient', [
      warnInsufficientNativeSolutionQuota(solutionQuotaRepo, notifier),
    ])
    .register('tweetSolution:quota:changed', [
      updateSolutionQuota(solutionQuotaRepo),
    ])
    .register('notification:filenameOverwritten:diagnoseButton:clicked', [
      openDiagnosticsPageInNewTab,
    ])
    .register('notification:filenameOverwritten:ignoreButton:clicked', [
      ignoreFilenameOverwritten(warningSettingsRepo),
    ])
    .register('notification:filenameOverwritten:self:clicked', [
      openDiagnosticsPageInNewTab,
    ])

  if (__METRICS__) {
    publisher
      .register('runtime:status:installed', () =>
        metrics.count('extension.installed', 1, {
          attributes: { version: getVersion() },
        })
      )
      .register('runtime:status:updated', e =>
        metrics.count('extension.updated', 1, {
          attributes: {
            version: { to: e.currentVersion, from: e.previousVersion },
          },
        })
      )
      .register('filename:overwritten', countEvent())
      .register(
        'notification:filenameOverwritten:diagnoseButton:clicked',
        countEvent()
      )
      .register(
        'notification:filenameOverwritten:ignoreButton:clicked',
        countEvent()
      )
      .register('notification:filenameOverwritten:self:clicked', countEvent())
  }
}

export default initEventPublisher
