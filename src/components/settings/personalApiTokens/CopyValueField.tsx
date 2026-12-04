import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { FormField } from '../../ui/FormField'
import { IconButton } from '../../ui/IconButton'
import { Input } from '../../ui/Input'

/** A read-only value with its own copy action, for handing a credential or link to another app. */
export function CopyValueField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  useEffect(() => {
    if (state === 'idle') return
    const timer = window.setTimeout(() => setState('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [state])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('failed')
    }
  }

  return (
    <FormField
      label={label}
      hint={state === 'failed' ? 'Copying is blocked here. Select the text and copy it yourself.' : hint}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Input
          value={value}
          readOnly
          spellCheck={false}
          className="min-w-0 flex-1 font-mono text-label"
          onFocus={event => event.currentTarget.select()}
        />
        <IconButton variant="secondary" label={'Copy ' + label.toLowerCase()} onClick={() => void copy()}>
          {state === 'copied' ? <Check aria-hidden="true" className="size-4 text-positive" /> : <Copy aria-hidden="true" className="size-4" />}
        </IconButton>
      </div>
      <span className="sr-only" role="status">{state === 'copied' ? label + ' copied.' : ''}</span>
    </FormField>
  )
}
