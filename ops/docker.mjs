import { readFileSync } from 'node:fs'
process.env.DATABASE_URL = 'postgres://fandem:' + readFileSync('/run/fd/db', 'utf8') + '@db/fandem'
await import('../apps/api/dist/apps/api/main.js')
