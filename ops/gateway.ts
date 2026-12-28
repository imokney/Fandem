import { createServer } from 'node:https'
import { request } from 'node:http'
import { readFileSync } from 'node:fs'
const e = process.env,
  origin = new URL(e.APP_ORIGIN!),
  listen = Number(e.TLS_PORT || 8443)
if (origin.protocol !== 'https:' || !e.TLS_CERT || !e.TLS_KEY) throw Error('Missing HTTPS settings')
const server = createServer(
  { cert: readFileSync(e.TLS_CERT), key: readFileSync(e.TLS_KEY), minVersion: 'TLSv1.2' },
  (req, res) => {
    if (req.headers.host !== origin.host || !req.url?.startsWith('/') || req.url.startsWith('//'))
      return res.writeHead(400).end()
    const headers = { ...req.headers }
    for (const h of Object.keys(headers))
      if (
        h.startsWith('x-forwarded-') ||
        ['forwarded', 'connection', 'upgrade', 'proxy-authorization'].includes(h)
      )
        delete headers[h]
    headers['x-forwarded-for'] = req.socket.remoteAddress
    headers['x-forwarded-proto'] = 'https'
    const upstream = request(
      {
        hostname: e.API_HOST || '127.0.0.1',
        port: Number(e.PORT || 4173),
        method: req.method,
        path: req.url,
        headers,
      },
      (r) => {
        res.writeHead(r.statusCode || 502, {
          ...r.headers,
          'referrer-policy': 'no-referrer',
          'x-frame-options': 'DENY',
          'x-content-type-options': 'nosniff',
          'content-security-policy':
            "default-src 'self'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; base-uri 'none'; form-action 'self'",
        })
        r.on('error', () => res.destroy())
        r.pipe(res)
      },
    )
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  },
)
server.on('clientError', (_, socket) => socket.destroy())
server.listen(listen, e.IN_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1', () =>
  console.log('HTTPS', origin.origin),
)
process.once('SIGTERM', () => {
  server.closeAllConnections()
  server.close()
})
