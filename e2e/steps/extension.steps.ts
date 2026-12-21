import { Given, Then, When, expect } from '../fixtures/chrome-extension'

Given('the Chrome extension is loaded', async () => {
  // Browser launch and extension loading are handled by fixtures
})

Then(
  'the extension ID should be a valid Chrome extension identifier',
  async ({ extensionId }) => {
    expect(extensionId).toMatch(/^[a-z]{32}$/)
  }
)

When('I open the extension popup', async ({ popupPage: _ }) => {
  // Navigating to the popup is handled by the popupPage fixture
})

Then(
  'there should be no JavaScript errors on the page',
  async ({ pageErrors }) => {
    expect(pageErrors).toHaveLength(0)
  }
)

Then('the React root element should be present', async ({ popupPage }) => {
  await popupPage.waitForSelector('#root')
})

When(
  'the service worker probes X media endpoints',
  async ({ context, extensionId: _, cspViolations }) => {
    const sw =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker'))

    const violations = await sw.evaluate(async () => {
      const recorded: { blockedURI: string; violatedDirective: string }[] = []
      const onViolation = (event: SecurityPolicyViolationEvent) => {
        recorded.push({
          blockedURI: event.blockedURI,
          violatedDirective: event.violatedDirective,
        })
      }
      self.addEventListener('securitypolicyviolation', onViolation)

      try {
        for (const url of [
          'https://video.twimg.com/ext_tw_video/probe.mp4',
          'https://pbs.twimg.com/media/probe.jpg',
        ]) {
          await fetch(url).catch(() => {})
        }
        await new Promise(resolve => setTimeout(resolve, 100))
      } finally {
        self.removeEventListener('securitypolicyviolation', onViolation)
      }

      return recorded
    })

    cspViolations.push(...violations)
  }
)

Then(
  'no CSP connect-src violations should be reported',
  async ({ cspViolations }) => {
    expect(cspViolations).toEqual([])
  }
)
