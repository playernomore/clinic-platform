/** Product and company names, in one place. */
export const BRAND = {
  product: "VELTYCare",
  company: "VELTY Solutions",
  tagline: "Clinic websites, online booking & patient records",
} as const;

/** e.g. "VELTYCare by VELTY Solutions" */
export const BRAND_CREDIT = `${BRAND.product} by ${BRAND.company}`;
