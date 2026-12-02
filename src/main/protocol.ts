import { isAbsolute, relative, resolve } from 'node:path'

/** Null for another scheme or host, or a path that leaves the folder once decoded, such as `..%2f..%2fetc`. */
export function rendererFile(rendererDir: string, url: string): string | null {
  let parsed: URL
  let path: string
  try {
    parsed = new URL(url)
    path = decodeURIComponent(parsed.pathname)
  } catch {
    return null
  }
  if (parsed.protocol !== 'blueprint:' || parsed.host !== 'app') return null
  const file = resolve(rendererDir, `.${path}`)
  const inside = relative(rendererDir, file)
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : file
}

export function isPopoutUrl(url: string, pageUrl: string): boolean {
  try {
    return new URL(url).href === new URL('popout.html', pageUrl).href
  } catch {
    return false
  }
}
