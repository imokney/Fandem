import fs from 'node:fs'
const root = 'packages/contracts/'
const spec = JSON.parse(fs.readFileSync('spec/Fandem-MVP/contracts/openapi.json'))
spec.info.version = JSON.parse(fs.readFileSync('package.json')).version
const s = spec.components.schemas
const str = { type: 'string' },
  num = { type: 'integer' },
  bool = { type: 'boolean' },
  list = (items) => ({ type: 'array', items }),
  ref = (name) => ({ $ref: '#/components/schemas/' + name })
const extra = {
  Account: { channel: str },
  Viewer: {
    organization: str,
    agency: str,
    denied: list(str),
    directory: list({ type: 'object', properties: { id: str, name: str }, required: ['id', 'name'] }),
  },
  Summary: {
    earningsByShift: list({
      type: 'object',
      properties: { shiftId: str, startedAt: str, bps: num, earningsMinor: num },
      required: ['earningsMinor'],
      additionalProperties: false,
      description:
        'Own posted earnings by event date. Missing shiftId means explicitly unlinked. Multiple rates omit bps.',
    }),
    previous: num,
    baseline: list(num),
    target: num,
    targetVersion: num,
    unread: num,
    waiting: num,
    sample: num,
    median: num,
    unassigned: num,
    days: list({
      type: 'object',
      properties: { date: str, net: num, values: list(num), previous: num },
      required: ['date', 'net', 'values', 'previous'],
    }),
  },
  Config: { indicator: bool },
  SourceStatus: { oldestJobAt: str, paused: bool, loseNext: bool, calls: num },
  Member: { accountNames: list(str), chatCount: num, bps: num },
  Shift: {
    chatIds: list(str),
    bps: num,
    transfers: num,
    summary: {
      type: 'object',
      properties: { salesMinor: num, refundsMinor: num, netMinor: num, salesCount: num, commissionBps: num },
      required: ['salesMinor', 'refundsMinor', 'netMinor', 'salesCount'],
      additionalProperties: false,
      description: 'Current totals for own closed shifts. Rate omitted for zero sales or multiple rates.',
    },
  },
  Contact: { active: bool, avatar: str, paidMinor: num, purchases: num },
  Chat: {
    lastText: str,
    lastDirection: str,
    lastAt: str,
    ownerId: str,
    handovers: list({
      type: 'object',
      properties: { actor: str, at: str, kind: str, fromShiftId: str, to: str, note: str },
      required: ['actor', 'at', 'note'],
    }),
    lastIncoming: num,
    operators: list({
      type: 'object',
      properties: { shiftId: str, name: str },
      required: ['shiftId', 'name'],
    }),
    pending: ref('Command'),
    blockedText: str,
    contact: ref('Contact'),
  },
  WorkTask: { needsAssignment: bool },
  Album: { favoriteVersion: num },
  Entry: { version: num, receivedAt: str, imageId: str, albumName: str, translation: str },
  NoteText: { receipt: ref('Command') },
  Command: { calls: num, draftVersion: num },
  SendInput: { draftVersion: num },
  OfferView: { repeated: list(str), recipient: str },
  Notice: { accountId: str },
  Preview: { amountMinor: num },
  ImportResult: { errors: s.Preview.properties.errors },
  TrafficSource: { clickIds: list(str), conversionBps: num, roiBps: num },
  LedgerRow: { provenance: str, earningsMinor: num, bps: num, albumId: str },
  Post: { history: list(str), fileIds: list(str), albumName: str },
  Campaign: { skipped: num, reasons: list(ref('ReasonCount')) },
}
for (const [k, v] of Object.entries(extra)) Object.assign(s[k].properties, v)
s.SourceControlInput.properties.action.enum.push('unsubscribe')
for (const route of Object.values(spec.paths)) {
  const op = route.get
  if (!op) continue
  const extra = []
  if (op.operationId === 'history') extra.push('recent', 'before', 'after')
  if (op.operationId === 'file') extra.push('preview')
  if (op.operationId === 'draft') extra.push('submission')
  if (['auditCsv', 'ledgerCsv'].includes(op.operationId)) extra.push('from', 'to', 'filter')
  if (['audit', 'auditCsv'].includes(op.operationId)) extra.push('actor', 'object')
  for (const name of extra) op.parameters.push({ name, in: 'query', required: false, schema: str })
  if (op.operationId === 'ledgerCsv')
    op.parameters.push({
      name: 'X-FD-Search',
      in: 'header',
      required: false,
      schema: str,
      description: 'Percent-encoded fragment of external_id',
    })
}
Object.assign(s.Summary.properties, {
  groups: { type: 'object', additionalProperties: num },
  team: { type: 'object', additionalProperties: num },
})
const type = (x) =>
  x.additionalProperties?.type === 'integer'
    ? 'Record<string,number>'
    : x.$ref
      ? x.$ref.split('/').at(-1)
      : x.enum
        ? x.enum.map((i) => JSON.stringify(i)).join('|')
        : x.type === 'array'
          ? 'Array<' + type(x.items) + '>'
          : x.type === 'object'
            ? '{' +
              Object.entries(x.properties)
                .map(([k, v]) => k + (x.required?.includes(k) ? '' : '?') + ':' + type(v))
                .join(';') +
              '}'
            : x.type === 'integer'
              ? 'number'
              : x.type
