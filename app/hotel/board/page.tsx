"use client";

import { useEffect, useMemo, useState } from "react";
import { HotelAPI } from "../lib/api";

function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, days: number) {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + days);
  return x;
}

export default function RoomBoardPage() {
  const [startISO, setStartISO] = useState(() => toISODate(new Date()));
  const [days, setDays] = useState(14);

  const endISO = useMemo(() => {
    const start = new Date(startISO);
    const end = addDays(start, days);
    return toISODate(end);
  }, [startISO, days]);

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    HotelAPI.roomBoard(startISO, endISO)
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
  }, [startISO, endISO]);

  const columns = useMemo(() => {
    const start = new Date(startISO);
    return Array.from({ length: days }, (_, i) => toISODate(addDays(start, i)));
  }, [startISO, days]);

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>Room Board</h1>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <label>
          Start:&nbsp;
          <input type="date" value={startISO} onChange={(e) => setStartISO(e.target.value)} />
        </label>

        <label>
          Days:&nbsp;
          <input
            type="number"
            value={days}
            min={7}
            max={31}
            onChange={(e) => setDays(Number(e.target.value))}
            style={{ width: 80 }}
          />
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
        <div style={{ overflow: "auto", border: "1px solid #eee", borderRadius: 10 }}>
          <table style={{ borderCollapse: "collapse", minWidth: 900, width: "100%" }}>
            <thead>
              <tr>
                <th style={thStyle}>Room</th>
                {columns.map((c) => (
                  <th key={c} style={thStyle}>
                    {c.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {(data?.rooms ?? []).map((room: any) => (
                <tr key={room.id}>
                  <td style={tdRoomStyle}>
                    <div style={{ fontWeight: 700 }}>{room.roomNumber}</div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>{room.areaName}</div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>{room.roomTypeName}</div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>{room.roomStatus}</div>
                  </td>

                  {columns.map((c) => (
                    <td key={c} style={tdStyle}>
                      <Cell room={room} dayISO={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
        Blocks show bookings overlapping each night (check-in inclusive, check-out exclusive).
      </p>
    </div>
  );
}

function Cell({ room, dayISO }: { room: any; dayISO: string }) {
  const block = (room.blocks ?? []).find((b: any) => {
    const s = new Date(b.startDate);
    const e = new Date(b.endDate);
    const d = new Date(dayISO);
    return d >= new Date(toISODate(s)) && d < new Date(toISODate(e));
  });

  if (!block) return null;

  return (
    <a
      href={`/hotel/bookings/${block.bookingId}`}
      title={`${block.bookingNumber} - ${block.guestName} (${block.status})`}
      style={{
        display: "block",
        padding: "4px 6px",
        borderRadius: 6,
        border: "1px solid #ddd",
        fontSize: 12,
        background: "#fafafa",
        textDecoration: "none",
        color: "inherit",
      }}
    >
      <div style={{ fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{block.bookingNumber}</div>
      <div style={{ opacity: 0.8, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{block.guestName}</div>
    </a>
  );
}

const thStyle: React.CSSProperties = {
  position: "sticky",
  top: 0,
  background: "white",
  borderBottom: "1px solid #eee",
  padding: 8,
  fontSize: 12,
};

const tdStyle: React.CSSProperties = {
  borderBottom: "1px solid #f2f2f2",
  borderRight: "1px solid #f2f2f2",
  padding: 4,
  minWidth: 80,
  height: 50,
  verticalAlign: "top",
};

const tdRoomStyle: React.CSSProperties = {
  borderBottom: "1px solid #f2f2f2",
  borderRight: "1px solid #eee",
  padding: 8,
  minWidth: 160,
  position: "sticky",
  left: 0,
  background: "white",
  zIndex: 1,
};
