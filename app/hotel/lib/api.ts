"use client";

import { getHotelAuth } from "./clientAuth";

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const auth = getHotelAuth();
  const headers = new Headers(init?.headers);

  if (auth) {
    headers.set("x-user-email", auth.email);
    headers.set("x-user-role", auth.role);
  }

  headers.set("content-type", "application/json");

  const res = await fetch(url, { ...init, headers });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Request failed: ${res.status}`);
  }
  return json as T;
}

export const HotelAPI = {
  dailyOps: (dateISO: string) => apiFetch(`/api/hotel/daily-ops?date=${encodeURIComponent(dateISO)}`),
  meta: () => apiFetch(`/api/hotel/meta`),
  roomBoard: (startISO: string, endISO: string) => apiFetch(`/api/hotel/room-board?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`),
  bookings: (q = "") => apiFetch(`/api/hotel/bookings?q=${encodeURIComponent(q)}`),
  booking: (id: string) => apiFetch(`/api/hotel/bookings/${id}`),
  createBooking: (payload: any) => apiFetch(`/api/hotel/bookings`, { method: "POST", body: JSON.stringify(payload) }),
  updateBooking: (id: string, patch: any) => apiFetch(`/api/hotel/bookings/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  assignRoom: (bookingId: string, bookingRoomId: string, roomId: string | null) =>
    apiFetch(`/api/hotel/bookings/${bookingId}/assign-room`, { method: "POST", body: JSON.stringify({ bookingRoomId, roomId }) }),

  checkIn: (id: string, payload: any) => apiFetch(`/api/hotel/bookings/${id}/check-in`, { method: "POST", body: JSON.stringify(payload) }),
  checkOut: (id: string, payload: any) => apiFetch(`/api/hotel/bookings/${id}/check-out`, { method: "POST", body: JSON.stringify(payload) }),
  cancel: (id: string, reason?: string) => apiFetch(`/api/hotel/bookings/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  noShow: (id: string, reason?: string) => apiFetch(`/api/hotel/bookings/${id}/no-show`, { method: "POST", body: JSON.stringify({ reason }) }),
  reprice: (id: string) => apiFetch(`/api/hotel/bookings/${id}/reprice`, { method: "POST" }),

  tasks: () => apiFetch(`/api/hotel/tasks`),
  createTask: (payload: any) => apiFetch(`/api/hotel/tasks`, { method: "POST", body: JSON.stringify(payload) }),
  updateTaskStatus: (taskId: string, status: string) => apiFetch(`/api/hotel/tasks/${taskId}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  addTaskComment: (taskId: string, body: string) => apiFetch(`/api/hotel/tasks/${taskId}/comments`, { method: "POST", body: JSON.stringify({ body }) }),
};
