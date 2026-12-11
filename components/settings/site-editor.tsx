"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Lock, Plus, Save, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { MANAGE_CUTOFF_OPTIONS, MAX_HMOS, MAX_SERVICES, SLOT_CAPACITY_OPTIONS, SLOT_OPTIONS, type SiteDraft } from "@/lib/settings/site";
import type { ScheduleWindow } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { PlanTier } from "@/types/database";
import { GalleryManager } from "./gallery-manager";
import { ImageUpload } from "./image-upload";
import { SiteActionsProvider, useSiteActions, type SiteEditorActions } from "./site-actions";

type Features = { gallery: boolean; maxGallery: number; branchPages: boolean; maxBranches: number; maxDoctors: number };

type Props = {
  initial: SiteDraft;
  tier: PlanTier;
  features: Features;
  siteUrl: string;
  clinicName: string;
  /** Control Panel: actions bound to one clinic. Omitted = the signed-in owner's own clinic. */
  actions?: SiteEditorActions;
};

const SECTIONS = [
  ["brand", "Brand"],
  ["about", "About & contact"],
  ["hours", "Hours"],
  ["services", "Services & HMOs"],
  ["doctors", "Doctors"],
  ["branches", "Branches"],
  ["gallery", "Gallery"],
] as const;

export function SiteEditor({ actions, ...props }: Props) {
  return (
    <SiteActionsProvider actions={actions}>
      <SiteEditorForm {...props} />
    </SiteActionsProvider>
  );
}

