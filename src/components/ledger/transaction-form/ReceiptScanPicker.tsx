import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import React from 'react'
import { Capacitor } from '@capacitor/core'
import { captureReceiptPhoto, isReceiptCameraCancelled } from '../../../lib/native/receiptCamera'
import { openNativeFilePicker } from '../../../lib/native/systemHandoff'
import { Calculator, Camera, Image, X, Loader2 } from 'lucide-react'
import { PerimeterBeam } from '../../ui/PerimeterBeam'

interface ReceiptScanPickerProps {
  isScanning: boolean
  showScanPicker: boolean
  setShowScanPicker: (value: boolean) => void
  scanFileInputRef: React.RefObject<HTMLInputElement | null>
  scanGalleryInputRef: React.RefObject<HTMLInputElement | null>
  handleScanReceipt: (file: File) => void
  setScanError: (err: string | null) => void
  label?: string
  scanningLabel?: string
  /**
   * Shared-receipt scanning. Flat props rather than one `split` object because the
   * refs would then be reached through a prop object, which counts as reading a ref
   * during render. Without handleSplitScan the second button is not rendered.
   */
  handleSplitScan?: (file: File) => void
  isSplitScanning?: boolean
  showSplitPicker?: boolean
  setShowSplitPicker?: (value: boolean) => void
  splitCameraInputRef?: React.RefObject<HTMLInputElement | null>
  splitGalleryInputRef?: React.RefObject<HTMLInputElement | null>
}

// Shared by both pickers' source rows. The rows themselves are written inline
// rather than extracted into a component: the file inputs are reached through refs,
// and a ref passed as a component prop is a render-time read the compiler rejects.
const SOURCE_BUTTON = 'flex-1 min-w-0 whitespace-nowrap gap-2 border border-border/70 bg-surface-2/60 font-medium text-foreground hover:bg-surface-2'
const CANCEL_BUTTON = 'px-3 text-muted-foreground hover:bg-surface-2 hover:text-foreground'

