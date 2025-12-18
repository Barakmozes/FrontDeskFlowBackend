"use client";

import { useState } from "react";
import type { Role } from "../lib/roles";
import { ALL_ROLES } from "../lib/roles";
import { setHotelAuth } from "../lib/clientAuth";

const roles: Role[] = ALL_ROLES;

export default function HotelLoginPage() {
  const [email, setEmail] = useState("admin@example.com");
  const [role, setRole] = useState<Role>("ADMIN");

  return (
    <div style={{ maxWidth: 520, margin: "40px auto", padding: 16 }}>
      <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 12 }}>Hotel Module Login (Demo)</h1>
      <p style={{ opacity: 0.8, marginBottom: 16 }}>
        This demo login stores your identity in <code>localStorage</code> and sends it as headers to the API routes.
        Replace with your real auth (NextAuth / JWT) in production.
      </p>

      <label style={{ display: "block", marginBottom: 8 }}>Email</label>
      <input
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="user@hotel.com"
        style={{ width: "100%", padding: 10, border: "1px solid #ccc", borderRadius: 8, marginBottom: 12 }}
      />

      <label style={{ display: "block", marginBottom: 8 }}>Role</label>
      <select
        value={role}
        onChange={(e) => setRole(e.target.value as Role)}
        style={{ width: "100%", padding: 10, border: "1px solid #ccc", borderRadius: 8, marginBottom: 16 }}
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>

      <button
        onClick={() => {
          setHotelAuth(email, role);
          window.location.href = "/hotel";
        }}
        style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" }}
      >
        Continue
      </button>
    </div>
  );
}