function SiteEditorForm({ initial, tier, features, siteUrl, clinicName }: Omit<Props, "actions">) {
  const { save: saveSite } = useSiteActions();
  const router = useRouter();
  const [draft, setDraft] = useState<SiteDraft>(initial);
  const [saved, setSaved] = useState<SiteDraft>(initial);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  function update<K extends keyof SiteDraft>(key: K, value: SiteDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  function save() {
    startTransition(async () => {
      const result = await saveSite(draft);
      setMessage({ ok: result.ok, text: result.message });
      if (result.ok) {
        setSaved(draft);
        router.refresh();
      }
    });
  }

  const multiBranch = draft.branches.length > 1;

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-30 -mx-4 flex flex-wrap items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <nav aria-label="Website sections" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {SECTIONS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="shrink-0 rounded-md px-2.5 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span className="hidden text-sm text-muted-foreground sm:inline">{uploading ? "Uploading photos…" : dirty ? "Unsaved changes" : "All changes saved"}</span>
          <Button asChild variant="outline" size="sm">
            <a href={siteUrl} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden /> View site
            </a>
          </Button>
          <Button size="sm" onClick={save} disabled={pending || !dirty || uploading} title={uploading ? "Wait for the photos to finish uploading" : undefined}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            Save
          </Button>
        </div>
        {message && (
          <p aria-live="polite" className={cn("w-full text-sm", message.ok ? "text-emerald-700" : "text-destructive")}>
            {message.text}
          </p>
        )}
      </div>

      <Section id="brand" title="Brand" description="Logo and colors used across your website and booking page.">
        <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
          <div className="space-y-1.5">
            <Label>Logo</Label>
            <ImageUpload variant="logo" label="Upload logo" value={draft.logoUrl} onChange={(url) => update("logoUrl", url)} />
            <p className="text-xs text-muted-foreground">Square PNG or JPG, up to 5 MB.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField label="Main color" value={draft.primaryColor} onChange={(value) => update("primaryColor", value)} />
            <ColorField label="Background tint" value={draft.accentColor} onChange={(value) => update("accentColor", value)} />
            <div
              className="flex items-center gap-3 rounded-lg border p-3 sm:col-span-2"
              style={{ background: draft.accentColor }}
              aria-label="Color preview"
            >
              <span className="rounded-md px-3 py-1.5 text-sm font-medium text-white" style={{ background: draft.primaryColor }}>
                Book an appointment
              </span>
              <span className="text-sm font-medium" style={{ color: draft.primaryColor }}>
                Preview
              </span>
            </div>
          </div>
        </div>
      </Section>

      <Section id="about" title="About & contact" description="What patients read first, and how they reach you.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Specialty" value={draft.specialty} onChange={(v) => update("specialty", v)} max={80} placeholder="Pediatrics" />
          <Field label="City" value={draft.city} onChange={(v) => update("city", v)} max={80} />
          <Field
            className="sm:col-span-2"
            label="Tagline"
            value={draft.tagline}
            onChange={(v) => update("tagline", v)}
            max={160}
            placeholder="Gentle care for growing families."
          />
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="about">About the clinic</Label>
            <Textarea id="about" value={draft.about} maxLength={1500} rows={5} onChange={(e) => update("about", e.target.value)} />
          </div>
          <Field label="Phone" value={draft.phone} onChange={(v) => update("phone", v)} max={40} placeholder="0917 000 0000" />
          <Field label="Email" value={draft.email} onChange={(v) => update("email", v)} max={254} type="email" />
          <Field className="sm:col-span-2" label="Address" value={draft.address} onChange={(v) => update("address", v)} max={200} />
        </div>
      </Section>

      <Section id="hours" title="Clinic hours" description="Patients can book online inside these hours.">
        <ScheduleEditor value={draft.schedule} onChange={(value) => update("schedule", value)} />
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="slot">Appointment length</Label>
          <NativeSelect id="slot" value={draft.slotMinutes} onChange={(e) => update("slotMinutes", Number(e.target.value))}>
            {SLOT_OPTIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} minutes
              </option>
            ))}
          </NativeSelect>
        </div>
      </Section>

      <Section
        id="booking-limits"
        title="Online booking limits"
        description="Control how many patients can book online. Walk-ins you add at the front desk are never blocked. When a day is full, the booking page shows it as fully booked."
      >
        <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="slot-capacity">Patients per time slot, per doctor</Label>
            <NativeSelect
              id="slot-capacity"
              value={draft.slotCapacity}
              onChange={(e) => update("slotCapacity", Number(e.target.value))}
            >
              {SLOT_CAPACITY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "patient" : "patients"}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Field
            label="Max online bookings per doctor per day"
            value={draft.maxDailyPerDoctor}
            onChange={(v) => update("maxDailyPerDoctor", v.replace(/\D/g, ""))}
            max={3}
            placeholder="No limit"
          />
          <Field
            label={multiBranch ? "Max online bookings per branch per day" : "Max online bookings per day (whole clinic)"}
            value={draft.maxDailyPerBranch}
            onChange={(v) => update("maxDailyPerBranch", v.replace(/\D/g, ""))}
            max={3}
            placeholder="No limit"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Leave a box blank for no limit. You can also set a different daily limit for each doctor below.
        </p>
        <div className="space-y-1.5 border-t pt-4 sm:max-w-sm">
          <Label htmlFor="manage-cutoff">Patients can cancel or reschedule online</Label>
          <NativeSelect id="manage-cutoff" value={draft.manageCutoff} onChange={(e) => update("manageCutoff", e.target.value)}>
            {MANAGE_CUTOFF_OPTIONS.map((hours) => (
              <option key={hours} value={String(hours)}>
                {hours === 0 ? "Until the visit time" : `Up to ${hours} ${hours === 1 ? "hour" : "hours"} before`}
              </option>
            ))}
            <option value="off">Off (patients call the clinic)</option>
          </NativeSelect>
          <p className="text-xs text-muted-foreground">
            Confirmations and reminders include a link. Patients confirm with the last 4 digits of their mobile number and
            can reschedule up to 2 times. Changes show on your queue.
          </p>
        </div>
        <label className="flex items-start gap-2 border-t pt-4 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={draft.selfWalkIns !== false}
            onChange={(e) => update("selfWalkIns", e.target.checked)}
          />
          <span>
            Walk-ins can join the queue from the lobby QR code
            <span className="block text-xs text-muted-foreground">
              Patients with a booking can always check themselves in. Print the poster from the Queue page.
            </span>
          </span>
        </label>
        <div className="space-y-1.5 border-t pt-4">
          <Label htmlFor="sms-language">SMS language</Label>
          <NativeSelect
            id="sms-language"
            value={draft.smsLanguage ?? "en"}
            onChange={(e) => update("smsLanguage", e.target.value === "taglish" ? "taglish" : "en")}
          >
            <option value="en">English</option>
            <option value="taglish">Taglish</option>
          </NativeSelect>
          <p className="text-xs text-muted-foreground">
            For SMS confirmations and day-before reminders (prepaid SMS credits). Emails stay in English.
          </p>
        </div>
      </Section>

      <Section id="services" title="Services & HMOs">
        <ListEditor
          items={draft.services}
          max={MAX_SERVICES}
          addLabel="Add service"
          onChange={(items) => update("services", items)}
          blank={{ name: "", description: "" }}
          render={(item, set) => (
            <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
              <Input aria-label="Service name" placeholder="Service" value={item.name} maxLength={80} onChange={(e) => set({ ...item, name: e.target.value })} />
              <Input
                aria-label="Service description"
                placeholder="Short description"
                value={item.description}
                maxLength={300}
                onChange={(e) => set({ ...item, description: e.target.value })}
              />
            </div>
          )}
        />
        <HmoEditor value={draft.hmos} onChange={(value) => update("hmos", value)} />
      </Section>

      <Section
        id="doctors"
        title="Doctors"
        description={`Shown on your website and in online booking. Package ${tier} includes ${features.maxDoctors >= 50 ? "unlimited" : features.maxDoctors} doctor${features.maxDoctors === 1 ? "" : "s"}.`}
      >
        <ListEditor
          items={draft.doctors}
          max={features.maxDoctors}
          addLabel="Add doctor"
          limitNote={`Package ${tier} includes ${features.maxDoctors} doctor${features.maxDoctors === 1 ? "" : "s"}. Ask VELTYCare to upgrade for more.`}
          onChange={(items) => update("doctors", items)}
          blank={{ id: "", name: "", title: "", bio: "", branches: [], maxDaily: "" }}
          render={(item, set) => (
            <div className="grid flex-1 gap-2 sm:grid-cols-2">
              <Input aria-label="Doctor name" placeholder="Dra. Maria Santos" value={item.name} maxLength={80} onChange={(e) => set({ ...item, name: e.target.value })} />
              <Input aria-label="Title" placeholder="Pediatrician, FPPS" value={item.title} maxLength={80} onChange={(e) => set({ ...item, title: e.target.value })} />
              <Input
                aria-label="Online bookings per day for this doctor"
                placeholder={draft.maxDailyPerDoctor ? `Online bookings per day (default ${draft.maxDailyPerDoctor})` : "Online bookings per day (no limit)"}
                inputMode="numeric"
                className="sm:col-span-2"
                value={item.maxDaily}
                maxLength={3}
                onChange={(e) => set({ ...item, maxDaily: e.target.value.replace(/\D/g, "") })}
              />
              <Textarea
                aria-label="Short bio"
                placeholder="Short bio"
                className="sm:col-span-2"
                rows={2}
                maxLength={600}
                value={item.bio}
                onChange={(e) => set({ ...item, bio: e.target.value })}
              />
              {multiBranch && (
                <fieldset className="min-w-0 sm:col-span-2">
                  <legend className="text-xs text-muted-foreground">Sees patients at (none ticked = all branches)</legend>
                  <div className="mt-1 flex flex-wrap gap-3">
                    {draft.branches
                      .filter((branch) => branch.id)
                      .map((branch) => (
                        <label key={branch.id} className="flex items-center gap-1.5 text-sm">
                          <input
                            type="checkbox"
                            checked={item.branches.includes(branch.id)}
                            onChange={(e) =>
                              set({
                                ...item,
                                branches: e.target.checked
                                  ? [...item.branches, branch.id]
                                  : item.branches.filter((id) => id !== branch.id),
                              })
                            }
                          />
                          {branch.name}
                        </label>
                      ))}
                  </div>
                </fieldset>
              )}
            </div>
          )}
        />
      </Section>

      <Section
        id="branches"
        title="Branches"
        description={
          features.maxBranches === 1
            ? `Package ${tier} includes one location.`
            : `Package ${tier} includes ${features.maxBranches >= 999 ? "unlimited branches, each with its own page" : `up to ${features.maxBranches} branches`}.`
        }
      >
        <ListEditor
          items={draft.branches}
          max={features.maxBranches}
          min={1}
          addLabel="Add branch"
          limitNote={`Your clinic includes ${features.maxBranches} branch${features.maxBranches === 1 ? "" : "es"}. Add an Extra Branch in Add-ons for more.`}
          onChange={(items) => update("branches", items)}
          blank={{ id: "", name: "", address: "", phone: "", schedule: [] }}
          render={(item, set) => (
            <div className="grid flex-1 gap-2 sm:grid-cols-2">
              <Input aria-label="Branch name" placeholder="Main Clinic" value={item.name} maxLength={80} onChange={(e) => set({ ...item, name: e.target.value })} />
              <Input aria-label="Branch phone" placeholder="Phone (optional)" value={item.phone} maxLength={40} onChange={(e) => set({ ...item, phone: e.target.value })} />
              <Input
                aria-label="Branch address"
                placeholder="Address"
                className="sm:col-span-2"
                value={item.address}
                maxLength={200}
                onChange={(e) => set({ ...item, address: e.target.value })}
              />
              {multiBranch && (
                <div className="space-y-2 sm:col-span-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={item.schedule.length > 0}
                      onChange={(e) => set({ ...item, schedule: e.target.checked ? draft.schedule : [] })}
                    />
                    Different hours from the main clinic hours
                  </label>
                  {item.schedule.length > 0 && <ScheduleEditor value={item.schedule} onChange={(schedule) => set({ ...item, schedule })} />}
                </div>
              )}
            </div>
          )}
        />
      </Section>

      <Section id="gallery" title="Photo gallery" description="Photoshoot pictures for your Gallery page and home page.">
        {features.gallery ? (
          <GalleryManager
            items={draft.gallery}
            max={features.maxGallery}
            clinicName={clinicName}
            onBusyChange={setUploading}
            onChange={(change) => {
              setDraft((current) => ({ ...current, gallery: change(current.gallery) }));
              setMessage(null);
            }}
          />
        ) : (
          <Locked text="The photo gallery is part of Package B (Growth Clinic) and C. Ask VELTYCare to upgrade your package." />
        )}
      </Section>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Building blocks
