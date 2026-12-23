import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { postponeSchema, postponeTodo } from "@/lib/server/todos";

type Context = { params: Promise<{ id: string }> };

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const { to } = await readJson(request, postponeSchema);
  return Response.json(await postponeTodo(user, id, to));
});
