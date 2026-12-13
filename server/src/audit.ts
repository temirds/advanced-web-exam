/** Security events as one JSON line each, so they can be searched and alerted on. Never pass secrets. */
export function audit(event: string, details: Record<string, unknown>): void {
  if (process.env.NODE_ENV !== 'test')
    console.log(JSON.stringify({ time: new Date().toISOString(), event, ...details }));
}
