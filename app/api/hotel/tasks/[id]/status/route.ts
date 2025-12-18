import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { updateTaskStatus } from "@/services/hotel/tasks";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();
    const task = await updateTaskStatus({ prisma, user, taskId: ctx.params.id, status: body.status });
    return json(task);
  } catch (err) {
    return errorToResponse(err);
  }
}