// -----------------------------------------------------------------------------

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5">{children}</CardContent>
    </Card>
  );
}

function Locked({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> {text}
    </p>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  placeholder?: string;
  type?: string;
  className?: string;
}) {
  const id = `field-${props.label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div className={cn("space-y-1.5", props.className)}>
      <Label htmlFor={id}>{props.label}</Label>
      <Input
        id={id}
        type={props.type}
        value={props.value}
        maxLength={props.max}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = `color-${label.toLowerCase().replace(/\W+/g, "-")}`;
  const [text, setText] = useState(value);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
          onChange={(e) => {
            setText(e.target.value);
            onChange(e.target.value);
          }}
          className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1"
        />
        <Input
          id={id}
          value={text}
          maxLength={7}
          onChange={(e) => {
            setText(e.target.value);
            if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase());
          }}
        />
      </div>
    </div>
  );
}

function ListEditor<T>({
  items,
  onChange,
  render,
  blank,
  max,
  min = 0,
  addLabel,
  limitNote,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  render: (item: T, set: (next: T) => void) => ReactNode;
  blank: T;
  max: number;
  min?: number;
  addLabel: string;
  limitNote?: string;
}) {
  function move(index: number, delta: number) {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next);
  }
  return (
    <div className="space-y-3">
      {items.length > max && (
        <p className="text-sm text-destructive">Remove {items.length - max} to fit your package before saving.</p>
      )}
      <ul className="space-y-3">
        {items.map((item, index) => (
          <li key={index} className="flex gap-2 rounded-lg border p-3">
            {render(item, (next) => onChange(items.map((current, i) => (i === index ? next : current))))}
            <div className="flex shrink-0 flex-col gap-1">
              <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowUp aria-hidden />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Move down"
                disabled={index === items.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown aria-hidden />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7 text-destructive"
                aria-label="Remove"
                disabled={items.length <= min}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {items.length < max ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, structuredClone(blank)])}>
          <Plus aria-hidden /> {addLabel}
        </Button>
      ) : (
        limitNote && <Locked text={limitNote} />
      )}
    </div>
  );
}

const WEEK = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
] as const;

/** One opening window per day; days left unticked are closed. */
function ScheduleEditor({ value, onChange }: { value: ScheduleWindow[]; onChange: (value: ScheduleWindow[]) => void }) {
  function set(day: number, window: { open: string; close: string } | null) {
    const others = value.filter((item) => item.day !== day);
    onChange(window ? [...others, { day, ...window }].sort((a, b) => a.day - b.day) : others);
  }
  return (
    <div className="divide-y rounded-lg border">
      {WEEK.map(([day, label]) => {
        const window = value.find((item) => item.day === day);
        const invalid = !!window && window.open >= window.close;
        return (
          <div key={day} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <label className="flex w-32 items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={!!window} onChange={(e) => set(day, e.target.checked ? { open: "09:00", close: "17:00" } : null)} />
              {label}
            </label>
            {window ? (
              <div className="flex items-center gap-2 text-sm">
                <Input
                  type="time"
                  aria-label={`${label} opens`}
                  className="w-32"
                  value={window.open}
                  onChange={(e) => set(day, { open: e.target.value, close: window.close })}
                />
                <span aria-hidden>–</span>
                <Input
                  type="time"
                  aria-label={`${label} closes`}
                  className="w-32"
                  value={window.close}
                  aria-invalid={invalid}
                  onChange={(e) => set(day, { open: window.open, close: e.target.value })}
                />
                {invalid && <span className="text-xs text-destructive">Closes before it opens</span>}
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">Closed</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function HmoEditor({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [text, setText] = useState("");
  function add() {
    const name = text.trim();
    if (!name || value.some((item) => item.toLowerCase() === name.toLowerCase()) || value.length >= MAX_HMOS) return;
    onChange([...value, name]);
    setText("");
  }
  return (
    <div className="space-y-2">
      <Label htmlFor="hmo">Accepted HMOs</Label>
      <div className="flex flex-wrap gap-2">
        {value.map((hmo) => (
          <span key={hmo} className="inline-flex items-center gap-1 rounded-full border bg-muted px-3 py-1 text-sm">
            {hmo}
            <button type="button" aria-label={`Remove ${hmo}`} onClick={() => onChange(value.filter((item) => item !== hmo))}>
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        {!value.length && <span className="text-sm text-muted-foreground">None listed yet.</span>}
      </div>
      <div className="flex max-w-md gap-2">
        <Input
          id="hmo"
          value={text}
          maxLength={60}
          placeholder="Maxicare"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}
