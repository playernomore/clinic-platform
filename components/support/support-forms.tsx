"use client";

import { useActionState, useEffect, useRef } from "react";
import { Loader2, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { BODY_MAX, SUBJECT_MAX, SUPPORT_CATEGORIES } from "@/lib/support/rules";

/**
 * Support forms (025), shared by the clinic app's Support page and the Control
 * Panel inbox. Each takes its server action, so the same form posts to
 * whichever side is showing it.
 */

export type SupportFormState = { status: "idle" | "ok" | "error"; message?: string; at?: number };

type Action = (state: SupportFormState, form: FormData) => Promise<SupportFormState>;

const initial: SupportFormState = { status: "idle" };

function Message({ state }: { state: SupportFormState }) {
  if (state.status === "idle" || !state.message) return null;
  return (
    <p
      key={state.at}
      role={state.status === "error" ? "alert" : "status"}
      className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-emerald-700"}
    >
      {state.message}
    </p>
  );
}

/** Clears the form after a successful send. */
function useResetOnOk(state: SupportFormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "ok") ref.current?.reset();
  }, [state]);
  return ref;
}

export function NewTicketForm({ action, emailHint }: { action: Action; emailHint?: string | null }) {
  const [state, formAction, pending] = useActionState(action, initial);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={formAction} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
        <div className="grid gap-1.5">
          <Label htmlFor="subject">Subject</Label>
          <Input id="subject" name="subject" required minLength={3} maxLength={SUBJECT_MAX} placeholder="e.g. Patients cannot book on Saturday" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="category">Type</Label>
          <NativeSelect id="category" name="category" defaultValue="question">
            {SUPPORT_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="body">How can we help?</Label>
        <Textarea
          id="body"
          name="body"
          required
          maxLength={BODY_MAX}
          rows={6}
          className="min-h-32"
          placeholder="What happened, what you expected, and the screen you were on. Please do not include patient or client details."
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send to VELTY support
        </Button>
        {emailHint && <span className="text-xs text-muted-foreground">We reply to {emailHint} and here.</span>}
        <Message state={state} />
      </div>
    </form>
  );
}

export function ReplyForm({
  action,
  ticketId,
  staff = false,
  placeholder = "Write a reply…",
}: {
  action: Action;
  ticketId: string;
  /** Control Panel: adds "Send and close". */
  staff?: boolean;
  placeholder?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initial);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={formAction} className="grid gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <Label htmlFor="reply-body" className="sr-only">
        Reply
      </Label>
      <Textarea id="reply-body" name="body" required maxLength={BODY_MAX} rows={5} className="min-h-28" placeholder={placeholder} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" name="close" value="" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} {staff ? "Send reply" : "Send"}
        </Button>
        {staff && (
          <Button type="submit" name="close" value="1" variant="outline" disabled={pending}>
            Send and close
          </Button>
        )}
        <Message state={state} />
      </div>
    </form>
  );
}
