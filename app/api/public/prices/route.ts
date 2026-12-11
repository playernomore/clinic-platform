import { connection, NextResponse } from "next/server";

import { getPriceListWithMeta } from "@/lib/prices";

/**
 * The VELTY price list, for the Photo Studio app, the Business app and
 * veltysolutions.com/pricing. Prices are public, so any site may read it.
 * GET /api/public/prices -> { care: { A: { monthly, annual } ... }, studio, erp,
 *   addons: { care: [...], studio: [...], erp: [...], all: [...] }, updatedAt }
 * Add-on rows: { code, name, note, billing: monthly|prepaid|one_time, price, priceMax }.
 * "annual" is the price per month when billed yearly.
 */
const HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "cache-control": "public, max-age=300, s-maxage=300",
};

export async function GET() {
  // Read the database on every request (the CDN keeps it 5 minutes), never at build time.
  await connection();
  const { prices, addons, updatedAt } = await getPriceListWithMeta();
  return NextResponse.json({ ...prices, addons, updatedAt }, { headers: HEADERS });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: HEADERS });
}
