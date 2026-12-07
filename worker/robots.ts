/** The one address search engines may index (the game's main address). Everything else (staging, whiteelephantjam.com, local dev) is not. */
const INDEXED_HOST = 'white-elephant-jam.cc.workers.dev'

export function robotsTxt(hostname: string): string {
  return hostname === INDEXED_HOST ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n'
}
