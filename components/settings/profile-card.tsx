import { ProfileForm } from "@/components/settings/profile-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { roleLabel } from "@/lib/settings/data";
import { getStaffProfile } from "@/lib/settings/profiles";
import { requireStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

/** 033: loads a profile the viewer may see and shows the form. Server component. */
export async function ProfileCard({ who }: { who: "me" | string }) {
  const ctx = await requireStaffContext();
  if (ctx.mode === "demo") {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">Staff profiles are switched off in the demo.</CardContent>
      </Card>
    );
  }
  const profile = await getStaffProfile(ctx, who);
  if (!profile) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          {who === "me" ? "Your profile could not be found." : "Only the clinic owner can open other staff profiles."}
        </CardContent>
      </Card>
    );
  }
  const details = profile.private;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(currentTime());
  return (
    <Card>
      <CardHeader>
        <CardTitle>{profile.displayName || profile.loginEmail || "Staff member"}</CardTitle>
        <CardDescription>
          <span className="capitalize">{roleLabel(profile.role)}</span>
          {profile.loginEmail && <> · signs in as {profile.loginEmail}</>}
          {!profile.isActive && <> · deactivated</>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ProfileForm
          today={today}
          values={{
            memberId: profile.memberId,
            displayName: profile.displayName ?? "",
            contactEmail: details?.contact_email ?? "",
            mobile: details?.mobile ?? "",
            homeAddress: details?.home_address ?? "",
            birthday: details?.birthday ?? "",
            hasConsent: !!details?.consent_at,
            hasPhoto: profile.hasPhoto,
            isYou: profile.isYou,
          }}
        />
      </CardContent>
    </Card>
  );
}
