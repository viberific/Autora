/**
 * Reading whatever a `catch` caught. It is `unknown`: usually an Error, but a library can throw a string, an object or
 * anything else, so these never assume it has a message.
 */

/** A property of what was thrown (`message`, `code`, `name`, `status`, `cause`), or undefined when it has none. */
export function errorField(err: unknown, key: string): unknown {
  return err !== null && typeof err === "object" ? (err as Record<string, unknown>)[key] : undefined;
}

/** What went wrong, in words: the error's message, or when there is none `otherwise`, or the thrown value itself. */
export function errorMessage(err: unknown, otherwise?: string): string {
  const message = errorField(err, "message");
  return message != null ? String(message) : otherwise ?? String(err);
}
