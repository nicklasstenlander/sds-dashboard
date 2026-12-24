import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  checkInSubmission,
  deleteSubmissions,
  fetchFormBundle,
  fetchForms,
  fetchFormSubmissions,
  fetchPublicForm,
  saveForm,
  submitForm,
  type FormEditorInput,
  type FormField,
  type FormSubmission,
} from '../services/formsService'
import { removeSubmissions } from '../utils/formSubmissionDeletion'

export function useForms() {
  return useQuery({
    queryKey: ['forms'],
    queryFn: fetchForms,
    staleTime: 60 * 1000,
  })
}

export function useFormBundle(formId: string | null) {
  return useQuery({
    queryKey: ['forms', formId],
    queryFn: () => fetchFormBundle(formId!),
    enabled: Boolean(formId),
  })
}

export function usePublicForm(slug: string | undefined) {
  return useQuery({
    queryKey: ['public-form', slug],
    queryFn: () => fetchPublicForm(slug!),
    enabled: Boolean(slug),
    retry: 0,
  })
}

export function useSaveForm() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ formId, input }: { formId?: string; input: FormEditorInput }) => saveForm(input, formId),
    onSuccess: (form) => {
      qc.invalidateQueries({ queryKey: ['forms'] })
      qc.invalidateQueries({ queryKey: ['forms', form.id] })
    },
  })
}

export function useFormSubmissions(formId: string | null) {
  return useQuery({
    queryKey: ['form-submissions', formId],
    queryFn: () => fetchFormSubmissions(formId!),
    enabled: Boolean(formId),
    staleTime: 30 * 1000,
  })
}

export function useSubmitForm() {
  return useMutation({
    // Standardläget pausar mutationen offline, så att knappen snurrar utan att felet visas.
    networkMode: 'always',
    mutationFn: ({ formId, answers, fields, submissionId }: {
      formId: string
      answers: Record<string, unknown>
      fields: FormField[]
      submissionId: string
    }) => submitForm(formId, answers, fields, submissionId),
  })
}

export function useCheckInSubmission(formId: string | null) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ submissionId, checkedIn, checkedInBy }: { submissionId: string; checkedIn: boolean; checkedInBy: string }) =>
      checkInSubmission(submissionId, checkedIn, checkedInBy),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['form-submissions', formId] })
    },
  })
}

export function useDeleteSubmissions(formId: string | null) {
  const qc = useQueryClient()
  const queryKey = ['form-submissions', formId]
  return useMutation({
    mutationFn: (submissionIds: string[]) => deleteSubmissions(submissionIds),
    // En pågående hämtning får inte lägga tillbaka raderna efter raderingen.
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: (deletedIds) => {
      qc.setQueryData<FormSubmission[]>(queryKey, (current) => removeSubmissions(current, deletedIds))
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey })
    },
  })
}
