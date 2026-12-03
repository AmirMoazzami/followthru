import { connection } from "next/server";
import { publicConfig } from "@/lib/server/config";

export async function GET() {
  await connection();
  return Response.json(publicConfig(), { headers: { "cache-control": "no-store" } });
}
