import Link from "next/link";

export default function HotelLayout({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", minHeight: "100vh" }}>
      <aside style={{ borderRight: "1px solid #eee", padding: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 12 }}>FrontDeskFlow</div>

        <nav style={{ display: "grid", gap: 8 }}>
          <Link href="/hotel">Dashboard</Link>
          <Link href="/hotel/board">Room Board</Link>
          <Link href="/hotel/bookings">Bookings</Link>
          <Link href="/hotel/tasks">Tasks</Link>
          <Link href="/hotel/bookings/new">New Booking</Link>
          <Link href="/hotel/login">Switch User</Link>
        </nav>

        <div style={{ marginTop: 16, fontSize: 12, opacity: 0.8 }}>
          Tip: Start with <Link href="/hotel/login">Login</Link> (demo).
        </div>
      </aside>

      <main style={{ padding: 16 }}>{children}</main>
    </div>
  );
}
