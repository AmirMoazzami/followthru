// Runs next to the web server and calls its once-a-minute job: penalties, reminders, refunds, rebuilt days.
const url = `http://127.0.0.1:${process.env.PORT ?? 4877}/api/cron/tick`;
const headers = { authorization: `Bearer ${process.env.CRON_SECRET}` };
process.on("SIGTERM", () => process.exit(0));

for (;;) {
  const started = Date.now();
  try {
    const res = await fetch(url, { method: "POST", headers, signal: AbortSignal.timeout(300_000) });
    if (!res.ok) console.error(`ticker: ${res.status}`);
  } catch (error) {
    console.error(`ticker: ${error instanceof Error ? error.message : "failed"}`);
  }
  await new Promise((r) => setTimeout(r, Math.max(5_000, 60_000 - (Date.now() - started))));
}
