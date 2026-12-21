-- Grants already applied on Supabase Core so send-form-confirmation can read
-- forms, fields, and options, and claim or release confirmation email sends.
-- GRANT is idempotent and can be re-run safely.

GRANT SELECT ON public.forms TO service_role;
GRANT SELECT, UPDATE ON public.form_submissions TO service_role;
GRANT SELECT ON public.form_options TO service_role;
GRANT SELECT ON public.form_fields TO service_role;
