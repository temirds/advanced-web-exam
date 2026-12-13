/** Mirrors the server rules (server/src/policy.ts) to give feedback while typing. The server decides. */
export function passwordChecks(password: string, email: string): { label: string; ok: boolean }[] {
  const localPart = email.split('@')[0]!.toLowerCase();
  return [
    { label: 'At least 10 characters', ok: password.length >= 10 },
    { label: 'A lowercase and an uppercase letter', ok: /\p{Ll}/u.test(password) && /\p{Lu}/u.test(password) },
    { label: 'A digit', ok: /\d/.test(password) },
    {
      label: 'Does not contain your email name',
      ok: password !== '' && !(localPart.length >= 3 && password.toLowerCase().includes(localPart)),
    },
  ];
}
