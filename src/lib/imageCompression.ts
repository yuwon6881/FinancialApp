function extensionFor(type: string): string {
  if (type === 'image/png') return '.png'
  if (type === 'image/jpeg') return '.jpg'
  return '.webp'
}

/** True for an iPhone photo in Apple's own format, by its type or, when the browser gives none, its name. */
export function isHeicFile(file: File): boolean {
  return HEIC_TYPE.test(file.type) || HEIC_NAME.test(file.name)
}

export interface CompressOptions {
  maxEdge?: number
  quality?: number
}

const HEIC_TYPE = /^image\/hei[cf]$/i
const HEIC_NAME = /\.hei[cf]$/i

/**
 * An iPhone photo in Apple's own format, as a JPEG when this browser can open it. Neither the
 * preview in most browsers nor the amount reader understands HEIC, so the receipt was kept but
 * could not be shown or read. A browser that cannot open it either uploads the original.
 */
export async function prepareUploadFile(file: File): Promise<File> {
  if (!isHeicFile(file)) return file
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      if (!context) return file
      context.drawImage(bitmap, 0, 0)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92))
      return blob
        ? new File([blob], file.name.replace(HEIC_NAME, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified })
        : file
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}

export async function compressImageFile(file: File, options: CompressOptions = {}): Promise<File> {
  const { maxEdge = 2000, quality = 0.8 } = options

  // Skip non-images (PDF, JSON, XML etc)
  if (!file.type.startsWith('image/')) return file

  // Skip when already under ~300 KB
  if (file.size <= 300 * 1024) return file

  try {
    const bitmap = await createImageBitmap(file)
    let width = bitmap.width
    let height = bitmap.height

    if (width > maxEdge || height > maxEdge) {
      if (width > height) {
        height *= maxEdge / width
        width = maxEdge
      } else {
        width *= maxEdge / height
        height = maxEdge
      }
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width)
    canvas.height = Math.round(height)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }

    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file)

          // Safari cannot encode WebP and hands back a PNG instead. Labelling those bytes WebP
          // sent the scanner and the vault a file whose name and type said one thing and whose
          // contents said another, so the file is named after what it really is.
          const type = blob.type || 'image/webp'
          const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, '') + extensionFor(type), {
            type,
            lastModified: Date.now(),
          })
          
          resolve(compressedFile.size < file.size ? compressedFile : file)
        },
        'image/webp',
        quality
      )
    })
  } catch {
    // Fall back to original file on any error
    return file
  }
}
