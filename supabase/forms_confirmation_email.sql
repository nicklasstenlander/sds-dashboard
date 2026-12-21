-- Per-form confirmation email toggle and send tracking.
-- Apply this in the Core SQL editor before deploying send-form-confirmation.

alter table public.forms
  add column if not exists send_confirmation_email boolean not null default true;

alter table public.form_submissions
  add column if not exists confirmation_email_sent_at timestamptz;
