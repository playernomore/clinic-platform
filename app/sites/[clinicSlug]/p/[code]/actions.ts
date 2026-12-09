"use server";

import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { getPortal } from "@/lib/portal/portal";
import { PORTAL_DOCUMENT_LABEL, type PortalVisit } from "@/lib/portal/rules";
import { PORTAL_NOT_FOUND, portalFailureMessage, preparePortal } from "./shared";

export type PortalVisitView = Omit<PortalVisit, "documents"> & {
  dateLabel: string;
  timeLabel: string;
  documents: { id: string; label: string; dateLabel: string; locked: boolean }[];
};

export type PortalPageView = { patientInitials: string; visits: PortalVisitView[] };

export type PortalActionResult<T> = { ok: true; value: T } | { ok: false; message: string; lockedOut?: boolean };

export async function lookupPortal(input: { slug: string; code: string; last4: string }): Promise<PortalActionResult<PortalPageView>> {
  const ready = await preparePortal(input);
  if ("error" in ready) return { ok: false, message: ready.error };
  const result = await getPortal(ready.code, ready.last4, ready.now);
  if (!result.ok) return { ok: false, ...portalFailureMessage(result, ready.site.theme.phone) };
  // A code from one clinic never opens on another clinic's site.
  if (result.value.clinicId !== ready.site.clinic.id) return { ok: false, message: PORTAL_NOT_FOUND };
  return {
    ok: true,
    value: {
      patientInitials: result.value.patientInitials,
      visits: result.value.visits.map((visit) => ({
        ...visit,
        dateLabel: formatManilaDate(visit.scheduledAt),
        timeLabel: formatManilaTime(visit.scheduledAt),
        documents: visit.documents.map((doc) => ({
          id: doc.id,
          label: PORTAL_DOCUMENT_LABEL[doc.type],
          dateLabel: formatManilaDate(doc.createdAt),
          locked: doc.locked,
        })),
      })),
    },
  };
}