export function ReceiptScanPicker({
  isScanning,
  showScanPicker,
  setShowScanPicker,
  scanFileInputRef,
  scanGalleryInputRef,
  handleScanReceipt,
  setScanError,
  label = 'Scan receipt',
  scanningLabel = 'Scanning receipt...',
  handleSplitScan,
  isSplitScanning = false,
  showSplitPicker = false,
  setShowSplitPicker,
  splitCameraInputRef,
  splitGalleryInputRef,
}: ReceiptScanPickerProps) {
  // Keyed off the callbacks, not the refs: `Boolean(ref)` counts as handing a ref to
  // a function, and the two always arrive together anyway.
  const splitEnabled = handleSplitScan !== undefined && setShowSplitPicker !== undefined
  const busy = isScanning || isSplitScanning
  // Either picker takes over the whole row, so the buttons it replaces never
  // shift position while a source is being chosen.
  const pickingSource = (showScanPicker || showSplitPicker) && !busy

  const scanFromNativeCamera = async (onFile: (file: File) => void, close: () => void) => {
    setScanError(null)
    try {
      const file = await captureReceiptPhoto()
      if (file) {
        close()
        onFile(file)
      }
    } catch (error) {
      if (!isReceiptCameraCancelled(error)) {
        setScanError('The camera could not capture this receipt. Check camera access and try again.')
      }
    }
  }

  return (
    <div className="sm:col-span-2">
      <Input
        ref={scanFileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0]
          if (file) { setShowScanPicker(false); handleScanReceipt(file) }
        }}
      />
      <Input
        ref={scanGalleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0]
          if (file) { setShowScanPicker(false); handleScanReceipt(file) }
        }}
      />
      {splitEnabled && (
        <>
          <Input
            ref={splitCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) { setShowSplitPicker?.(false); handleSplitScan?.(file) }
            }}
          />
          <Input
            ref={splitGalleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) { setShowSplitPicker?.(false); handleSplitScan?.(file) }
            }}
          />
        </>
      )}

      {!pickingSource && (
        <div className={splitEnabled ? 'grid grid-cols-2 gap-2' : 'flex'}>
          <Button variant="tertiary"
            size="sm"
            type="button"
            disabled={busy}
            onClick={() => {
              setScanError(null)
              if (!busy) setShowScanPicker(true)
            }}
            className={`w-full min-w-0 gap-2 border border-border/70 font-medium ${
              isScanning
                ? 'perimeter-beam-host relative cursor-not-allowed overflow-hidden bg-primary/8 text-accent-ink hover:bg-primary/8'
                : 'bg-surface-2/60 text-foreground hover:bg-surface-2'
            }`}
          >
            {isScanning && <PerimeterBeam size={40} />}
            {isScanning ? (
              <><Loader2 className="size-3.5 shrink-0 animate-spin" /><span className="truncate">{scanningLabel}</span></>
            ) : (
              <><Camera className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{label}</span></>
            )}
          </Button>
          {splitEnabled && (
            <Button variant="tertiary"
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => {
                setScanError(null)
                if (!busy) setShowSplitPicker?.(true)
              }}
              className={`w-full min-w-0 gap-2 border border-border/70 font-medium ${
                isSplitScanning
                  ? 'perimeter-beam-host relative cursor-not-allowed overflow-hidden bg-primary/8 text-accent-ink hover:bg-primary/8'
                  : 'bg-surface-2/60 text-foreground hover:bg-surface-2'
              }`}
            >
              {isSplitScanning && <PerimeterBeam size={40} />}
              {isSplitScanning ? (
                <><Loader2 className="size-3.5 shrink-0 animate-spin" /><span className="truncate">Reading items…</span></>
              ) : (
                <><Calculator className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">Calculate my share</span></>
              )}
            </Button>
          )}
        </div>
      )}

      {pickingSource && showScanPicker && (
        <div className="flex gap-2">
          <Button variant="tertiary"
            type="button"
            onClick={() => Capacitor.isNativePlatform()
              ? void scanFromNativeCamera(handleScanReceipt, () => setShowScanPicker(false))
              : openNativeFilePicker(scanFileInputRef.current)}
            className={SOURCE_BUTTON}
          >
            <Camera className="size-3.5 shrink-0" /><span className="truncate">Take Photo</span>
          </Button>
          <Button variant="tertiary"
            type="button"
            onClick={() => openNativeFilePicker(scanGalleryInputRef.current)}
            className={SOURCE_BUTTON}
          >
            <Image className="size-3.5 shrink-0" /><span className="truncate">Upload Photo</span>
          </Button>
          <Button variant="tertiary"
            type="button"
            onClick={() => setShowScanPicker(false)}
            aria-label="Cancel"
            className={CANCEL_BUTTON}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {pickingSource && !showScanPicker && showSplitPicker && (
        <div className="flex gap-2">
          <Button variant="tertiary"
            type="button"
            onClick={() => Capacitor.isNativePlatform()
              ? void scanFromNativeCamera(file => handleSplitScan?.(file), () => setShowSplitPicker?.(false))
              : openNativeFilePicker(splitCameraInputRef?.current)}
            className={SOURCE_BUTTON}
          >
            <Camera className="size-3.5 shrink-0" /><span className="truncate">Take Photo</span>
          </Button>
          <Button variant="tertiary"
            type="button"
            onClick={() => openNativeFilePicker(splitGalleryInputRef?.current)}
            className={SOURCE_BUTTON}
          >
            <Image className="size-3.5 shrink-0" /><span className="truncate">Upload Photo</span>
          </Button>
          <Button variant="tertiary"
            type="button"
            onClick={() => setShowSplitPicker?.(false)}
            aria-label="Cancel"
            className={CANCEL_BUTTON}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  )
}
