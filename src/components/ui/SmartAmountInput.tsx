import React, { type InputHTMLAttributes, useEffect, useRef, useState } from 'react'
import { Button } from './Button'
import { amountText, evaluateMathString } from '../../lib/math'
import { Input } from './Input'

interface SmartAmountInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /**
   * `inline` tucks the operator keys inside the field while it has focus (compact forms).
   * `tray` gives them a full-width row of their own under the field, always visible, for a form
   * where the amount is the hero.
   */
  calculator?: 'inline' | 'tray'
  leadingAdornment?: React.ReactNode
  /** `end` lines figures up in a column of amounts. */
  align?: 'start' | 'end'
  /** Digits kept after the point. Two, for money; a share is priced finer than that. */
  decimals?: number
}

const OPERATOR_KEYS = [
  ['+', '+', 'Add'],
  ['−', '-', 'Subtract'],
  ['×', '×', 'Multiply'],
  ['÷', '÷', 'Divide'],
] as const

export const SmartAmountInput = React.forwardRef<HTMLInputElement, SmartAmountInputProps>((props, forwardedRef) => {
  const { className, onChange, onKeyDown, onFocus, onBlur, value, calculator = 'inline', leadingAdornment, align = 'start', decimals = 2, ...inputProps } = props
  const inputRef = useRef<HTMLInputElement | null>(null)
  /** What the field held when it was entered. Passing through it changes nothing. */
  const enteredWithRef = useRef<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [failedExpression, setFailedExpression] = useState<string | null>(null)
  const feedbackId = React.useId()
  const [inputWidth, setInputWidth] = useState(0)

  const setRef = (node: HTMLInputElement | null) => {
    inputRef.current = node
    if (typeof forwardedRef === 'function') forwardedRef(node)
    else if (forwardedRef) forwardedRef.current = node
  }

  // Measure the input's rendered width so the calculator toolbar only appears
  // when there is genuinely room for it. On a narrow field (e.g. a half-width
  // grid cell) the absolutely-positioned toolbar would otherwise cover the
  // digits entirely, so we hide it below a usable threshold.
  // The tray has a row of its own, so nothing there depends on the width.
  const isTray = calculator === 'tray'
  useEffect(() => {
    const node = inputRef.current
    if (!node || isTray) return
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) setInputWidth(entry.target.getBoundingClientRect().width)
    })
    ro.observe(node)
    return () => ro.disconnect()
  }, [isTray])

  // Only surface the calculator toolbar on a comfortably wide field. Below this
  // the ~150px toolbar would cover most of the input, so we hide it and let the
  // field behave as a plain amount entry (math via the =/Enter key still works).
  const allowCalculator = inputWidth >= 260

  const publishValue = (nextValue: string) => {
    const input = inputRef.current
    if (!input) return
    // Set the DOM value, then invoke the onChange prop directly with a
    // synthetic-shaped event. We deliberately do NOT dispatch a native `input`
    // event: this field is rendered inside a modal that is portaled to
    // document.body, so a native event bubbles to body and never reaches
    // React's delegated listener on the app root -- onChange would silently
    // never fire (breaking the = button and blur evaluation). Calling the prop
    // directly is portal-safe. The consumer re-runs its currency mask on the
    // value we pass, so keeping exactly two decimals (see evaluate) is required.
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, nextValue)
    onChange?.({ target: input, currentTarget: input } as React.ChangeEvent<HTMLInputElement>)
  }

  const evaluate = () => {
    const expression = inputRef.current?.value.trim() ?? ''
    if (!expression) return
    const result = evaluateMathString(expression, decimals)
    setFailedExpression(result === null ? expression : null)
    // Publish a fixed 2-decimal string ("12.30", not "12.3"). Consumers that
    // re-run the value through a currency mask (the ledger amount field) treat
    // digits as cents, so a dropped trailing zero would be re-parsed as a
    // different number ("12.3" -> "1.23"). Keeping exactly two decimals is
    // stable through that round-trip and correct for plain consumers too.
    if (result !== null) publishValue(amountText(result, decimals))
  }



  const appendOperator = (operator: string) => {
    const current = inputRef.current?.value ?? ''
    if (!current) return
    const next = /[+\-×÷*/]$/.test(current)
      ? `${current.slice(0, -1)}${operator}`
      : `${current}${operator}`
    setFailedExpression(null)
    publishValue(next)
  }

  const isReadOnly = Boolean(inputProps.readOnly || inputProps.disabled)
  const showCalculator = !isTray && focused && allowCalculator && !isReadOnly
  // The answer before "=": once the field holds an operator (a leading minus is just a sign),
  // show what it works out to, so nobody has to commit an expression to check it.
  const expression = String(value ?? '')
  const calculationError = !isReadOnly && failedExpression === expression.trim()
  const describedBy = [inputProps['aria-describedby'], calculationError && feedbackId].filter(Boolean).join(' ') || undefined
  const liveResult = /[+\-×÷*/]/.test(expression.slice(1)) ? evaluateMathString(expression, decimals) : null

  return (
    <div className="w-full">
      {/* The inline keys centre on this box alone; the live-result line below must not shift them. */}
      <div className="relative">
        {leadingAdornment}
        <Input
          {...inputProps}
          ref={setRef}
          value={value}
          type="text"
          inputMode="decimal"
          aria-invalid={calculationError || inputProps['aria-invalid']}
          aria-describedby={describedBy}
          className={`${className ?? ''} ${align === 'end' ? 'text-right tabular-nums' : 'text-left'} transition-all duration-200 ${showCalculator ? 'pr-40' : ''}`}
          onChange={event => {
            if (isReadOnly) return
            if (!/^-?[0-9.()+\-*/×÷\s]*$/.test(event.target.value)) return
            setFailedExpression(null)
            onChange?.(event)
          }}
          onFocus={event => {
            enteredWithRef.current = event.target.value
            if (!isReadOnly) setFocused(true)
            onFocus?.(event)
          }}
          onBlur={event => {
            // Resolve any pending expression (e.g. "12.00×5.00") when leaving the
            // field, matching the =/Enter behaviour.
            if (!isReadOnly && event.target.value !== enteredWithRef.current) evaluate()
            setFocused(false)
            onBlur?.(event)
          }}
          onKeyDown={event => {
            if (isReadOnly) return
            if (event.key === 'Enter' || event.key === '=') {
              event.preventDefault()
              evaluate()
            }
            onKeyDown?.(event)
          }}
        />

        {showCalculator && (
          // Pointer-only because it exists only while the field is focused, so a tab stop on it unmounts under the focus and drops focus to the page.
          <div
            data-smart-amount-calculator
            className="absolute right-2 top-1/2 flex -translate-y-1/2 items-stretch overflow-hidden rounded-full border border-border/70 bg-card shadow-(--app-shadow) [&_button]:!h-8 [&_button]:!min-h-0 [&_button]:!min-w-0"
          >
            {OPERATOR_KEYS.map(([label, operator, ariaLabel]) => (
              <Button
                variant="tertiary"
                size="sm"
                key={operator}
                type="button"
                tabIndex={-1}
                aria-label={ariaLabel}
                onMouseDown={event => event.preventDefault()}
                onClick={() => appendOperator(operator)}
                className="h-8 rounded-none border-r border-border/60 px-2.5 text-body font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground active:scale-95"
              >
                {label}
              </Button>
            ))}
            <Button
              variant="tertiary"
              size="sm"
              type="button"
              tabIndex={-1}
              aria-label="Calculate result"
              onMouseDown={event => event.preventDefault()}
              onClick={() => evaluate()}
              className="h-8 rounded-none bg-primary px-3 text-body font-semibold text-primary-foreground transition-colors hover:bg-primary/90 active:scale-95"
            >
              =
            </Button>
          </div>
        )}
      </div>

      {calculationError && (
        <p id={feedbackId} role="alert" className="mt-1.5 px-1 text-caption text-destructive">
          Could not calculate. Check the expression and try again.
        </p>
      )}

      {!isTray && !isReadOnly && liveResult !== null && (
        <p aria-live="polite" className="mt-1.5 px-1 text-caption text-muted-foreground tabular-nums">
          {expression} = <span className="font-semibold text-foreground">{amountText(liveResult, decimals)}</span>
        </p>
      )}

      {isTray && !isReadOnly && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p aria-live="polite" className="min-w-0 truncate text-caption text-muted-foreground tabular-nums">
            {liveResult !== null
              ? <>= <span className="text-label font-semibold text-foreground">{amountText(liveResult, decimals)}</span></>
              : null}
          </p>
          <div data-smart-amount-calculator className="flex shrink-0 items-center gap-1 rounded-full bg-surface-2 p-1 dark:bg-surface-3">
            {OPERATOR_KEYS.map(([label, operator, ariaLabel]) => (
              <Button
                variant="tertiary"
                size="icon"
                key={operator}
                type="button"
                aria-label={ariaLabel}
                onMouseDown={event => event.preventDefault()}
                  onClick={() => appendOperator(operator)}
                className="rounded-full text-callout text-foreground hover:bg-surface-3 dark:hover:bg-card lg:size-9"
              >
                {label}
              </Button>
            ))}
            <Button
              size="icon"
              type="button"
              aria-label="Calculate result"
              onMouseDown={event => event.preventDefault()}
                onClick={() => evaluate()}
              className="rounded-full bg-primary text-callout font-semibold text-primary-foreground hover:bg-primary/90 lg:size-9"
            >
              =
            </Button>
          </div>
        </div>
      )}
    </div>
  )
})

SmartAmountInput.displayName = 'SmartAmountInput'
