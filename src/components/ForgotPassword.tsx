import { Input } from './ui/Input'
import React, { useState } from 'react'
import { User, Lock, Eye, EyeOff, KeyRound, ArrowLeft, CheckCircle2 } from 'lucide-react'
import * as api from '../lib/api'
import type { SecurityQuestion } from '../types'
import { AlertBanner } from './ui/AlertBanner'
import { AuthCard, AuthHeader, AuthShell } from './ui/AuthLayout'
import { Button } from './ui/Button'
import { IconButton } from './ui/IconButton'
import { FormField } from './ui/FormField'
import { CustomSelect } from './ui/CustomSelect'
import { focusFirstInvalidField } from './ui/formValidation'
import { getNewPasswordError } from '../lib/passwordPolicy'

interface ForgotPasswordProps {
  onBackToLogin: () => void
  initialUsername?: string
}

export const ForgotPassword: React.FC<ForgotPasswordProps> = ({ onBackToLogin, initialUsername = '' }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [username, setUsername] = useState(initialUsername)
  const [questions, setQuestions] = useState<SecurityQuestion[]>([])
  const [selection, setSelection] = useState<Array<number | ''>>(['', '', ''])

  const [a1, setA1] = useState('')
  const [a2, setA2] = useState('')
  const [a3, setA3] = useState('')

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [success, setSuccess] = useState(false)

  const handleStart = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    if (!username.trim()) {
      setFieldErrors({ username: 'Username is required.' })
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setFieldErrors({})

    setLoading(true)
    try {
      const res = await api.startSecurityQuestionsRecovery(username)
      setQuestions(res.questions)
      setSelection(res.questions.length === 3 ? res.questions.map(question => question.questionId) : ['', '', ''])
      setStep(2)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  const handleVerify = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    const nextErrors: Record<string, string> = {}
    selection.forEach((id, index) => {
      if (id === '') nextErrors[`question${index}`] = 'Choose one of your security questions.'
    })
    if (!a1.trim()) nextErrors.answer1 = 'Answer 1 is required.'
    if (!a2.trim()) nextErrors.answer2 = 'Answer 2 is required.'
    if (!a3.trim()) nextErrors.answer3 = 'Answer 3 is required.'
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setFieldErrors({})
    setStep(3)
  }

  const handleReset = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)

    const nextErrors: Record<string, string> = {}
    const passwordError = getNewPasswordError(newPassword)
    if (passwordError) nextErrors.newPassword = passwordError.replace('Password is', 'New password is')
    if (!confirmPassword) nextErrors.confirmPassword = 'Confirm password is required.'
    else if (newPassword !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.'
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setFieldErrors({})

    setLoading(true)
    try {
      const answers = selection.flatMap((questionId, index) =>
        questionId === '' ? [] : [{ questionId, answer: [a1, a2, a3][index] }])

      await api.resetPasswordViaSecurityQuestions(username, answers, newPassword)
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell>
      <AuthCard>

        {success ? (
          <>
            <AuthHeader
              icon={<span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/10"><CheckCircle2 className="size-6 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /></span>}
              title="Password reset"
              description="Your password has been updated and all other sessions were signed out. You can now log in with your new password."
            />
            <Button
              onClick={onBackToLogin}
              size="lg"
              className="w-full"
            >
              Return to login
            </Button>
          </>
        ) : (
          <>
            {/* Header */}
            <AuthHeader
              icon={<span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10"><KeyRound className="size-6 text-accent-ink" aria-hidden="true" /></span>}
              title="Account recovery"
              description={
                step === 1 ? 'Enter your username to begin.'
                  : step === 2 ? 'Choose and answer the three security questions you set up.'
                    : 'Create a new password for your account.'
              }
            />

            {/* Step indicator */}
            <div className="flex items-center justify-center gap-2 select-none">
              {[1, 2, 3].map(s => (
                <span
                  key={s}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    s === step ? 'w-6 bg-primary' : s < step ? 'w-6 bg-primary/40' : 'w-1.5 bg-border'
                  }`}
                />
              ))}
            </div>

            {error && (
              <AlertBanner variant="error">{error}</AlertBanner>
            )}

            {step === 1 && (
              <form noValidate onSubmit={handleStart} className="space-y-4">
                <FormField
                  label="Username"
                  required
                  error={fieldErrors.username}
                 
                >
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex w-10 items-center justify-center pointer-events-none">
                      <User className="size-4 text-muted-foreground/70" />
                    </span>
                    <Input
                      type="text"
                      value={username}
                      onChange={e => {
                        setUsername(e.target.value)
                        if (fieldErrors.username) setFieldErrors(previous => ({ ...previous, username: '' }))
                      }}
                      className="pl-10"
                      placeholder="Enter your username"
                      autoComplete="username"
                      autoFocus
                    />
                  </div>
                </FormField>
                <Button
                  type="submit"
                  size="lg"
                  disabled={loading}
                  className="w-full"
                >
                  {loading ? (
                    <div className="w-4 h-4 rounded-full border-2 border-primary-foreground border-t-transparent animate-spin" />
                  ) : (
                    'Continue'
                  )}
                </Button>
              </form>
            )}

            {step === 2 && (
              <form noValidate onSubmit={handleVerify} className="space-y-4">
                {[
                  { q: questions[0]?.question, a: a1, setA: setA1 },
                  { q: questions[1]?.question, a: a2, setA: setA2 },
                  { q: questions[2]?.question, a: a3, setA: setA3 },
                ].map((item, idx) => (
                  <div key={idx} className="space-y-2">
                  {questions.length !== 3 && (
                    <FormField required label={`Security question ${idx + 1}`} error={fieldErrors[`question${idx}`]}>
                      <CustomSelect<number | ''>
                        ariaLabel={`Security question ${idx + 1}`}
                        placeholder="Select a question…"
                        value={selection[idx]}
                        onChange={value => setSelection(previous => previous.map((id, index) => index === idx ? value : id))}
                        options={questions
                          .filter(question => !selection.includes(question.questionId) || question.questionId === selection[idx])
                          .map(question => ({ value: question.questionId, label: question.question }))}
                      />
                    </FormField>
                  )}
                  <FormField
                    label={questions.length === 3 ? item.q : `Answer ${idx + 1}`}
                    required
                    error={fieldErrors[`answer${idx + 1}`]}
                    labelClassName="leading-snug text-foreground"
                  >
                    <Input
                      type="text"
                      value={item.a}
                      maxLength={256}
                      onChange={e => {
                        item.setA(e.target.value)
                        const key = `answer${idx + 1}`
                        if (fieldErrors[key]) setFieldErrors(previous => ({ ...previous, [key]: '' }))
                      }}
                      placeholder="Your answer"
                      autoComplete="off"
                      autoFocus={idx === 0 && questions.length === 3}
                    />
                  </FormField>
                  </div>
                ))}
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                >
                  Verify answers
                </Button>
              </form>
            )}

            {step === 3 && (
              <form noValidate onSubmit={handleReset} className="space-y-4">
                <FormField
                  label="New password"
                  required
                  error={fieldErrors.newPassword}
                 
                >
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex w-10 items-center justify-center pointer-events-none">
                      <Lock className="size-4 text-muted-foreground/70" />
                    </span>
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={e => {
                        setNewPassword(e.target.value)
                        if (fieldErrors.newPassword) setFieldErrors(previous => ({ ...previous, newPassword: '' }))
                      }}
                      className="no-native-reveal pl-10 pr-10"
                      placeholder="••••••••"
                      autoComplete="new-password"
                      autoFocus
                    />
                    {newPassword.length > 0 && (
                      <IconButton
                        type="button"
                        onClick={() => setShowPassword(p => !p)}
                        className="absolute right-1 top-1/2 size-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </IconButton>
                    )}
                  </div>
                </FormField>
                <FormField
                  label="Confirm password"
                  required
                  error={fieldErrors.confirmPassword}
                 
                >
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex w-10 items-center justify-center pointer-events-none">
                      <Lock className="size-4 text-muted-foreground/70" />
                    </span>
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={e => {
                        setConfirmPassword(e.target.value)
                        if (fieldErrors.confirmPassword) setFieldErrors(previous => ({ ...previous, confirmPassword: '' }))
                      }}
                      className="no-native-reveal pl-10"
                      placeholder="••••••••"
                      autoComplete="new-password"
                    />
                  </div>
                </FormField>
                <Button
                  type="submit"
                  size="lg"
                  disabled={loading}
                  className="w-full"
                >
                  {loading ? (
                    <div className="w-4 h-4 rounded-full border-2 border-primary-foreground border-t-transparent animate-spin" />
                  ) : (
                    'Reset password'
                  )}
                </Button>
                {/* Answers are only checked when the reset is submitted, so a rejection lands
                    here and the user needs a way back to correct them. */}
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  disabled={loading}
                  className="w-full"
                  onClick={() => {
                    setError(null)
                    setFieldErrors({})
                    setStep(2)
                  }}
                >
                  Change answers
                </Button>
              </form>
            )}

            <Button
              type="button"
              variant="tertiary"
              onClick={onBackToLogin}
              className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              Back to sign in
            </Button>
          </>
        )}
      </AuthCard>
    </AuthShell>
  )
}
