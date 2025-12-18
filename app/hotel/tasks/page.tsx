"use client";

import { useEffect, useState } from "react";
import { HotelAPI } from "../lib/api";

export default function TasksPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const t: any = await HotelAPI.tasks();
      setItems(t ?? []);
    } catch (e: any) {
      setError(String(e.message ?? e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function setStatus(taskId: string, status: string) {
    try {
      await HotelAPI.updateTaskStatus(taskId, status);
      await load();
    } catch (e: any) {
      alert(String(e.message ?? e));
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>Tasks</h1>

      {error && (
        <div style={{ background: "#ffe8e8", padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <b>Error:</b> {error}
        </div>
      )}

      {loading ? (
        <div>Loading...</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {items.map((t) => (
            <div key={t.id} style={{ border: "1px solid #eee", borderRadius: 10, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <div style={{ fontWeight: 800 }}>{t.title}</div>
                <div style={{ fontSize: 12, opacity: 0.8 }}>{t.status}</div>
              </div>

              <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
                {t.type} • {t.priority} {t.roomId ? ` • Room: ${t.roomId}` : ""} {t.bookingId ? ` • Booking: ${t.bookingId}` : ""}
              </div>

              {t.description ? <div style={{ marginTop: 6, fontSize: 12 }}>{t.description}</div> : null}

              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={() => setStatus(t.id, "OPEN")} style={btn}>
                  Open
                </button>
                <button onClick={() => setStatus(t.id, "IN_PROGRESS")} style={btn}>
                  In progress
                </button>
                <button onClick={() => setStatus(t.id, "DONE")} style={btn}>
                  Done
                </button>
              </div>
            </div>
          ))}

          {!items.length && <div style={{ opacity: 0.7 }}>No tasks.</div>}
        </div>
      )}
    </div>
  );
}

const btn: React.CSSProperties = { padding: "6px 10px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" };
