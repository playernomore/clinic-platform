import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function NoClinic() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>No clinic yet</CardTitle>
        <CardDescription>
          Your account is not linked to a clinic. Ask your clinic owner to add you.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
