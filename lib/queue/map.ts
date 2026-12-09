import type { AppointmentRow, PatientRow } from "@/types/database";
import type { QueueItem } from "./rules";

type PatientSummary = Pick<PatientRow, "id" | "full_name" | "birth_date" | "sex" | "senior_pwd_id">;

export function toQueueItem(appt: AppointmentRow, patient: PatientSummary | undefined): QueueItem {
  return {
    id: appt.id,
    queueNumber: appt.queue_number,
    status: appt.status,
    visitType: appt.visit_type,
    selfCheckedIn: appt.self_checked_in === true,
    scheduledAt: appt.scheduled_at,
    checkedInAt: appt.checked_in_at,
    consultStartedAt: appt.consult_started_at,
    completedAt: appt.completed_at,
    branch: appt.branch_name,
    doctor: appt.requested_doctor,
    hmo: appt.hmo_provider,
    bookingRef: appt.booking_ref,
    confirmation: appt.confirmation_status ?? null,
    patientChange: appt.patient_cancelled_at ? "cancelled" : appt.patient_rescheduled_at ? "rescheduled" : null,
    patientCancelReason: appt.patient_cancel_reason ?? null,
    patient: {
      id: appt.patient_id,
      name: patient?.full_name ?? "Unknown patient",
      birthDate: patient?.birth_date ?? null,
      sex: patient?.sex ?? null,
      seniorPwd: !!patient?.senior_pwd_id,
    },
  };
}
