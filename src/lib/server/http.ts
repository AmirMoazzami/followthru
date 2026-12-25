import "server-only";
import { z } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const MAX_BODY = 64 * 1024;
/** Room for LONG_TEXT, also when half of it is quotes and line breaks. */
export const LONG_BODY = 256 * 1024;

export function route<C>(handler: (request: Request, context: C) => Promise<Response>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof HttpError) {
        return Response.json({ error: error.message, ...error.extra }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        const issue = error.issues[0];
        const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
        return Response.json({ error: `${where}${issue?.message ?? "Invalid input"}` }, { status: 400 });
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[api] ${request.method} ${new URL(request.url).pathname} failed: ${message}`);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>, longest = MAX_BODY): Promise<T> {
  const text = await request.text();
  if (text.length > longest) throw new HttpError(413, "Request is too large.");
  let data: unknown = {};
  if (text.trim() !== "") {
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(400, "Body must be valid JSON.");
    }
  }
  return schema.parse(data);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  // The load balancer adds the real address at the end. Anything before it was sent by the client.
  if (forwarded) return forwarded.split(",").at(-1)!.trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function isHttps(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return proto === "https";
}
