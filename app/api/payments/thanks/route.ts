/**
 * Where PayMongo sends a patient after paying a clinic's "Pay online" link (035). Public and
 * static: it shows no bill, patient or amount, only a thank-you (or "not paid" after cancel).
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const cancelled = url.searchParams.get("cancelled") === "1";
  const clinic = (url.searchParams.get("clinic") ?? "").replace(/[^\p{L}\p{N} .,&'()-]/gu, "").slice(0, 80);
  const title = cancelled ? "Payment not completed" : "Thank you for your payment";
  const text = cancelled
    ? "You left the payment page before paying. Nothing was charged. Ask the clinic for a new link if you want to pay online."
    : `Your payment${clinic ? ` to ${clinic}` : ""} was received. The clinic sees it on your bill in a few moments. You may close this page.`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a}
main{max-width:28rem;margin:1.5rem;padding:2rem;background:#fff;border:1px solid #e2e8f0;border-radius:1rem;text-align:center}
h1{font-size:1.25rem;margin:0 0 .75rem}p{color:#475569;line-height:1.5;margin:0}</style></head>
<body><main><h1>${title}</h1><p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p></main></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
