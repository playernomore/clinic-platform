-- =============================================================================
-- 029: Tighter permissions on patients and appointments.
--
--   Before: one FOR ALL policy (001) let any active member, secretaries
--   included, delete a patient straight through the API. That cascades to the
--   patient's appointments, charts and file records, with no audit row.
--
--   After:
--   * Members (owner, doctor, secretary) still read, add and edit.
--     (The app writes through SECURITY DEFINER RPCs; these policies only
--     govern direct API calls.)
--   * Only the clinic owner can delete a patient or an appointment directly.
--   * A direct delete leaves an audit row (patient.deleted /
--     appointment.deleted). Cascades from deleting a whole clinic are not
--     logged (the clinic and its trail go together).
--   Idempotent: safe to run twice.
-- =============================================================================

DROP POLICY IF EXISTS "Members manage clinic patients" ON public.patients;
DROP POLICY IF EXISTS "Members read clinic patients" ON public.patients;
DROP POLICY IF EXISTS "Members add clinic patients" ON public.patients;
DROP POLICY IF EXISTS "Members update clinic patients" ON public.patients;
DROP POLICY IF EXISTS "Owners delete clinic patients" ON public.patients;

CREATE POLICY "Members read clinic patients" ON public.patients
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id));
CREATE POLICY "Members add clinic patients" ON public.patients
  FOR INSERT TO authenticated
  WITH CHECK (public.is_clinic_member(clinic_id));
CREATE POLICY "Members update clinic patients" ON public.patients
  FOR UPDATE TO authenticated
  USING (public.is_clinic_member(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id));
CREATE POLICY "Owners delete clinic patients" ON public.patients
  FOR DELETE TO authenticated
  USING (public.is_clinic_owner(clinic_id));

DROP POLICY IF EXISTS "Members manage clinic appointments" ON public.appointments;
DROP POLICY IF EXISTS "Members read clinic appointments" ON public.appointments;
DROP POLICY IF EXISTS "Members add clinic appointments" ON public.appointments;
DROP POLICY IF EXISTS "Members update clinic appointments" ON public.appointments;
DROP POLICY IF EXISTS "Owners delete clinic appointments" ON public.appointments;

CREATE POLICY "Members read clinic appointments" ON public.appointments
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id));
CREATE POLICY "Members add clinic appointments" ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_clinic_member(clinic_id));
CREATE POLICY "Members update clinic appointments" ON public.appointments
  FOR UPDATE TO authenticated
  USING (public.is_clinic_member(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id));
CREATE POLICY "Owners delete clinic appointments" ON public.appointments
  FOR DELETE TO authenticated
  USING (public.is_clinic_owner(clinic_id));

-- Audit rows for direct deletes. Cascades are skipped: if the clinic is gone
-- (whole clinic removed) or, for an appointment, its patient is gone (patient
-- removed), only the top-level delete is logged.
CREATE OR REPLACE FUNCTION public.audit_row_deleted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = OLD.clinic_id) THEN
    RETURN OLD;
  END IF;
  IF TG_TABLE_NAME = 'appointments' THEN
    IF NOT EXISTS (SELECT 1 FROM public.patients WHERE id = OLD.patient_id) THEN
      RETURN OLD;
    END IF;
  END IF;
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (
    OLD.clinic_id,
    auth.uid(),
    CASE TG_TABLE_NAME WHEN 'patients' THEN 'patient.deleted' ELSE 'appointment.deleted' END,
    TG_TABLE_NAME,
    OLD.id,
    jsonb_build_object('via', CASE WHEN auth.uid() IS NULL THEN 'server' ELSE 'api' END)
  );
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_row_deleted() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS patients_audit_delete ON public.patients;
CREATE TRIGGER patients_audit_delete
  AFTER DELETE ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_deleted();

DROP TRIGGER IF EXISTS appointments_audit_delete ON public.appointments;
CREATE TRIGGER appointments_audit_delete
  AFTER DELETE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_deleted();
