import { readStaffPhoto } from "@/lib/settings/profiles";
import { getStaffContext } from "@/lib/staff/context";

/** GET /api/staff-photo/{memberId}: a colleague's photo, for people in the same clinic only (033). */
export async function GET(_request: Request, { params }: RouteContext<"/api/staff-photo/[memberId]">) {
  const { memberId } = await params;
  const ctx = await getStaffContext();
  if (!ctx) return new Response("Not found", { status: 404 });
  const photo = await readStaffPhoto(ctx, memberId);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(photo.bytes as BodyInit, {
    headers: {
      "Content-Type": photo.mime,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
