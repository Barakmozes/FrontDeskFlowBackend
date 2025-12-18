"use client";

import type { Role } from "./roles";

const EMAIL_KEY = "hotelUserEmail";
const ROLE_KEY = "hotelUserRole";

export function setHotelAuth(email: string, role: Role) {
  localStorage.setItem(EMAIL_KEY, email);
  localStorage.setItem(ROLE_KEY, role);
}

export function clearHotelAuth() {
  localStorage.removeItem(EMAIL_KEY);
  localStorage.removeItem(ROLE_KEY);
}

export function getHotelAuth(): { email: string; role: Role } | null {
  const email = localStorage.getItem(EMAIL_KEY);
  const role = localStorage.getItem(ROLE_KEY) as Role | null;
  if (!email || !role) return null;
  return { email, role };
}
