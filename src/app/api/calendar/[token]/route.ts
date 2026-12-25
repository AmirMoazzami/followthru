import { buildView, loadBundleByCalendarToken } from "@/lib/server/challenges";
import { HttpError, route } from "@/lib/server/http";
import { buildIcs } from "@/lib/server/ics";

type Context = { params: Promise<{ token: string }> };

/** Private calendar feed: the long random token in the URL is the credential, like a private iCal address. */
export const GET = route(async (_request, { params }: Context) => {
  const { token } = await params;
  if (!/^cal_[\w-]{40,60}$/.test(token)) throw new HttpError(404, "Calendar not found.");
  const bundle = await loadBundleByCalendarToken(token);
  if (!bundle) throw new HttpError(404, "Calendar not found.");
  const view = buildView(bundle);
  const slug = view.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "goal";
  return new Response(buildIcs(view), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="followthru-${slug}.ics"`,
      "cache-control": "private, max-age=300",
    },
  });
});
