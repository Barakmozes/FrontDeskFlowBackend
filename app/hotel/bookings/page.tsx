"use client";

import { useEffect, useState } from "react";
import { HotelAPI } from "../lib/api";

export default function BookingsPage() {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res: any = await HotelAPI.bookings(q);
      setItems(res.items ?? []);
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>Bookings</h1>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by booking number, guest name, email..."
          style={{ flex: 1, padding: 10, border: "1px solid #ccc", borderRadius: 8 }}
        />
        <button onClick={load} style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" }}>
          Search
        </button>
        <a href="/hotel/bookings/new" style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #333", textDecoration: "none" }}>
          + New
        </a>
      </div>

      {error && (
        <div style={{ background: "#ffe8e8", padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <b>Error:</b> {error}
        </div>
      )}

      {loading ? (
        <div>Loading...</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {items.map((b) => (
            <a key={b.id} href={`/hotel/bookings/${b.id}`} style={{ border: "1px solid #eee", borderRadius: 10, padding: 12, textDecoration: "none", color: "inherit" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <div style={{ fontWeight: 700 }}>
                  {b.bookingNumber} — {b.guest?.firstName} {b.guest?.lastName}
                </div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>{b.status}</div>
              </div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>
                {new Date(b.checkIn).toLocaleDateString()} → {new Date(b.checkOut).toLocaleDateString()} • {b.adults}A {b.children}C
              </div>
            </a>
          ))}

          {!items.length && <div style={{ opacity: 0.7 }}>No bookings found.</div>}
        </div>
      )}
    </div>
  );
}
