/**
 * Reading whatever a `catch` caught without typing it `any`. Kept apart from lib/api.ts so the
 * generic offline queue can use it without depending on the API client.
 */

/** The HTTP status off a caught error (0 = the request never reached the server), if it has one. */
export function errorStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

/** The message off a caught error, or undefined when it has none. */
export function errorMessage(err: unknown): string | undefined {
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message ? message : undefined;
}
