"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

export type BookingLink = { label: string; url: string };

/**
 * Facebook "Book Now" & Google Maps setup (service_social_booking): the links
 * to paste and the steps, so the team does it the same way every time.
 */
export function BookingLinks({ links }: { links: BookingLink[] }) {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(url: string) {
    try {
      // Local setups have no public domain: the link is relative to this site.
      await navigator.clipboard.writeText(url.startsWith("/") ? `${window.location.origin}${url}` : url);
      setCopied(url);
      setTimeout(() => setCopied((current) => (current === url ? null : current)), 1500);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div className="space-y-4 text-sm">
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.url} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{link.label}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">{link.url}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void copy(link.url)} aria-label={`Copy ${link.label}`}>
              {copied === link.url ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied === link.url ? "Copied" : "Copy"}
            </Button>
          </li>
        ))}
      </ul>
      <div className="grid gap-4 sm:grid-cols-2">
        <Checklist
          title="Facebook Page"
          steps={[
            "Open the clinic's Page as an admin, then Edit action button (under the cover photo).",
            "Choose Book with you, then Link to website, and paste the main booking link.",
            "Test the button on a phone (logged out) and book a test slot, then cancel it.",
            "Pin a post with the same link and the clinic hours.",
          ]}
        />
        <Checklist
          title="Google Business Profile (Maps)"
          steps={[
            "Sign in as an owner or manager of the profile, then Edit profile, Contact.",
            "Add the main booking link under Appointment links (Online appointments).",
            "Multi-branch: on each branch's profile use that branch's link.",
            "Check the Book button on Google Maps (may take a few days to show).",
          ]}
        />
      </div>
    </div>
  );
}

function Checklist({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="font-medium">{title}</p>
      <ol className="space-y-1.5">
        {steps.map((step) => (
          <li key={step} className="flex gap-2">
            <input type="checkbox" className="mt-0.5" aria-label={step} />
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
