/**
 * One Idempotency-Key per user action: retries / double submits of the *same* request (same operation and
 * payload) reuse the pending key so the server de-duplicates them; the key is released once the call succeeds,
 * so a later, deliberate repeat of the same action gets a new key.
 */
const pendingKeys = new Map<string, string>();

export const withIdempotencyKey = async <T>(
  operation: string,
  payload: unknown,
  explicitKey: string | undefined,
  send: (headers: { "Idempotency-Key": string }) => Promise<T>
): Promise<T> => {
  const fingerprint = `${operation}:${JSON.stringify(payload)}`;
  const key = explicitKey ?? pendingKeys.get(fingerprint) ?? crypto.randomUUID();
  if (!explicitKey) pendingKeys.set(fingerprint, key);
  const result = await send({ "Idempotency-Key": key });
  if (!explicitKey) pendingKeys.delete(fingerprint);
  return result;
};
