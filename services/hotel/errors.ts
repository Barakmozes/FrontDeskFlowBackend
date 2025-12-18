export type HotelErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "BAD_STATE"
  | "INTERNAL";

export class HotelError extends Error {
  public readonly code: HotelErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(code: HotelErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function asHotelError(err: unknown): HotelError {
  if (err instanceof HotelError) return err;
  return new HotelError("INTERNAL", "Unexpected error", { original: String(err) });
}
