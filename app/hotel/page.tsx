"use client";

import { useEffect, useMemo, useState } from "react";
import { HotelAPI } from "./lib/api";

function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function HotelDashboardPage() {
  const [dateISO, setDateISO] = useState(() => toISODate(new Date()));
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    HotelAPI.dailyOps(dateISO)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e.message ?? e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dateISO]);

  const stats = useMemo(() => {
    if (!data) return null;
    return {
      arrivals: data.arrivals?.length ?? 0,
      departures: data.departures?.length ?? 0,
      inHouse: data.inHouse?.length ?? 0,
    };
  }, [data]);

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>Dashboard</h1>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <label>
          Date:&nbsp;
          <input type="date" value={dateISO} onChange={(e) => setDateISO(e.target.value)} />
        </label>
      </div>

      {error && (
        <div style={{ background: "#ffe8e8", padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <b>Error:</b> {error}
        </div>
      )}

      {loading ? (
        <div>Loading...</div>
      ) : (
        <>
          {stats && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 16 }}>
              <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>Arrivals</div>
                <div style={{ fontSize: 28, fontWeight: 800 }}>{stats.arrivals}</div>
              </div>
              <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>Departures</div>
                <div style={{ fontSize: 28, fontWeight: 800 }}>{stats.departures}</div>
              </div>
              <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>In-house</div>
                <div style={{ fontSize: 28, fontWeight: 800 }}>{stats.inHouse}</div>
              </div>
            </div>
          )}

          <section style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Arrivals</h2>
            <BookingList items={data?.arrivals ?? []} />
          </section>

          <section style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Departures</h2>
            <BookingList items={data?.departures ?? []} />
          </section>

          <section style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>In-house</h2>
            <BookingList items={data?.inHouse ?? []} />
          </section>
        </>
      )}
    </div>
  );
}

function BookingList({ items }: { items: any[] }) {
  if (!items.length) return <div style={{ opacity: 0.7 }}>None</div>;

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.map((b) => (
        <a
          key={b.id}
          href={`/hotel/bookings/${b.id}`}
          style={{ border: "1px solid #eee", borderRadius: 10, padding: 12, display: "grid", gap: 4 }}
        >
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
    </div>
  );
}
