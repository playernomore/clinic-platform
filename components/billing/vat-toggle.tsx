"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { setVatAction } from "@/app/app/billing/actions";
import { Button } from "@/components/ui/button";

/** Owner setting: VAT-registered clinics also remove the 12% VAT for Senior/PWD patients. */
export function VatToggle({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>
        VAT-registered clinic: <strong>{enabled ? "Yes" : "No"}</strong>
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await setVatAction(!enabled);
            setMessage(result.message);
            if (result.ok) router.refresh();
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {enabled ? "Mark as not VAT-registered" : "Mark as VAT-registered"}
      </Button>
      {message && <span className="text-muted-foreground">{message}</span>}
    </div>
  );
}
