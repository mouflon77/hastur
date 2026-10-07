import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import {
  ONBOARDING_QUESTIONS,
  type OnboardingAnswers,
} from '#/lib/onboarding'
import { cn } from '#/lib/cn'
import { saveOnboardingAnswerFn } from '#/server/auth'

export function OnboardingForm({
  initial,
  onDone,
}: {
  initial: OnboardingAnswers
  onDone: () => void
}) {
  const save = useServerFn(saveOnboardingAnswerFn)
  const firstOpen = ONBOARDING_QUESTIONS.findIndex(
    (question) => !question.options.some((option) => option.id === initial[question.id]),
  )
  const [step, setStep] = useState(firstOpen === -1 ? 0 : firstOpen)
  const [answers, setAnswers] = useState<OnboardingAnswers>(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const question = ONBOARDING_QUESTIONS[step]
  const selected = answers[question.id]

  return (
    <div className="panel mx-auto mt-10 max-w-xl space-y-6 p-6 md:p-8">
      <div>
        <p className="text-xs font-bold tracking-wide text-brand uppercase">
          {step + 1} of {ONBOARDING_QUESTIONS.length}
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{question.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{question.prompt}</p>
      </div>
      <div className="space-y-2">
        {question.options.map((option) => {
          const active = selected === option.id
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                setAnswers((prev) => ({ ...prev, [question.id]: option.id }))
                setError(null)
              }}
              className={cn(
                'w-full rounded-xl border px-4 py-3 text-left transition-colors',
                active
                  ? 'border-brand/50 bg-brand/15'
                  : 'border-white/10 bg-black/25 hover:border-white/20',
              )}
            >
              <span className="block text-sm font-semibold">{option.label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {option.detail}
              </span>
            </button>
          )
        })}
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          className="btn-glass text-xs"
          disabled={step === 0 || pending}
          onClick={() => setStep((n) => Math.max(0, n - 1))}
        >
          Back
        </button>
        <button
          type="button"
          className="btn-amber text-xs tracking-wide uppercase"
          disabled={!selected || pending}
          onClick={() => {
            if (!selected) return
            setError(null)
            start(async () => {
              try {
                const next = await save({
                  data: { questionId: question.id, optionId: selected },
                })
                const last = step === ONBOARDING_QUESTIONS.length - 1
                if (last && next.onboarded) {
                  onDone()
                  return
                }
                setStep((n) => Math.min(ONBOARDING_QUESTIONS.length - 1, n + 1))
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not save that answer')
              }
            })
          }}
        >
          {pending ? 'Saving…' : step === ONBOARDING_QUESTIONS.length - 1 ? 'Finish' : 'Continue'}
        </button>
      </div>
    </div>
  )
}
