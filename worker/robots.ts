/** The one address search engines may index (the game's main address). Everything else (workers.dev, staging, www, local dev) is not:
 * workers.dev only stands in for work networks that block the .com. */
const INDEXED_HOST = 'whiteelephantjam.com'

export function robotsTxt(hostname: string): string {
  return hostname === INDEXED_HOST ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n'
}
