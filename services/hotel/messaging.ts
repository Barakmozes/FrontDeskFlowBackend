import { MessageChannel, MessageStatus, Permission, PrismaClient } from "@prisma/client";
import { HotelError } from "./errors";
import { assertPermission, AuthUser } from "./permissions";

/**
 * Simple templating: {{var}}
 * For production, you might prefer Handlebars or MJML.
 */
export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? "");
}

export async function queueMessage(params: {
  prisma: PrismaClient;
  user: AuthUser | null;
  input: {
    bookingId: string;
    guestId?: string | null;
    channel: MessageChannel;
    to: string;
    subject?: string | null;
    body: string;
  };
}) {
  const { prisma, user, input } = params;
  await assertPermission(prisma, user, Permission.MESSAGING_SEND);

  return prisma.messageLog.create({
    data: {
      bookingId: input.bookingId,
      guestId: input.guestId ?? undefined,
      channel: input.channel,
      to: input.to,
      subject: input.subject ?? undefined,
      body: input.body,
      status: MessageStatus.QUEUED,
      createdByUserEmail: user?.email ?? undefined,
    },
  });
}

/**
 * Worker: sends queued messages.
 * -----------------------------------------------------------
 * You can run this from:
 * - a cron job
 * - a serverless scheduled function
 * - a background worker (BullMQ / Temporal / etc.)
 *
 * This implementation is deliberately provider-agnostic and uses dynamic imports.
 */
export async function sendQueuedMessages(params: { prisma: PrismaClient; limit?: number }) {
  const { prisma, limit = 25 } = params;

  const queued = await prisma.messageLog.findMany({
    where: { status: MessageStatus.QUEUED },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  for (const msg of queued) {
    try {
      if (msg.channel === MessageChannel.EMAIL) {
        await sendEmail({
          to: msg.to,
          subject: msg.subject ?? "Hotel message",
          text: msg.body,
        });
      } else if (msg.channel === MessageChannel.SMS) {
        await sendSms({ to: msg.to, text: msg.body });
      } else {
        throw new HotelError("VALIDATION_ERROR", "Unsupported channel", { channel: msg.channel });
      }

      await prisma.messageLog.update({
        where: { id: msg.id },
        data: { status: MessageStatus.SENT, sentAt: new Date(), error: null },
      });
    } catch (err) {
      await prisma.messageLog.update({
        where: { id: msg.id },
        data: { status: MessageStatus.FAILED, error: String(err) },
      });
    }
  }

  return { attempted: queued.length };
}

async function sendEmail(params: { to: string; subject: string; text: string }) {
  // Uses nodemailer if installed
  // Env vars:
  //   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;

  if (!SMTP_HOST) throw new HotelError("INTERNAL", "SMTP_HOST is not configured");

  const nodemailer = await import("nodemailer").catch(() => null);
  if (!nodemailer) throw new HotelError("INTERNAL", "nodemailer not installed (npm i nodemailer)");

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 587),
    secure: false,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });

  await transporter.sendMail({
    from: SMTP_FROM ?? SMTP_USER ?? "hotel@example.com",
    to: params.to,
    subject: params.subject,
    text: params.text,
  });
}

async function sendSms(params: { to: string; text: string }) {
  // Uses twilio if installed
  // Env vars:
  //   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM } = process.env;

  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM) {
    throw new HotelError("INTERNAL", "Twilio env vars are not configured");
  }

  const twilioMod = await import("twilio").catch(() => null);
  if (!twilioMod) throw new HotelError("INTERNAL", "twilio not installed (npm i twilio)");

  const client = twilioMod.default(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  await client.messages.create({ from: TWILIO_FROM, to: params.to, body: params.text });
}
