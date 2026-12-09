import { BRAND } from "@/lib/brand";
import { ClinicAuthCard } from "./clinic-auth-card";

/**
 * Frame for the VELTY staff sign-in pages. Same light card as the clinic
 * login (and VELTYStudio), with a small VELTY Solutions label above it.
 */
export function AdminAuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <ClinicAuthCard title={title} description={subtitle} eyebrow={BRAND.company}>
      {children}
    </ClinicAuthCard>
  );
}
