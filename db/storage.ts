import { mkdir, readFile, writeFile, unlink, access, constants } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { network } from './runtime.ts'
import { media, env } from './connection.ts'
function valid(key: string) {
  if (!key.split('/').every((p) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(p)))
    throw Error('Invalid storage key')
  return key
}
export interface Storage {
  emptyBucket?(): Promise<boolean>
  ready(): Promise<void>
  read(key: string): Promise<Buffer>
  put(key: string, bytes: Buffer): Promise<void>
  remove(key: string): Promise<void>
}
export function localStorage(root: string): Storage {
  const path = (key: string) => join(root, valid(key))
  return {
    ready: () => access(root, constants.R_OK | constants.W_OK),
    read: (key) => readFile(path(key)),
    async put(key, data) {
      const dest = path(key)
      await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
      await writeFile(dest, data, { flag: 'wx', mode: 0o600 })
    },
    remove: (key) => unlink(path(key)),
  }
}
export function s3Storage(
  endpoint: string,
  Bucket: string,
  accessKeyId: string,
  secretAccessKey: string,
): Storage {
  const client = new S3Client({
    endpoint,
    region: env.S3_REGION || 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 2,
    requestHandler: { requestTimeout: 8000, connectionTimeout: 2500 },
  })
  return {
    async emptyBucket() {
      const first = await client.send(new ListObjectsV2Command({ Bucket, MaxKeys: 1 }))
      return first.KeyCount === 0 && !first.IsTruncated
    },
    async ready() {
      await client.send(new HeadBucketCommand({ Bucket }))
    },
    async read(key) {
      const { Body, ContentLength } = await client.send(new GetObjectCommand({ Bucket, Key: valid(key) }))
      if (!Body || !ContentLength || ContentLength > 10485760) {
        if (Body && 'destroy' in Body) Body.destroy()
        throw Error('Object size')
      }
      return Buffer.from(await Body.transformToByteArray())
    },
    async put(key, Body) {
      await client.send(new PutObjectCommand({ Bucket, Key: valid(key), Body, IfNoneMatch: '*' }))
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: valid(key) }))
    },
  }
}
export const storage =
  network && env.S3_ENDPOINT
    ? s3Storage(env.S3_ENDPOINT, env.S3_BUCKET!, env.S3_ACCESS_KEY!, env.S3_SECRET_KEY!)
    : localStorage(media)
