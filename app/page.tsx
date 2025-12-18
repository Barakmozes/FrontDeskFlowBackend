export default function Home() {
  return (
    <main style={{ padding: 24 }}>
      <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 8 }}>FrontDeskFlow – Hotel Extension</h1>
      <p style={{ opacity: 0.8, marginBottom: 16 }}>
        Open the hotel module:
      </p>
      <a href="/hotel/login" style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #333", textDecoration: "none" }}>
        Go to /hotel/login
      </a>
    </main>
  );
}
