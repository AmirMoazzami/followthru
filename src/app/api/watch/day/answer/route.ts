import { requireAuth } from "@/lib/server/auth";
import { act } from "@/lib/server/check-ins";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { answerSchema } from "@/lib/server/todos";
import { watchDay } from "@/lib/server/watch-day";

const schema = answerSchema.extend({ todoId: idParam });

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const { todoId, answer } = await readJson(request, schema);
  return Response.json(await watchDay(user, await act(user, { todoId, action: answer })));
});
