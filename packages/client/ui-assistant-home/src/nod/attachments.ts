/** Nod attachment presentation. Harness owns each byte, staging receipt and durable reference. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef, FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import type { FileUploadReceiptId } from '@deepseek-ai/dsh-client-file-upload'
import type { SessionId } from '@deepseek-ai/dsh-session'

type Attachment = ImageAttachmentRef | FileAttachmentRef
const media = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const fileTypes: Record<string, string> = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }

function mimeType(ref: Attachment): string {
  if ('mediaType' in ref) return ref.mediaType
  const ext = ref.name.split('.').at(-1)?.toLowerCase() ?? ''
  const type = Object.hasOwn(fileTypes, ext) ? fileTypes[ext] : undefined
  return type ?? 'application/octet-stream'
}

/** Present refs from either an accepted prompt or the current Session's upload staging area. */
export function nodArtifact(ref: Attachment, receiptId?: string) {
  return { id: receiptId ?? ref.attachmentId, name: ref.name ?? 'Image', size: ref.bytes, mimeType: mimeType(ref),
    url: `/api/nod/attachment?${new URLSearchParams({ ref: JSON.stringify(ref) })}` }
}

function validRef(value: unknown): value is Attachment {
  if (!value || typeof value !== 'object' || !('attachmentId' in value) || typeof value.attachmentId !== 'string'
    || !/^sha256:[a-f0-9]{64}$/.test(value.attachmentId) || !('bytes' in value) || typeof value.bytes !== 'number'
    || !Number.isSafeInteger(value.bytes) || value.bytes < 0) return false
  if ('name' in value && (typeof value.name !== 'string' || value.name.length > 255 || /[/\\\u0000-\u001f]/u.test(value.name) || value.name === '.' || value.name === '..')) return false
  if (!('mediaType' in value)) return 'name' in value && typeof value.name === 'string' && value.name.length > 0
  return typeof value.mediaType === 'string' && media.includes(value.mediaType)
    && 'width' in value && typeof value.width === 'number' && Number.isSafeInteger(value.width) && value.width > 0
    && 'height' in value && typeof value.height === 'number' && Number.isSafeInteger(value.height) && value.height > 0
}

/** Register authenticated previews and verify draft receipts against the exact receiving Session. */
export function installNodAttachments(ctx: Context): void {
  ctx.connection.fetch.register({ path: '/api/uploads/renew', methods: ['POST'], requestBody: 'buffered', fetch: async (request) => {
    const body: unknown = await request.json().catch(() => undefined)
    if (!body || typeof body !== 'object' || !('ids' in body) || !Array.isArray(body.ids) || body.ids.length > 100
      || !body.ids.every(id => typeof id === 'string' && id.length <= 100) || !('threadId' in body) || typeof body.threadId !== 'string')
      return Response.json({ error: 'Invalid attachment draft.' }, { status: 400 })
    const agent = ctx.get('agents')?.get(body.threadId as SessionId)
    const uploads = ctx.get('fileUploads')
    const artifacts = agent && uploads ? body.ids.flatMap((id: string) => {
      const staged = uploads.resolve(agent, id as FileUploadReceiptId)
      return staged ? [nodArtifact(staged.attachment, id)] : []
    }) : []
    return Response.json(artifacts, { headers: { 'cache-control': 'no-store' } })
  } })
  ctx.connection.fetch.register({ path: '/api/nod/attachment', methods: ['GET'], requestBody: 'buffered', fetch: async (request) => {
    const raw = new URL(request.url).searchParams.get('ref')
    let ref: unknown
    try { if (raw && raw.length <= 1500) ref = JSON.parse(raw) } catch { /* Invalid reference below. */ }
    if (!validRef(ref)) return new Response('Invalid attachment reference.', { status: 400 })
    const store = ctx.get('attachments')
    if (!store) return new Response('The attachment store is unavailable.', { status: 503 })
    const headers = { 'content-type': mimeType(ref), 'content-security-policy': "sandbox; default-src 'none'", 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' }
    try {
      if ('mediaType' in ref) {
        const image = await store.readImage(ref, request.signal)
        return new Response(new Uint8Array(image.data), { headers })
      }
      const iterator = store.readFileStream(ref, request.signal)[Symbol.asyncIterator]()
      const first = await iterator.next()
      let next = first
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (next.done) { controller.close(); return }
          controller.enqueue(next.value)
          next = await iterator.next()
        },
        async cancel() { await iterator.return?.() },
      })
      return new Response(stream, { headers })
    } catch (error) {
      if (request.signal.aborted) throw error
      return new Response('Attachment unavailable.', { status: 404 })
    }
  } })
}
