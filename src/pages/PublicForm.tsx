import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircle2, Loader2 } from 'lucide-react'
import * as Sentry from '@sentry/react'
import { usePublicForm, useSubmitForm } from '../hooks/useForms'
import type { FormField, FormOption } from '../services/formsService'
import { FormSubmissionError, nextAttempt, type SubmissionAttempt } from '../utils/formSubmission'
import {
  isEmbeddedInIframe,
  notifyPublicFormHeight,
  notifyPublicFormSubmitted,
} from '../utils/publicFormEmbed'

// PostgREST: formuläret finns inte eller är inte längre publicerat.
const NO_ROWS = 'PGRST116'

export function PublicForm() {
  const { slug } = useParams()
  const { data, isLoading, isError, error: loadError } = usePublicForm(slug)
  // En misslyckad omhämtning får inte ta bort ett formulär som någon håller på att fylla i.
  const unavailable = !data || (isError && (loadError as { code?: string } | null)?.code === NO_ROWS)
  const submit = useSubmitForm()
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [submitted, setSubmitted] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const attempt = useRef<SubmissionAttempt | null>(null)
  const embedded = isEmbeddedInIframe()

  const optionsByField = useMemo(() => {
    const map = new Map<string, FormOption[]>()
    ;(data?.options ?? []).forEach((option) => {
      map.set(option.field_id, [...(map.get(option.field_id) ?? []), option])
    })
    return map
  }, [data?.options])

  useEffect(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.style.colorScheme = 'light'
  }, [])

  useEffect(() => {
    notifyPublicFormHeight()
    if (!embedded) return

    const observer = new ResizeObserver(() => {
      notifyPublicFormHeight()
    })
    const shell = document.querySelector('[data-public-form-shell]')
    if (shell) observer.observe(shell)
    if (document.body) observer.observe(document.body)

    return () => observer.disconnect()
  }, [embedded, isLoading, isError, submitted, data, errors, answers])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!data) return

    const nextErrors = validate(data.fields, answers)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    attempt.current = nextAttempt(attempt.current, data.form.id, answers)
    try {
      await submit.mutateAsync({
        formId: data.form.id,
        answers,
        fields: data.fields,
        submissionId: attempt.current.id,
      })
    } catch (error) {
      reportSubmitError(error, data.form.id)
      return
    }

    setSubmitted(true)
    notifyPublicFormSubmitted()
  }

  if (isLoading) {
    return (
      <PublicShell embedded={embedded}>
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-[#DD5C86]" />
        </div>
      </PublicShell>
    )
  }

  if (unavailable) {
    return (
      <PublicShell embedded={embedded}>
        <div className="rounded-2xl border border-[#F4D1CE] bg-white p-8 text-center">
          <p className="text-lg font-bold text-[#0F0005]">Formuläret kunde inte hittas</p>
          <p className="mt-2 text-sm text-[#1A2E2E]">Det kan vara stängt eller länken kan vara fel.</p>
        </div>
      </PublicShell>
    )
  }

  if (submitted) {
    return (
      <PublicShell embedded={embedded}>
        <div className="rounded-2xl border border-[#F4D1CE] bg-white p-8 text-center">
          <CheckCircle2 className="mx-auto mb-4 h-10 w-10 text-[#DD5C86]" />
          <p className="text-xl font-bold text-[#0F0005]">Tack, vi har tagit emot ditt svar.</p>
          <p className="mt-2 text-sm text-[#1A2E2E]">Din anmälan är nu registrerad.</p>
        </div>
      </PublicShell>
    )
  }

  return (
    <PublicShell embedded={embedded}>
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-3">
          <img src="logo.png" alt="Sollentuna Dans & Scenskola" className="h-12 w-12 object-contain" />
          <h1 className="text-3xl font-bold text-[#0F0005]">{data.form.title}</h1>
          {data.form.description && (
            <p className="max-w-2xl whitespace-pre-line text-sm leading-6 text-[#1A2E2E]">{data.form.description}</p>
          )}
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#F4D1CE] bg-white divide-y divide-[#F4D1CE]">
          {data.fields.map((field) => (
            <PublicField
              key={field.key}
              field={field}
              options={optionsByField.get(field.id) ?? []}
              value={answers[field.key]}
              error={errors[field.key]}
              onChange={(value) => setAnswers((current) => ({ ...current, [field.key]: value }))}
            />
          ))}
        </div>

        {submit.isError && (
          <p role="alert" className="rounded-xl border border-[#DD5C86] bg-white p-4 text-sm font-medium text-[#0F0005]">
            Anmälan kunde inte skickas. Kontrollera uppkopplingen och försök igen.
          </p>
        )}

        <button
          type="submit"
          disabled={submit.isLoading}
          className="inline-flex items-center gap-2 rounded-full bg-[#DD5C86] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EE7A9F] focus:outline-none focus:ring-2 focus:ring-[#DD5C86] focus:ring-offset-2 disabled:opacity-60"
        >
          {submit.isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          Skicka svar
        </button>
      </form>
    </PublicShell>
  )
}

function reportSubmitError(error: unknown, formId: string) {
  const failure = error instanceof FormSubmissionError ? error : null
  Sentry.captureException(error, {
    tags: {
      form_id: formId,
      submit_failure: failure?.reason ?? 'unexpected',
      submit_status: failure?.status,
      submit_code: failure?.code,
    },
  })
}

function PublicShell({ children, embedded }: { children: React.ReactNode; embedded: boolean }) {
  return (
    <div
      data-public-form-shell
      className={`${embedded ? '' : 'min-h-screen '}bg-[#FDF6F5] px-4 py-8 text-[#1A2E2E] sm:px-6`}
    >
      <main className="mx-auto max-w-3xl">
        {children}
      </main>
    </div>
  )
}

function PublicField({
  field,
  options,
  value,
  error,
  onChange,
}: {
  field: FormField
  options: FormOption[]
  value: unknown
  error?: string
  onChange: (value: unknown) => void
}) {
  const commonInput = 'w-full rounded-xl border border-[#F4D1CE] bg-white px-3 py-2 text-sm text-[#1A2E2E] placeholder:text-[#1A2E2E]/50 focus:border-[#DD5C86] focus:outline-none focus:ring-2 focus:ring-[#DD5C86]/35'

  return (
    <div className="bg-white p-5">
      <label className="block text-sm font-bold text-[#0F0005]">
        {field.label}
        {field.required && <span className="text-[#DD5C86]"> *</span>}
      </label>
      {field.help_text && <p className="mt-1 text-xs text-[#1A2E2E]">{field.help_text}</p>}

      <div className="mt-3">
        {field.type === 'long_text' ? (
          <textarea
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value)}
            rows={4}
            className={commonInput}
          />
        ) : field.type === 'checkboxes' || field.type === 'course_choice' ? (
          <div className="grid gap-2">
            {options.map((option) => {
              const selected = Array.isArray(value) && value.includes(option.key)
              return (
                <label
                  key={option.key}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                    selected
                      ? 'border-[#DD5C86] bg-[#F4D1CE]'
                      : 'border-[#F4D1CE] bg-white hover:border-[#F192AC] hover:bg-[#FDF6F5]'
                  }`}
                >
                  <span className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) => {
                        const current = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
                        onChange(event.target.checked ? [...current, option.key] : current.filter((item) => item !== option.key))
                      }}
                      className="mt-1 h-4 w-4 rounded border-[#F192AC] accent-[#DD5C86] text-[#DD5C86] focus:ring-[#DD5C86]/40"
                    />
                    <OptionText option={option} />
                  </span>
                </label>
              )
            })}
          </div>
        ) : field.type === 'radio' ? (
          <div className="grid gap-2">
            {options.map((option) => (
              <label
                key={option.key}
                className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                  value === option.key
                    ? 'border-[#DD5C86] bg-[#F4D1CE]'
                    : 'border-[#F4D1CE] bg-white hover:border-[#F192AC] hover:bg-[#FDF6F5]'
                }`}
              >
                <span className="flex items-start gap-3">
                  <input
                    type="radio"
                    name={field.key}
                    checked={value === option.key}
                    onChange={() => onChange(option.key)}
                    className="mt-1 h-4 w-4 border-[#F192AC] accent-[#DD5C86] text-[#DD5C86] focus:ring-[#DD5C86]/40"
                  />
                  <OptionText option={option} />
                </span>
              </label>
            ))}
          </div>
        ) : field.type === 'select' ? (
          <select
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value)}
            className={commonInput}
          >
            <option value="">Välj...</option>
            {options.map((option) => (
              <option key={option.key} value={option.key}>{option.label}</option>
            ))}
          </select>
        ) : (
          <input
            type={field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : field.type === 'date' ? 'date' : 'text'}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value)}
            className={commonInput}
          />
        )}
      </div>

      {error && <p className="mt-2 text-xs font-medium text-[#DD5C86]">{error}</p>}
    </div>
  )
}

function OptionText({ option }: { option: FormOption }) {
  const details = [option.day_time, option.location, option.level].filter(Boolean)
  return (
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-[#0F0005]">{option.label}</span>
      {option.description && <span className="mt-0.5 block text-xs leading-5 text-[#1A2E2E]">{option.description}</span>}
      {details.length > 0 && <span className="mt-1 block text-xs text-[#1A2E2E]">{details.join(' · ')}</span>}
    </span>
  )
}

function validate(fields: FormField[], answers: Record<string, unknown>) {
  const errors: Record<string, string> = {}
  fields.forEach((field) => {
    if (!field.required) return
    const value = answers[field.key]
    const empty = Array.isArray(value) ? value.length === 0 : !String(value ?? '').trim()
    if (empty) errors[field.key] = 'Fältet är obligatoriskt'
  })
  return errors
}
