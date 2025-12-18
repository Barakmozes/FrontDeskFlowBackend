import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { addTaskComment } from "@/services/hotel/tasks";
import { errorToResponse, getAuthUser, json } from "../../../_utils";

export async function POST(req: NextRequest, ctx: { params: { id: string } }) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();
    const comment = await addTaskComment({ prisma, user, taskId: ctx.params.id, body: body.body });
    return json(comment, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
