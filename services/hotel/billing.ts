import { ChargeType, InvoiceStatus, PaymentStatus } from "@prisma/client";
import type { DBClient } from "./db";
import { HotelError } from "./errors";

export type FolioSummary = {
  bookingId: string;
  folioId: string;
  currency: string;
  lines: Array<{
    id: string;
    type: ChargeType;
    description: string;
    amount: number;
    quantity: number;
    unitPrice: number;
    serviceDate: Date | null;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    method: string;
    status: string;
    paidAt: Date;
  }>;
  totals: {
    chargesTotal: number;
    paymentsTotal: number;
    balanceDue: number;
  };
};

export async function getOrCreateFolio(prisma: DBClient, bookingId: string) {
  const existing = await prisma.folio.findUnique({ where: { bookingId } });
  if (existing) return existing;

  return prisma.folio.create({
    data: { bookingId },
  });
}

export async function getFolioSummary(prisma: DBClient, bookingId: string): Promise<FolioSummary> {
  const folio = await prisma.folio.findUnique({
    where: { bookingId },
    include: {
      lines: { orderBy: { serviceDate: "asc" } },
      payments: { orderBy: { paidAt: "asc" } },
    },
  });

  if (!folio) throw new HotelError("NOT_FOUND", "Folio not found", { bookingId });

  const chargesTotal = folio.lines.reduce((a, l) => a + l.amount, 0);
  const paymentsTotal = folio.payments
    .filter((p) => p.status === PaymentStatus.COMPLETED)
    .reduce((a, p) => a + p.amount, 0);

  const balanceDue = chargesTotal - paymentsTotal;

  return {
    bookingId,
    folioId: folio.id,
    currency: folio.currency,
    lines: folio.lines.map((l) => ({
      id: l.id,
      type: l.type,
      description: l.description,
      amount: l.amount,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      serviceDate: l.serviceDate ?? null,
    })),
    payments: folio.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
      status: p.status,
      paidAt: p.paidAt,
    })),
    totals: {
      chargesTotal: Math.round(chargesTotal * 100) / 100,
      paymentsTotal: Math.round(paymentsTotal * 100) / 100,
      balanceDue: Math.round(balanceDue * 100) / 100,
    },
  };
}

export async function generateInvoiceNumber(prisma: DBClient): Promise<string> {
  // Simple sequential-ish scheme: INV-YYYYMMDD-<random4>
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
  const candidate = `INV-${y}${m}${d}-${rand}`;

  const exists = await prisma.invoice.findUnique({ where: { invoiceNumber: candidate } });
  if (!exists) return candidate;
  return generateInvoiceNumber(prisma);
}

export async function issueInvoice(prisma: DBClient, bookingId: string) {
  const folio = await prisma.folio.findUnique({ where: { bookingId } });
  if (!folio) throw new HotelError("NOT_FOUND", "Folio not found", { bookingId });

  const summary = await getFolioSummary(prisma, bookingId);

  const invoiceNumber = await generateInvoiceNumber(prisma);

  return prisma.invoice.create({
    data: {
      invoiceNumber,
      folioId: folio.id,
      status: InvoiceStatus.ISSUED,
      issuedAt: new Date(),
      total: summary.totals.chargesTotal,
      taxTotal: summary.lines.filter((l) => l.type === ChargeType.TAX).reduce((a, l) => a + l.amount, 0),
      balanceDue: summary.totals.balanceDue,
    },
  });
}