fs.writeFileSync(
  root + 'types.ts',
  '// Generated by node ops/contracts.mjs\n' +
    Object.entries(s)
      .map(([k, v]) => 'export type ' + k + ' = ' + type(v))
      .join('\n') +
    '\n',
)
fs.writeFileSync(root + 'openapi.json', JSON.stringify(spec, null, 2) + '\n')

// The HTTP dispatcher consumes the local table. The network contract shares
// schemas but exposes only routes registered by the network dispatcher.
const pilot = structuredClone(spec)
pilot.info.title = 'Fandem · закрытый командный пилот'
pilot.info.description =
  'HTTPS, cookies by environment, Origin required on writes. Server derives membership from the session.'
pilot.components.securitySchemes = {
  staging: { type: 'apiKey', in: 'cookie', name: '__Host-fd_staging' },
  production: { type: 'apiKey', in: 'cookie', name: '__Host-fd_production' },
}
pilot.security = [{ staging: [] }, { production: [] }]
pilot.paths = {}
for (const [path, route] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(route)) {
    const name = operation.operationId
    if (['demoLogin', 'demoProfiles', 'sourceControl', 'grant', 'logout'].includes(name)) continue
    const scoped = !['ready', 'me'].includes(name)
    const target = (scoped ? '/org/{tenant}' : '') + path
    const item = structuredClone(operation)
    if (scoped) item.parameters.unshift({ name: 'tenant', in: 'path', required: true, schema: str })
    if (name === 'ready') item.security = []
    ;(pilot.paths[target] ??= {})[method] = item
  }
}
for (const name of ['environment', 'live'])
  pilot.paths['/' + name] = {
    get: {
      operationId: name,
      security: [],
      responses: { 200: { description: 'Public state without credentials' } },
    },
  }
const fields = {
  org: { type: ['string', 'null'] },
  id: str,
  name: str,
  password: { type: 'string', writeOnly: true },
  code: { type: 'string', writeOnly: true },
  token: { type: 'string', writeOnly: true },
  email: { type: 'string', format: 'email' },
  next: { type: 'string', writeOnly: true },
  challenge: str,
  timezone: str,
  role: s.Viewer.properties.role,
  accounts: list(str),
  denied: list(str),
  bps: { type: 'integer', minimum: 0, maximum: 10000 },
  active: bool,
  reason: str,
  required: bool,
  archive: bool,
  disconnect: bool,
  channel: { type: 'string', enum: ['none', 'training', 'csv'] },
  externalId: str,
  amountMinor: { type: 'integer', minimum: 1, maximum: 1000000000 },
  shiftId: str,
  parentId: str,
}
const commands = {
  login: 'email password',
  forgot: 'email',
  redeem: 'token email password name?',
  reset: 'token email password',
  factor: 'challenge code',
  profile: '',
  directory: '',
  logout: '',
  switch: 'id',
  disconnect: 'id',
  profileName: 'name',
  password: 'password next code?',
  confirm: 'password code?',
  enroll: 'password',
  recovery: 'password code',
  createOrg: 'name timezone',
  team: '',
  securityAudit: '',
  mfaPolicy: 'required',
  createAccount: 'name channel',
  account: 'id name? archive? disconnect?',
  invite: 'email role accounts denied? bps?',
  member: 'id active role accounts denied? reason',
  resend: 'id',
  cancelInvite: 'id',
  trainingSale: 'id externalId amountMinor shiftId',
  trainingRefund: 'id externalId amountMinor parentId',
  manualSale: 'id externalId amountMinor shiftId?',
  manualRefund: 'id externalId amountMinor parentId',
}
for (const [action, keys] of Object.entries(commands)) {
  const fd = keys.split(' ').filter(Boolean)
  const schema = {
    type: 'object',
    properties: { org: fields.org },
    required: fd.filter((k) => !k.endsWith('?')),
  }
  for (const key of fd) {
    const k = key.replace('?', '')
    schema.properties[k] = fields[k]
  }
  const post = {
    operationId: 'pilot' + action[0].toUpperCase() + action.slice(1),
    requestBody: { required: true, content: { 'application/json': { schema } } },
    responses: {
      200: {
        description: 'Result, next MFA step or delivery state',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['requestId', 'data'],
              properties: {
                requestId: str,
                data: { oneOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] },
              },
            },
          },
        },
      },
      default: { description: 'Rejected or unavailable' },
    },
  }
  if (['login', 'forgot', 'redeem', 'reset', 'factor'].includes(action)) post.security = []
  else if (!['profile', 'directory', 'logout'].includes(action)) schema.required.push('org')
  pilot.paths['/pilot/' + action] = { post }
}
const viewer = pilot.components.schemas.Viewer
viewer.properties.role = {
  ...viewer.properties.role,
  type: ['string', 'null'],
  enum: [...viewer.properties.role.enum, null],
}
for (const k of ['agency', 'organization']) viewer.properties[k] = { type: ['string', 'null'] }
viewer.properties.denied = { type: ['array', 'null'], items: str }
for (const key of Object.keys(pilot.components.schemas))
  if (key !== 'Viewer') pilot.components.schemas[key] = { $ref: './openapi.json#/components/schemas/' + key }
fs.writeFileSync(root + 'pilot.openapi.json', JSON.stringify(pilot, null, 2) + '\n')
