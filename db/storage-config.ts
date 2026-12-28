// Use the same validation for the API, vault and preflight. Never echo connection details.
export function validateStorage(e: NodeJS.ProcessEnv, mode: string) {
  if (!e.S3_ENDPOINT && !e.S3_BUCKET && !e.S3_REGION && !e.S3_ACCESS_KEY && !e.S3_SECRET_KEY) return 'disk'
  if (!e.S3_ENDPOINT || !e.S3_BUCKET?.includes(mode) || !e.S3_ACCESS_KEY?.trim() || !e.S3_SECRET_KEY?.trim())
    throw Error('Неполная конфигурация S3')
  const url = URL.parse(e.S3_ENDPOINT)
  if (
    !url ||
    url.origin !== e.S3_ENDPOINT ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw Error('Проверьте адрес хранилища')
  if (e.S3_REGION && !/^[a-z0-9-]+$/.test(e.S3_REGION)) throw Error('Проверьте регион S3')
  return 's3'
}
