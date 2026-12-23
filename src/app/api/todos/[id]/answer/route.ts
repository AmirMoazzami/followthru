import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { answerSchema, answerTodo } from "@/lib/server/todos";

type Context = { params: Promise<{ id: string }> };

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  return Response.json(await answerTodo(user, id, (await readJson(request, answerSchema)).answer));
});
