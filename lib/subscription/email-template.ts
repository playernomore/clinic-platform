/**
 * The look of every VELTY billing email and the emailed receipt (024).
 * Matches the VELTY stationery set (letterhead, receipts): black and white with Geist, like the apps.
 * Restyle here only: colours, font, logo text and footer are the tokens
 * below, and every email goes through renderEmail(). Email clients need
 * inline styles and tables, so this is plain HTML, not React.
 */

export const LETTERHEAD = {
  company: "VELTY Solutions",
  product: "VELTY Care",
  /** Shown under the company name on receipts. */
  address: "Philippines",
  email: "billing@veltysolutions.com",
  website: "veltysolutions.com",
  /** Same logo file as the email signature and stationery (website /brand/). */
  logoUrl: "https://veltysolutions.com/brand/velty-email-logo.png",
  font: "Geist, Inter, 'Segoe UI', Helvetica, Arial, sans-serif",
  blue: "#171717",
  blueDark: "#000000",
  blueSoft: "#fafafa",
  ink: "#0a0a0a",
  muted: "#737373",
  line: "#e5e5e5",
  white: "#ffffff",
  /** Not a BIR official receipt until VELTY Solutions is BIR-registered and has an ATP. VELTY is non-VAT (Jefferson, 2026-12-12). */
  receiptTitle: "Acknowledgement Receipt",
  receiptNote:
    "This acknowledgement receipt confirms your payment to VELTY Solutions. VELTY Solutions is non-VAT registered, so no VAT is included. It is not a BIR official receipt and is not valid for claiming input tax.",
} as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type EmailBlock =
  | { kind: "p"; text: string }
  | { kind: "button"; label: string; href: string }
  | { kind: "rows"; rows: [string, string][]; total?: [string, string] }
  | { kind: "note"; text: string }
  /** A message quoted as written, line breaks kept (support replies). */
  | { kind: "quote"; text: string };

export type EmailContent = {
  subject: string;
  /** Small text above the heading, e.g. "Receipt VC-2026-000001". */
  eyebrow?: string;
  heading: string;
  blocks: EmailBlock[];
  /** Footer overrides (support emails): contact address and the "why you get this" line. */
  contactEmail?: string;
  footer?: string;
};

const L = LETTERHEAD;

function blockHtml(block: EmailBlock): string {
  switch (block.kind) {
    case "p":
      return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${L.ink}">${escapeHtml(block.text)}</p>`;
    case "note":
      return `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${L.muted}">${escapeHtml(block.text)}</p>`;
    case "quote":
      return `<div style="margin:0 0 20px;padding:14px 16px;border-left:3px solid ${L.blue};background:${L.blueSoft};border-radius:6px;font-size:15px;line-height:1.6;color:${L.ink};white-space:pre-wrap">${escapeHtml(block.text)}</div>`;
    case "button":
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:8px;background:${L.blue}"><a href="${escapeHtml(block.href)}" style="display:inline-block;padding:12px 22px;font-family:${L.font};font-size:15px;font-weight:700;color:${L.white};text-decoration:none">${escapeHtml(block.label)}</a></td></tr></table>`;
    case "rows": {
      const rows = block.rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 0;border-bottom:1px solid ${L.line};font-size:14px;color:${L.muted}">${escapeHtml(label)}</td><td align="right" style="padding:8px 0;border-bottom:1px solid ${L.line};font-size:14px;color:${L.ink}">${escapeHtml(value)}</td></tr>`,
        )
        .join("");
      const total = block.total
        ? `<tr><td style="padding:12px 0 0;font-size:15px;font-weight:700;color:${L.ink}">${escapeHtml(block.total[0])}</td><td align="right" style="padding:12px 0 0;font-size:17px;font-weight:800;color:${L.blueDark}">${escapeHtml(block.total[1])}</td></tr>`
        : "";
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:collapse">${rows}${total}</table>`;
    }
  }
}

function blockText(block: EmailBlock): string {
  switch (block.kind) {
    case "p":
    case "note":
    case "quote":
      return block.text;
    case "button":
      return `${block.label}: ${block.href}`;
    case "rows":
      return [...block.rows, ...(block.total ? [block.total] : [])].map(([a, b]) => `${a}: ${b}`).join("\n");
  }
}

export function renderEmail(content: EmailContent): { subject: string; html: string; text: string } {
  const eyebrow = content.eyebrow
    ? `<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${L.blue}">${escapeHtml(content.eyebrow)}</p>`
    : "";
  const contact = content.contactEmail ?? L.email;
  const footer = content.footer ?? `You get this email because you have a ${L.product} account.`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:${L.blueSoft};font-family:${L.font}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${L.blueSoft};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${L.white};border-radius:14px;overflow:hidden;border:1px solid ${L.line}">
<tr><td style="padding:22px 28px 16px;border-bottom:2px solid ${L.blue}"><a href="https://${L.website}" style="text-decoration:none"><img src="${L.logoUrl}" width="190" height="34" alt="${escapeHtml(L.company)}" style="display:block;border:0;width:190px;height:34px"></a></td></tr>
<tr><td style="padding:28px;font-family:${L.font}">
${eyebrow}<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:${L.ink}">${escapeHtml(content.heading)}</h1>
${content.blocks.map(blockHtml).join("\n")}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid ${L.line};font-family:${L.font};font-size:12px;line-height:1.5;color:${L.muted}">${escapeHtml(L.company)} · ${escapeHtml(L.website)} · ${escapeHtml(contact)}<br>${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [content.eyebrow, content.heading, "", ...content.blocks.map(blockText), "", `${L.company} · ${L.website} · ${contact}`]
    .filter((line) => line !== undefined)
    .join("\n");
  return { subject: content.subject, html, text };
}
