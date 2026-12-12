/** What a patient may pay a clinic with through the clinic's own PayMongo (035). Safe for the browser. */
export const PATIENT_METHODS = [
  { id: "card", label: "Credit or debit card" },
  { id: "gcash", label: "GCash" },
  { id: "paymaya", label: "Maya" },
  { id: "qrph", label: "QR Ph" },
] as const;
export type PatientMethod = (typeof PATIENT_METHODS)[number]["id"];
