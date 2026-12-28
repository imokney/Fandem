import { request } from 'node:http'
const req = request(
  {
    hostname: '127.0.0.1',
    port: 4173,
    path: '/api/v1/ready',
    headers: { Host: new URL(process.env.APP_ORIGIN).host },
  },
  (res) => {
    res.resume()
    process.exitCode = res.statusCode === 200 ? 0 : 1
  },
)
req.on('error', () => (process.exitCode = 1))
req.setTimeout(3000, () => req.destroy())
req.end()
