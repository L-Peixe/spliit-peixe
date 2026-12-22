import { randomId } from '@/lib/api'
import { env } from '@/lib/env'
import { getRuntimeFeatureFlags } from '@/lib/featureFlags'
import { POST as route } from 'next-s3-upload/route'

const upload = route.configure({
  key(req, filename) {
    const [, extension] = filename.match(/(\.[^\.]*)$/) ?? [null, '']
    const timestamp = new Date().toISOString()
    const random = randomId()
    return `document-${timestamp}-${random}${extension.toLowerCase()}`
  },
  endpoint: env.S3_UPLOAD_ENDPOINT,
  // forcing path style is only necessary for providers other than AWS
  forcePathStyle: !!env.S3_UPLOAD_ENDPOINT,
})

export const POST = async (...args: Parameters<typeof upload>) => {
  // The flag only hides the button; the route answers for itself.
  const { enableExpenseDocuments } = await getRuntimeFeatureFlags()
  if (!enableExpenseDocuments) return new Response(null, { status: 404 })
  return upload(...args)
}
