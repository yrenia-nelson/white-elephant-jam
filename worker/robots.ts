/** The one address search engines may index. Everything else (staging, workers.dev, local dev) is not. */
const INDEXED_HOST = 'whiteelephantjam.com'

export function robotsTxt(hostname: string): string {
  return hostname === INDEXED_HOST ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n'
}
