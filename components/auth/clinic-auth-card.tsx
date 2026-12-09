import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Light card frame shared by every sign-in and password page. */
export function ClinicAuthCard({
  title,
  description,
  eyebrow,
  children,
}: {
  title: string;
  description: string;
  /** Small label above the title, e.g. "VELTY Solutions" on the staff pages. */
  eyebrow?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          {eyebrow && (
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
          )}
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    </main>
  );
}
