import { Permission, PrismaClient, TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import { HotelError } from "./errors";
import { assertPermission, AuthUser } from "./permissions";

export async function createTask(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  input: {
    title: string;
    type?: TaskType;
    priority?: TaskPriority;
    description?: string | null;
    roomId?: string | null;
    bookingId?: string | null;
    assignedToUserEmail?: string | null;
    dueAt?: Date | null;
  };
}) {
  const { prisma, user, input } = params;
  await assertPermission(prisma, user, Permission.TASK_MANAGE);

  return prisma.employeeTask.create({
    data: {
      title: input.title,
      type: input.type ?? TaskType.OTHER,
      priority: input.priority ?? TaskPriority.NORMAL,
      description: input.description ?? undefined,
      roomId: input.roomId ?? undefined,
      bookingId: input.bookingId ?? undefined,
      assignedToUserEmail: input.assignedToUserEmail ?? undefined,
      dueAt: input.dueAt ?? undefined,
      createdByUserEmail: user?.email ?? undefined,
    },
  });
}

export async function updateTaskStatus(params: { prisma: PrismaClient; user: AuthUser | null; taskId: string; status: TaskStatus }) {
  const { prisma, user, taskId, status } = params;
  await assertPermission(prisma, user, Permission.TASK_MANAGE);

  const task = await prisma.employeeTask.update({
    where: { id: taskId },
    data: { status, completedAt: status === TaskStatus.DONE ? new Date() : null },
  });

  return task;
}

export async function addTaskComment(params: { prisma: PrismaClient; user: AuthUser | null; taskId: string; body: string }) {
  const { prisma, user, taskId, body } = params;
  await assertPermission(prisma, user, Permission.TASK_MANAGE);

  // Ensure task exists
  const task = await prisma.employeeTask.findUnique({ where: { id: taskId } });
  if (!task) throw new HotelError("NOT_FOUND", "Task not found", { taskId });

  return prisma.taskComment.create({
    data: {
      taskId,
      body,
      authorUserEmail: user?.email ?? undefined,
    },
  });
}

export async function listTasks(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  filters?: {
    status?: TaskStatus | null;
    type?: TaskType | null;
    roomId?: string | null;
    bookingId?: string | null;
    assignedToUserEmail?: string | null;
  };
}) {
  const { prisma, user, filters } = params;
  await assertPermission(prisma, user, Permission.HOTEL_VIEW);

  return prisma.employeeTask.findMany({
    where: {
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.roomId ? { roomId: filters.roomId } : {}),
      ...(filters?.bookingId ? { bookingId: filters.bookingId } : {}),
      ...(filters?.assignedToUserEmail ? { assignedToUserEmail: filters.assignedToUserEmail } : {}),
    },
    include: { comments: true },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
  });
}
