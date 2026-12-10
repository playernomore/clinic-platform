/**
 * Public sales demos, for the Control Panel's Demos card. Each runs on its own
 * Worker with fictional, in-memory data that resets each Manila day, so there is
 * nothing to reset from here. Their up/down status is on the Health page.
 */

export type DemoLink = { label: string; href: string };
export type Demo = { product: string; note: string; links: DemoLink[] };

const STUDIO_DEMO = "https://demo.studio.veltysolutions.com";
const CARE_DEMO = "https://demo.care.veltysolutions.com";

export const DEMOS: Demo[] = [
  {
    product: "VELTYCare",
    note: "Sample clinic on Package C, every add-on on.",
    links: [
      { label: "Clinic website", href: `${CARE_DEMO}/` },
      { label: "Clinic app sign-in", href: `${CARE_DEMO}/login` },
    ],
  },
  {
    product: "VELTYStudio",
    note: "Three sample studios, one per package.",
    links: [
      { label: "Demo hub", href: `${STUDIO_DEMO}/demo` },
      { label: "Package A website", href: `${STUDIO_DEMO}/?demo=demo-tier-a` },
      {
        label: "Studio app (Package C)",
        href: `${STUDIO_DEMO}/api/demo/enter?tier=C&next=/app`,
      },
      {
        label: "Studio admin",
        href: `${STUDIO_DEMO}/api/demo/enter?tier=A&next=/admin`,
      },
    ],
  },
];
