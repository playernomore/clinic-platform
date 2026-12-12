import { SLIP_COLUMNS, type SlipWidth } from "./folioText";

/** Printable width (mm) and paper for each slip size. 58mm rolls print ~48mm, 80mm rolls ~72mm. */
const PAPER: Record<SlipWidth, { page: string; widthMm: number }> = {
  "58": { page: "58mm auto", widthMm: 48 },
  "80": { page: "80mm auto", widthMm: 72 },
  a4: { page: "A4", widthMm: 180 },
};

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Opens the browser's print dialog with a monospace slip sized for the paper.
 * Works with any printer the device can reach: Bluetooth thermal printers via
 * RawBT / the vendor app on Android, AirPrint on iPhone / iPad, USB on a PC.
 * Returns false when a pop-up blocker stopped the print window.
 */
export function printSlip(title: string, lines: string[], width: SlipWidth): boolean {
  const w = window.open("", "_blank", "width=420,height=640");
  if (!w) return false;
  const paper = PAPER[width];
  // Monospace glyphs are ~0.6em wide: size the font so the column count fills the width.
  const fontMm = (paper.widthMm / SLIP_COLUMNS[width] / 0.6).toFixed(2);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page{size:${paper.page};margin:${width === "a4" ? "15mm" : "0"}}
  html,body{margin:0;padding:0;background:#fff;color:#000}
  pre{width:${paper.widthMm}mm;margin:${width === "a4" ? "0" : "2mm auto"};font:${fontMm}mm/1.3 ui-monospace,"Courier New",monospace;white-space:pre;overflow:hidden}
</style></head><body><pre>${escapeHtml(lines.join("\n"))}</pre>
<script>window.onload=function(){window.print()}</script>
</body></html>`);
  w.document.close();
  return true;
}
