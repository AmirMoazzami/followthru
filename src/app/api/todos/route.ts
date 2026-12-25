import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { createTodo, createTodoSchema, listTodos } from "@/lib/server/todos";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ todos: await listTodos(user) });
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await createTodo(user, await readJson(request, createTodoSchema)), { status: 201 });
});
