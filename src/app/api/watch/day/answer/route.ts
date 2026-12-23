import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { answerSchema, answerTodo } from "@/lib/server/todos";
import { watchDay } from "@/lib/server/watch-day";

const schema = answerSchema.extend({ todoId: idParam });

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const { todoId, answer } = await readJson(request, schema);
  await answerTodo(user, todoId, answer);
  return Response.json(await watchDay(user, answer === "done" ? "Done." : answer === "more" ? "15 more minutes." : "Moved to your next free time."));
});
