import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createTask, listTasks, updateTaskStatus, addTaskComment } from "@/services/hotel/tasks";
import { errorToResponse, getAuthUser, json } from "../_utils";
import { TaskStatus, TaskType } from "@prisma/client";

export async function GET(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const url = new URL(req.url);

    const status = url.searchParams.get("status") as TaskStatus | null;
    const type = url.searchParams.get("type") as TaskType | null;
    const roomId = url.searchParams.get("roomId");
    const bookingId = url.searchParams.get("bookingId");
    const assignedToUserEmail = url.searchParams.get("assignedToUserEmail");

    const tasks = await listTasks({
      prisma,
      user,
      filters: {
        status: status ?? null,
        type: type ?? null,
        roomId: roomId ?? null,
        bookingId: bookingId ?? null,
        assignedToUserEmail: assignedToUserEmail ?? null,
      },
    });

    return json(tasks);
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = getAuthUser(req);
    const body = await req.json();

    const task = await createTask({
      prisma,
      user,
      input: {
        title: body.title,
        type: body.type,
        priority: body.priority,
        description: body.description ?? null,
        roomId: body.roomId ?? null,
        bookingId: body.bookingId ?? null,
        assignedToUserEmail: body.assignedToUserEmail ?? null,
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
      },
    });

    return json(task, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
