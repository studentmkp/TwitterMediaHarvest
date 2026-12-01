import ThreadsDownloadFailedNotificationClicked from '#domain/events/ThreadsDownloadFailedNotificationClicked'
import { MockEventPublisher } from '#mocks/eventPublisher'
import { openFailedThreadsPostInNewTab } from './openFailedThreadsPostInNewTab'
import { tabs } from 'webextension-polyfill'

test('opens the failed threads post in a new tab', async () => {
  const createTab = jest.spyOn(tabs, 'create')
  const event = new ThreadsDownloadFailedNotificationClicked({
    shortcode: 'DfaNgswkQPG',
    username: 'zuck',
  })

  await openFailedThreadsPostInNewTab(event, new MockEventPublisher())

  expect(createTab).toHaveBeenCalledWith({
    url: 'https://www.threads.com/@zuck/post/DfaNgswkQPG',
  })
})
