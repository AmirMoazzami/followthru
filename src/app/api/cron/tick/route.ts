import { timingSafeEqual } from "node:crypto";
import { serverConfig } from "@/lib/server/config";
import { HttpError, route } from "@/lib/server/http";
import { runTick } from "@/lib/server/tick";

function authorized(request: Request): boolean {
  const secret = serverConfig.cronSecret();
  if (!secret) throw new HttpError(404, "Not found.");
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const handler = route(async (request: Request) => {
  if (!authorized(request)) throw new HttpError(401, "Unauthorized.");
  return Response.json(await runTick());
});

export const GET = handler;
export const POST = handler;
