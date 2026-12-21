-- Stoppar att en användare kan göra sig själv till admin.
-- Policyn "Admins can delete submissions" litar på user_profiles.role.
-- Befintliga roller ändras inte. Kan köras flera gånger.

-- Inloggade får inte ändra role. Övriga profilfält kan ändras som förut.
REVOKE UPDATE ON public.user_profiles FROM anon, authenticated;
GRANT UPDATE (full_name, cogwork_instructor_name, telavox_agent)
  ON public.user_profiles TO authenticated;

-- Rollen för nya konton läses från app_metadata, som bara servern kan sätta.
-- user_metadata skickas in av användaren själv och får aldrig styra rollen.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  insert into public.user_profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_app_meta_data->>'role', 'teacher')
  );
  return new;
end;
$function$;
