import { NextResponse } from "next/server";

import { isClinician } from "@/lib/consult/notes";
import { isUuid } from "@/lib/records/rules";
import {
  canEditProfile,
  letterheadContact,
  listDoctorProfiles,
  readBrandingImage,
  uploadBrandingImage,
} from "@/lib/settings/documents";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/**
 * Rx letterhead logo and doctor signatures (private clinic-branding bucket).
 * GET  ?kind=logo | ?kind=signature&member=<id>  preview for owners/doctors
 * POST multipart: kind, member (signature), file
 * A signature preview is shown only to the doctor and the owner.
 */

async function target(kind: string | null, member: string | null) {
  const ctx = await getStaffContext();
  if (!ctx || !isClinician(ctx.role)) return null;
  if (kind === "logo") return { ctx, kind: "logo" as const };
  if (kind === "signature" && member && isUuid(member)) {
    const profile = (await listDoctorProfiles(ctx)).find((item) => item.memberId === member);
    if (!profile || !canEditProfile(ctx, profile)) return null;
    return { ctx, kind: "signature" as const, profile };
  }
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const found = await target(url.searchParams.get("kind"), url.searchParams.get("member"));
  if (!found) return new NextResponse("Not found", { status: 404 });
  const path = found.kind === "logo" ? letterheadContact(found.ctx).logoPath : found.profile.signaturePath;
  const image = await readBrandingImage(found.ctx, path);
  if (!image) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Blob([image.bytes as BlobPart], { type: image.mime }), {
    headers: { "content-type": image.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, message: "Upload failed." }, { status: 400 });
  const found = await target(String(form.get("kind") ?? ""), String(form.get("member") ?? ""));
  if (!found) return NextResponse.json({ ok: false, message: "You can't change this image." }, { status: 403 });
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, message: "Choose an image." }, { status: 400 });
  const result = await uploadBrandingImage(
    found.ctx,
    found.kind === "logo" ? { kind: "logo" } : { kind: "signature", memberId: found.profile.memberId },
    file,
    currentTime(),
  );
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
