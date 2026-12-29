import { afterEach, describe, it, expect, vi } from 'vitest'
import { compressImageFile, prepareUploadFile } from './imageCompression'

describe('compressImageFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  it('passes through PDF files unchanged', async () => {
    const pdf = new File(['%PDF-1.4 test content'], 'test.pdf', { type: 'application/pdf' })
    const result = await compressImageFile(pdf)
    expect(result).toBe(pdf)
  })

  it('passes through HEIC files when createImageBitmap is not supported or throws', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('HEIC not supported')))
    const heic = new File([new Uint8Array(400 * 1024)], 'photo.heic', { type: 'image/heic' })
    const result = await compressImageFile(heic)
    expect(result).toBe(heic)
  })

  it('compresses HEIC files when createImageBitmap succeeds', async () => {
    const close = vi.fn()
    const drawImage = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({
      width: 4000,
      height: 2000,
      close,
    }))
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (callback: BlobCallback) => callback(new Blob([new Uint8Array(50)], { type: 'image/webp' })),
    } as unknown as HTMLCanvasElement
    const realCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) =>
      tagName === 'canvas' ? canvas : realCreateElement(tagName)) as typeof document.createElement)
    const heic = new File([new Uint8Array(400 * 1024)], 'photo.heic', { type: 'image/heic' })

    const result = await compressImageFile(heic)

    expect(result).not.toBe(heic)
    expect(result.type).toBe('image/webp')
    expect(result.name).toBe('photo.webp')
  })

  // Safari cannot encode WebP and returns a PNG. The file has to say PNG, or the scanner and the
  // vault receive bytes whose name and type disagree with their contents.
  it('names the file after the format the browser really produced', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4000, height: 2000, close: vi.fn() }))
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (callback: BlobCallback) => callback(new Blob([new Uint8Array(50)], { type: 'image/png' })),
    } as unknown as HTMLCanvasElement
    const realCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) =>
      tagName === 'canvas' ? canvas : realCreateElement(tagName)) as typeof document.createElement)
    const jpeg = new File([new Uint8Array(400 * 1024)], 'receipt.jpg', { type: 'image/jpeg' })

    const result = await compressImageFile(jpeg)

    expect([result.name, result.type]).toEqual(['receipt.png', 'image/png'])
  })

  it('passes through small images under 300KB', async () => {
    const smallImage = new File([new Uint8Array(100 * 1024)], 'small.jpg', { type: 'image/jpeg' })
    const result = await compressImageFile(smallImage)
    expect(result).toBe(smallImage)
  })

  it('resizes a large PNG and emits a smaller WebP file', async () => {
    const close = vi.fn()
    const drawImage = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({
      width: 4000,
      height: 2000,
      close,
    }))
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (callback: BlobCallback) => callback(new Blob([new Uint8Array(50)], { type: 'image/webp' })),
    } as unknown as HTMLCanvasElement
    const realCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) =>
      tagName === 'canvas' ? canvas : realCreateElement(tagName)) as typeof document.createElement)
    const png = new File([new Uint8Array(400 * 1024)], 'large.png', { type: 'image/png' })

    const result = await compressImageFile(png)

    expect(result).not.toBe(png)
    expect(result.type).toBe('image/webp')
    expect(result.name).toBe('large.webp')
    expect(canvas.width).toBe(2000)
    expect(canvas.height).toBe(1000)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2000, 1000)
    expect(close).toHaveBeenCalledOnce()
  })
})

describe('prepareUploadFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('turns even a small iPhone photo into a JPEG the preview and the amount reader understand', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 40, height: 20, close: vi.fn() }))
    const canvas = {
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (callback: BlobCallback) => callback(new Blob(['jpeg'], { type: 'image/jpeg' })),
    } as unknown as HTMLCanvasElement
    const realCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) =>
      tagName === 'canvas' ? canvas : realCreateElement(tagName)) as typeof document.createElement)

    const result = await prepareUploadFile(new File(['heic'], 'IMG_1.HEIC', { type: '' }))

    expect([result.name, result.type]).toEqual(['IMG_1.jpg', 'image/jpeg'])
  })

  it('uploads the original where the browser cannot open it, and never touches other files', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('unsupported')))
    const heic = new File(['heic'], 'a.heic', { type: 'image/heic' })
    const png = new File(['png'], 'a.png', { type: 'image/png' })
    expect(await prepareUploadFile(heic)).toBe(heic)
    expect(await prepareUploadFile(png)).toBe(png)
  })
})
