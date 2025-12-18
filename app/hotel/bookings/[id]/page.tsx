"use client";

import { useEffect, useMemo, useState } from "react";
import { HotelAPI } from "../../lib/api";

export default function BookingDetailPage({ params }: { params: { id: string } }) {
  const id = params.id;
  const [booking, setBooking] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [b, m] = await Promise.all([HotelAPI.booking(id), HotelAPI.meta()]);
      setBooking(b);
      setMeta(m);
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const roomsByType = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const r of meta?.rooms ?? []) {
      if (!r.roomTypeId) continue;
      map[r.roomTypeId] = map[r.roomTypeId] ?? [];
      map[r.roomTypeId].push(r);
    }
    return map;
  }, [meta]);

  async function doAction(fn: () => Promise<any>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div>Loading...</div>;

  if (error) {
    return (
      <div style={{ background: "#ffe8e8", padding: 12, borderRadius: 8 }}>
        <b>Error:</b> {error}
      </div>
    );
  }

  if (!booking) return <div>Not found.</div>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>
            {booking.bookingNumber} <span style={{ fontSize: 12, opacity: 0.8 }}>({booking.status})</span>
          </h1>
          <div style={{ fontSize: 12, opacity: 0.8 }}>
            {new Date(booking.checkIn).toLocaleDateString()} → {new Date(booking.checkOut).toLocaleDateString()} • {booking.adults}A {booking.children}C
          </div>
          <div style={{ marginTop: 6, fontWeight: 700 }}>
            {booking.guest?.firstName} {booking.guest?.lastName}
            {booking.guest?.email ? <span style={{ fontWeight: 400, opacity: 0.8 }}> • {booking.guest.email}</span> : null}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button
            disabled={busy}
            onClick={() => doAction(() => HotelAPI.checkIn(id, { idVerified: true, termsAccepted: true, depositAmount: null }))}
            style={btn}
          >
            Check-in
          </button>
          <button disabled={busy} onClick={() => doAction(() => HotelAPI.checkOut(id, { allowOpenBalance: false }))} style={btn}>
            Check-out
          </button>
          <button disabled={busy} onClick={() => doAction(() => HotelAPI.cancel(id))} style={btnDanger}>
            Cancel
          </button>
          <button disabled={busy} onClick={() => doAction(() => HotelAPI.noShow(id))} style={btnDanger}>
            No-show
          </button>
          <button disabled={busy} onClick={() => doAction(() => HotelAPI.reprice(id))} style={btn}>
            Reprice
          </button>
        </div>
      </div>

      <section style={card}>
        <h2 style={h2}>Rooms</h2>

        <div style={{ display: "grid", gap: 10 }}>
          {(booking.rooms ?? []).map((br: any) => (
            <div key={br.id} style={{ border: "1px solid #eee", borderRadius: 10, padding: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{br.roomType?.name ?? br.roomTypeId}</div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    {new Date(br.startDate).toLocaleDateString()} → {new Date(br.endDate).toLocaleDateString()}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <select
                    value={br.roomId ?? ""}
                    onChange={(e) =>
                      doAction(() => HotelAPI.assignRoom(id, br.id, e.target.value ? e.target.value : null))
                    }
                    style={{ padding: 8, border: "1px solid #ccc", borderRadius: 8 }}
                    disabled={busy}
                  >
                    <option value="">(Unassigned)</option>
                    {(roomsByType[br.roomTypeId] ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        #{r.tableNumber} • {r.roomStatus}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ marginTop: 10, fontSize: 12, opacity: 0.8 }}>
                Nights: {(br.nights ?? []).length} • Room charges:{" "}
                {sum((br.nights ?? []).map((n: any) => n.finalRate + n.taxAmount + n.feeAmount)).toFixed(2)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section style={card}>
        <h2 style={h2}>Folio</h2>
        <Folio booking={booking} />
      </section>
    </div>
  );
}

function Folio({ booking }: { booking: any }) {
  const lines = booking.folio?.lines ?? [];
  const payments = booking.folio?.payments ?? [];
  const chargesTotal = sum(lines.map((l: any) => l.amount));
  const paymentsTotal = sum(payments.filter((p: any) => p.status === "COMPLETED").map((p: any) => p.amount));
  const balanceDue = chargesTotal - paymentsTotal;

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Charges</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{chargesTotal.toFixed(2)}</div>
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Payments</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{paymentsTotal.toFixed(2)}</div>
        </div>
        <div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Balance</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{balanceDue.toFixed(2)}</div>
        </div>
      </div>

      <div style={{ overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>Date</th>
              <th style={th}>Type</th>
              <th style={th}>Description</th>
              <th style={thNum}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l: any) => (
              <tr key={l.id}>
                <td style={td}>{l.serviceDate ? new Date(l.serviceDate).toLocaleDateString() : ""}</td>
                <td style={td}>{l.type}</td>
                <td style={td}>{l.description}</td>
                <td style={tdNum}>{Number(l.amount).toFixed(2)}</td>
              </tr>
            ))}
            {!lines.length && (
              <tr>
                <td colSpan={4} style={{ padding: 10, opacity: 0.7 }}>
                  No folio lines.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function sum(nums: number[]) {
  return nums.reduce((a, n) => a + n, 0);
}

const card: React.CSSProperties = { border: "1px solid #eee", borderRadius: 12, padding: 12 };
const h2: React.CSSProperties = { fontSize: 16, fontWeight: 800, marginBottom: 10 };
const btn: React.CSSProperties = { padding: "8px 12px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" };
const btnDanger: React.CSSProperties = { padding: "8px 12px", borderRadius: 8, border: "1px solid #a00", color: "#a00", cursor: "pointer" };
const th: React.CSSProperties = { textAlign: "left", borderBottom: "1px solid #eee", padding: 8, fontSize: 12 };
const thNum: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { borderBottom: "1px solid #f2f2f2", padding: 8, fontSize: 12 };
const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
