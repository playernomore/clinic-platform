import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";

/**
 * A4 lobby poster for QR arrival check-in (017): clinic name, a large QR to
 * /checkin, three short steps and the link in words. Vector QR, so it prints
 * sharp at any size.
 */

const INK = rgb(0.07, 0.09, 0.13);
const MUTED = rgb(0.38, 0.42, 0.48);

function hexColor(hex: string | null | undefined) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0.05, 0.45, 0.55);
}

/** pdf-lib's standard fonts are WinAnsi: drop what they cannot draw. */
function safe(text: string): string {
  return text.replace(/[^\x20-\x7e -ÿ–—‘’“”•]/g, "");
}

function centered(page: ReturnType<PDFDocument["addPage"]>, text: string, y: number, font: PDFFont, size: number, color = INK) {
  const value = safe(text);
  let s = size;
  while (s > 8 && font.widthOfTextAtSize(value, s) > 515) s -= 1;
  const width = font.widthOfTextAtSize(value, s);
  page.drawText(value, { x: (595.28 - width) / 2, y, size: s, font, color });
}

export async function renderCheckInPoster(input: {
  clinicName: string;
  branch: string | null;
  url: string;
  primaryColor: string | null;
  selfWalkIns: boolean;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Check-in poster - ${safe(input.clinicName)}`);
  const page = doc.addPage([595.28, 841.89]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const accent = hexColor(input.primaryColor);

  page.drawRectangle({ x: 0, y: 761.89, width: 595.28, height: 80, color: accent });
  centered(page, input.clinicName, 795, bold, 26, rgb(1, 1, 1));
  if (input.branch) centered(page, input.branch, 773, regular, 14, rgb(1, 1, 1));

  centered(page, "Arrived? Check in with your phone", 700, bold, 30);
  centered(page, "Skip the line at the front desk.", 672, regular, 16, MUTED);

  // QR, 300 pt square, centred.
  const size = 300;
  const x = (595.28 - size) / 2;
  const y = 340;
  const qr = QRCode.create(input.url, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const cell = size / (count + 4);
  page.drawRectangle({ x: x - 10, y: y - 10, width: size + 20, height: size + 20, borderColor: accent, borderWidth: 4, color: rgb(1, 1, 1) });
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!qr.modules.get(row, col)) continue;
      page.drawRectangle({
        x: x + cell * (col + 2),
        y: y + size - cell * (row + 3),
        width: cell + 0.05,
        height: cell + 0.05,
        color: INK,
      });
    }
  }

  const steps = [
    "1. Open your phone camera and scan the code.",
    "2. Type your full name and mobile number.",
    input.selfWalkIns ? "3. Get your queue number. Walk-ins welcome." : "3. Get your queue number and take a seat.",
  ];
  steps.forEach((step, i) => centered(page, step, 290 - i * 28, regular, 17));

  centered(page, "Or open this link:", 180, regular, 12, MUTED);
  centered(page, input.url.replace(/^https?:\/\//, ""), 160, bold, 14);

  centered(page, "Your details are used only to call you in. Data Privacy Act of 2012 (RA 10173).", 60, regular, 10, MUTED);
  centered(page, "Powered by VELTY Care", 42, regular, 9, MUTED);
  return doc.save();
}
