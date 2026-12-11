/**
 * Types for the part of qrcode-generator this app uses. Declared here because
 * the repo root's type check also covers velty-hotel/ without installing its
 * dependencies.
 */
declare module "qrcode-generator" {
  type QRCode = {
    addData(data: string, mode?: "Numeric" | "Alphanumeric" | "Byte" | "Kanji"): void;
    make(): void;
    createSvgTag(opts?: { cellSize?: number; margin?: number; scalable?: boolean }): string;
  };
  const qrcode: (typeNumber: number, errorCorrectionLevel: "L" | "M" | "Q" | "H") => QRCode;
  export default qrcode;
}
