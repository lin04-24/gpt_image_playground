import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateImages } from './images.mjs'

afterEach(() => {
  vi.restoreAllMocks()
})

const imageParams = { size: 'auto', quality: 'auto', output_format: 'png', output_compression: null, moderation: 'auto', n: 1 }

function createImageRequest(overrides = {}) {
  return {
    provider: 'openai',
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'test-key',
    model: 'doubao-seedream-5.5-nsfw',
    apiMode: 'images',
    timeout: 1,
    params: { ...imageParams },
    prompt: 'test',
    inputImages: [],
    mask: null,
    ...overrides,
  }
}

function mockImageResponse() {
  return new Response(JSON.stringify({ data: [{ b64_json: 'aW1hZ2U=' }] }), { status: 200 })
}

describe('worker provider response diagnostics', () => {
  it('attaches bounded, redacted raw payloads to upstream errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      error: {
        message: 'upstream rejected Bearer bearer-secret',
        apiKey: 'json-secret',
        nested: { authorization: 'header-secret' },
      },
      detail: 'x'.repeat(700_000),
    }), { status: 401, headers: { 'Content-Type': 'application/json' } }))

    const error = await generateImages({
      provider: 'openai',
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'local-secret',
      model: 'image-model',
      apiMode: 'images',
      timeout: 1,
      params: { size: 'auto', quality: 'auto', output_format: 'png', output_compression: null, moderation: 'auto', n: 1 },
      prompt: 'test',
      inputImages: [],
      mask: null,
    }).catch((value) => value)

    expect(error).toBeInstanceOf(Error)
    expect(error.status).toBe(401)
    expect(error.message).toContain('Bearer [REDACTED]')
    expect(error.message).not.toContain('bearer-secret')
    expect(error.rawResponsePayload.length).toBeLessThanOrEqual(600_000)
    expect(error.rawResponsePayload).not.toContain('json-secret')
    expect(error.rawResponsePayload).not.toContain('header-secret')
    expect(error.rawResponsePayload).not.toContain('bearer-secret')
  })
})

describe('worker Doubao Seedream moderation compatibility', () => {
  it('omits moderation from Images API generation requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockImageResponse())

    await generateImages(createImageRequest())

    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(String(init.body)).moderation).toBeUndefined()
  })

  it('keeps moderation for other Images API models', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockImageResponse())

    await generateImages(createImageRequest({ model: 'gpt-image-2' }))

    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(String(init.body)).moderation).toBe('auto')
  })

  it('omits moderation from multipart edit requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockImageResponse())

    await generateImages(createImageRequest({
      inputImages: [{ buffer: Buffer.from('input'), mimeType: 'image/png' }],
    }))

    const [, init] = fetchMock.mock.calls[0]
    expect(init.body).toBeInstanceOf(FormData)
    expect(init.body.has('moderation')).toBe(false)
  })

  it('omits moderation from Responses API image tools', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      output: [{ type: 'image_generation_call', result: 'aW1hZ2U=' }],
    }), { status: 200 }))

    await generateImages(createImageRequest({ apiMode: 'responses' }))

    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(String(init.body)).tools[0].moderation).toBeUndefined()
  })

  it('removes moderation from custom provider request bodies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockImageResponse())

    await generateImages(createImageRequest({
      provider: 'custom-openai',
      customProvider: {
        submit: {
          path: 'images/generations',
          contentType: 'json',
          body: { model: '$profile.model', prompt: '$prompt', moderation: 'auto' },
          result: { b64JsonPaths: ['data.*.b64_json'] },
        },
      },
    }))

    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse(String(init.body)).moderation).toBeUndefined()
  })

  it('removes moderation from custom provider multipart fields', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockImageResponse())

    await generateImages(createImageRequest({
      provider: 'custom-openai',
      customProvider: {
        submit: {
          path: 'images/edits',
          contentType: 'multipart',
          body: { model: '$profile.model', prompt: '$prompt', moderation: 'auto' },
          files: [{ field: 'image[]', source: 'inputImages', array: true }],
          result: { b64JsonPaths: ['data.*.b64_json'] },
        },
      },
      inputImages: [{ buffer: Buffer.from('input'), mimeType: 'image/png' }],
    }))

    const [, init] = fetchMock.mock.calls[0]
    expect(init.body).toBeInstanceOf(FormData)
    expect(init.body.has('moderation')).toBe(false)
  })
})
