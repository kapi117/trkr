import { checkBearer } from "@/lib/auth";
import { checkReminder } from "@/lib/tools/reminders";

// Called by the phone when an alarm goes off: fire, or skip (paused, already logged today).
export async function POST(req: Request, ctx: RouteContext<"/api/app/reminders/[id]/check">) {
  if (!checkBearer(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  return Response.json(await checkReminder(id));
}
