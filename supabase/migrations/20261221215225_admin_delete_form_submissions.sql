-- Låter inloggade med rollen admin radera formulärsvar i CORE.
-- Lärare och reception kan läsa och checka in som tidigare, men inte radera.
-- Incheckningen ligger som kolumner på form_submissions och följer med raden.
-- Kan köras flera gånger.

GRANT DELETE ON public.form_submissions TO authenticated;

DROP POLICY IF EXISTS "Admins can delete submissions" ON public.form_submissions;
CREATE POLICY "Admins can delete submissions"
ON public.form_submissions
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE user_profiles.id = (SELECT auth.uid())
      AND user_profiles.role::text = 'admin'
  )
);
