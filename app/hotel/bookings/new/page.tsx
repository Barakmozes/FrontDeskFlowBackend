"use client";

import { useEffect, useMemo, useState } from "react";
import { HotelAPI } from "../../lib/api";

type Meta = {
  areas: any[];
  roomTypes: any[];
  rooms: any[];
  amenities: any[];
  ratePlans: any[];
  policies: any[];
};

function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function NewBookingPage() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Guest
  const [firstName, setFirstName] = useState("John");
  const [lastName, setLastName] = useState("Doe");
  const [email, setEmail] = useState("john@example.com");
  const [phone, setPhone] = useState("");

  // Stay
  const [checkIn, setCheckIn] = useState(() => toISODate(new Date()));
  const [checkOut, setCheckOut] = useState(() => toISODate(new Date(Date.now() + 86400000)));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);

  const [ratePlanId, setRatePlanId] = useState<string | null>(null);
  const [policyId, setPolicyId] = useState<string | null>(null);

  const [roomSelections, setRoomSelections] = useState<Array<{ roomTypeId: string; roomId: string | null }>>([]);

  useEffect(() => {
    let cancelled = false;
    HotelAPI.meta()
      .then((d) => {
        if (!cancelled) setMeta(d);
        if (!cancelled && d?.ratePlans?.length) setRatePlanId(d.ratePlans[0].id);
        if (!cancelled && d?.policies?.length) setPolicyId(d.policies[0].id);
        if (!cancelled && d?.roomTypes?.length) setRoomSelections([{ roomTypeId: d.roomTypes[0].id, roomId: null }]);
      })
      .catch((e) => !cancelled && setError(String(e.message ?? e)));

    return () => {
      cancelled = true;
    };
  }, []);;

  const roomsByType = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const r of meta?.rooms ?? []) {
      if (!r.roomTypeId) continue;
      map[r.roomTypeId] = map[r.roomTypeId] ?? [];
      map[r.roomTypeId].push(r);
    }
    return map;
  }, [meta]);

  async function onSave() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        guest: { firstName, lastName, email, phone },
        checkIn: new Date(checkIn).toISOString(),
        checkOut: new Date(checkOut).toISOString(),
        adults,
        children,
        ratePlanId,
        cancellationPolicyId: policyId,
        rooms: roomSelections.map((r) => ({
          roomTypeId: r.roomTypeId,
          roomId: r.roomId,
        })),
      };

      const booking: any = await HotelAPI.createBooking(payload);
      window.location.href = `/hotel/bookings/${booking.id}`;
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>New Booking</h1>

      {error && (
        <div style={{ background: "#ffe8e8", padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <b>Error:</b> {error}
        </div>
      )}

      {!meta ? (
        <div>Loading...</div>
      ) : (
        <div style={{ display: "grid", gap: 16, maxWidth: 900 }}>
          <section style={card}>
            <h2 style={h2}>Guest</h2>
            <div style={grid2}>
              <Field label="First name">
                <input value={firstName} onChange={(e) => setFirstName(e.target.value)} style={input} />
              </Field>
              <Field label="Last name">
                <input value={lastName} onChange={(e) => setLastName(e.target.value)} style={input} />
              </Field>
              <Field label="Email">
                <input value={email} onChange={(e) => setEmail(e.target.value)} style={input} />
              </Field>
              <Field label="Phone">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} style={input} />
              </Field>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>Stay</h2>
            <div style={grid2}>
              <Field label="Check-in">
                <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} style={input} />
              </Field>
              <Field label="Check-out">
                <input type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} style={input} />
              </Field>
              <Field label="Adults">
                <input type="number" min={1} value={adults} onChange={(e) => setAdults(Number(e.target.value))} style={input} />
              </Field>
              <Field label="Children">
                <input type="number" min={0} value={children} onChange={(e) => setChildren(Number(e.target.value))} style={input} />
              </Field>
            </div>

            <div style={grid2}>
              <Field label="Rate plan">
                <select value={ratePlanId ?? ""} onChange={(e) => setRatePlanId(e.target.value)} style={input}>
                  {meta.ratePlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Cancellation policy">
                <select value={policyId ?? ""} onChange={(e) => setPolicyId(e.target.value)} style={input}>
                  {meta.policies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>Rooms</h2>

            {roomSelections.map((sel, idx) => (
              <div key={idx} style={{ display: "grid", gap: 8, padding: 10, border: "1px solid #eee", borderRadius: 10, marginBottom: 10 }}>
                <div style={grid2}>
                  <Field label="Room type">
                    <select
                      value={sel.roomTypeId}
                      onChange={(e) => {
                        const next = [...roomSelections];
                        next[idx] = { roomTypeId: e.target.value, roomId: null };
                        setRoomSelections(next);
                      }}
                      style={input}
                    >
                      {meta.roomTypes.map((rt) => (
                        <option key={rt.id} value={rt.id}>
                          {rt.name} (base {rt.baseRate})
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Assign room (optional)">
                    <select
                      value={sel.roomId ?? ""}
                      onChange={(e) => {
                        const next = [...roomSelections];
                        next[idx] = { ...next[idx], roomId: e.target.value || null };
                        setRoomSelections(next);
                      }}
                      style={input}
                    >
                      <option value="">Auto-assign later</option>
                      {(roomsByType[sel.roomTypeId] ?? []).map((r) => (
                        <option key={r.id} value={r.id}>
                          #{r.tableNumber} • {r.roomStatus}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <button
                  onClick={() => setRoomSelections((s) => s.filter((_, i) => i !== idx))}
                  style={{ alignSelf: "start", padding: "6px 10px", borderRadius: 8, border: "1px solid #ccc", cursor: "pointer", width: 120 }}
                  disabled={roomSelections.length <= 1}
                >
                  Remove
                </button>
              </div>
            ))}

            <button
              onClick={() => setRoomSelections((s) => [...s, { roomTypeId: meta.roomTypes[0]?.id ?? "", roomId: null }])}
              style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" }}
            >
              + Add room
            </button>
          </section>

          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={onSave} disabled={saving} style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" }}>
              {saving ? "Saving..." : "Create booking"}
            </button>
            <a href="/hotel/bookings" style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #ccc", textDecoration: "none" }}>
              Cancel
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <div style={{ fontSize: 12, opacity: 0.8 }}>{label}</div>
      {children}
    </label>
  );
}

const card: React.CSSProperties = { border: "1px solid #eee", borderRadius: 12, padding: 12 };
const h2: React.CSSProperties = { fontSize: 16, fontWeight: 800, marginBottom: 10 };
const grid2: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12 };
const input: React.CSSProperties = { padding: 10, border: "1px solid #ccc", borderRadius: 8 };
