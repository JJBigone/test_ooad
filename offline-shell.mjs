import { createHash } from 'node:crypto'

export function offlineShell() {
  return {
    name: 'quiz-offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = new Set(['/'])
      function include(filename) {
        if (!filename || files.has('/' + filename)) return
        files.add('/' + filename)
        const output = bundle[filename]
        if (output?.type === 'chunk') for (const dependency of output.imports) include(dependency)
      }
      for (const [filename, output] of Object.entries(bundle)) {
        if ((output.type === 'chunk' && output.isEntry) || filename.endsWith('.css')) include(filename)
      }
      const version = createHash('sha256').update([...files].join('|')).digest('hex').slice(0, 16)
      const source = `
const cacheName = 'ooad-quiz-${version}'
const files = ${JSON.stringify([...files])}
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((name) => name.startsWith('ooad-quiz-') && name !== cacheName).map((name) => caches.delete(name))
  )).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (event.request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName).then((cache) => cache.match('/'))))
  } else if (files.includes(url.pathname) && url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(cacheName).then(async (cache) => await cache.match(url.pathname, { ignoreVary: true }) || fetch(event.request)))
  }
})
`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}
