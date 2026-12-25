import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { deleteTodo, updateTodo, updateTodoSchema } from "@/lib/server/todos";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  return Response.json({ todo: await updateTodo(user, id, await readJson(request, updateTodoSchema)) });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await deleteTodo(user, idParam.parse((await params).id));
  return Response.json({ ok: true });
});
