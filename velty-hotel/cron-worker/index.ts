/**
 * VELTY Hotel cron Worker. Cloudflare Pages has no cron triggers, so this tiny
 * Worker wakes every 15 minutes and asks the Pages app to pull OTA calendars.
 * Deploy: `cd cron-worker && npx wrangler deploy -c wrangler.toml`, then
 * `npx wrangler secret put CRON_SECRET` (same value as the Pages secret).
 */
type CronEnv = { SYNC_URL: string; CRON_SECRET: string };
type ScheduledContext = { waitUntil(promise: Promise<unknown>): void };

async function runSync(env: CronEnv): Promise<void> {
  const res = await fetch(env.SYNC_URL, { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  const body = await res.text();
  console.log(`ical-sync ${res.status}: ${body.slice(0, 500)}`);
}

const worker = {
  async scheduled(_controller: unknown, env: CronEnv, ctx: ScheduledContext): Promise<void> {
    ctx.waitUntil(runSync(env));
  },
};

export default worker;
