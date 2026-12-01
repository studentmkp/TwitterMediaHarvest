type PostHtmlOptions = {
  href?: string
  media?: 'image' | 'video' | 'none'
  actions?: number
  quote?: string
}

const actionSlot = (label: string) =>
  `<div class="slot"><div role="button" aria-label="${label}" data-testid="${label}" tabindex="0"><div class="icon-wrap"><svg viewBox="0 0 24 24" class="icon" width="18" height="18" fill="currentColor"><title>${label}</title><path d="M0"></path></svg></div></div></div>`

const mediaHtml = {
  image: '<picture><img src="https://cdn.test/a.jpg"></picture>',
  video: '<video src="https://cdn.test/a.mp4"></video>',
  none: '',
}

/** The shape of a Threads post, as seen on threads.com. */
export const postHtml = ({
  href = '/@zuck/post/DfaNgswkQPG',
  media = 'image',
  actions = 5,
  quote = '',
}: PostHtmlOptions = {}) => `
<div data-pressable-container="true">
  <a href="/@zuck"><img alt="avatar" src="https://cdn.test/avatar.jpg"></a>
  <a href="${href}"><time datetime="2026-11-01T00:00:00.000Z">1d</time></a>
  ${mediaHtml[media]}
  ${quote}
  <div class="bar">${Array.from({ length: actions }, (_, i) => actionSlot(`action-${i}`)).join('')}</div>
</div>`

/** A quoted post is a pressable container of its own. */
export const quoteHtml = (options: PostHtmlOptions = {}) =>
  postHtml({ href: '/@threads/post/DgIVbi0JQPd', actions: 0, ...options })
