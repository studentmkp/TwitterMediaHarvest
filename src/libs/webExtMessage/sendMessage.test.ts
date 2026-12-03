import { DownloadFailedMessage } from './messages/downloadFailed'
import { broadcastTabMessage } from './sendMessage'
import { type Tabs, tabs } from 'webextension-polyfill'

describe('broadcastTabMessage', () => {
  const urlPatterns = ['*://x.com/*']
  const message = new DownloadFailedMessage({
    tweetId: '1145141919',
    reason: 'NETWORK_FAILED',
  })
  const makeTab = (id: number | undefined) => ({ id }) as Tabs.Tab

  beforeEach(() => jest.clearAllMocks())
  afterEach(() => jest.restoreAllMocks())

  it('sends the message to every tab matching the url patterns', async () => {
    const query = jest
      .spyOn(tabs, 'query')
      .mockResolvedValue([makeTab(1), makeTab(2)])
    const sendMessage = jest
      .spyOn(tabs, 'sendMessage')
      .mockResolvedValue(undefined)

    await broadcastTabMessage(urlPatterns)(message)

    expect(query).toHaveBeenCalledWith({ url: urlPatterns })
    expect(sendMessage.mock.calls).toEqual([
      [1, message.toObject()],
      [2, message.toObject()],
    ])
  })

  it('skips a tab without an id', async () => {
    jest.spyOn(tabs, 'query').mockResolvedValue([makeTab(undefined)])
    const sendMessage = jest.spyOn(tabs, 'sendMessage')

    await broadcastTabMessage(urlPatterns)(message)

    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('keeps going when a tab has no content script listening', async () => {
    jest.spyOn(tabs, 'query').mockResolvedValue([makeTab(1), makeTab(2)])
    const sendMessage = jest
      .spyOn(tabs, 'sendMessage')
      .mockRejectedValueOnce(new Error('Receiving end does not exist.'))
      .mockResolvedValueOnce(undefined)

    await expect(
      broadcastTabMessage(urlPatterns)(message)
    ).resolves.toBeUndefined()
    expect(sendMessage).toHaveBeenCalledTimes(2)
  })

  it('does not wait for the tabs to answer', async () => {
    jest.spyOn(tabs, 'query').mockResolvedValue([makeTab(1)])
    jest.spyOn(tabs, 'sendMessage').mockReturnValue(new Promise(() => {}))

    await expect(
      broadcastTabMessage(urlPatterns)(message)
    ).resolves.toBeUndefined()
  })
})
