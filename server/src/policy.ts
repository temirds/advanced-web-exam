/** Rules for accounts created by people. The client shows the same list (web/src/password.ts). */
import { Resolver } from 'node:dns/promises';

const COMMON = ['password', 'qwerty', '123456', '111111', 'iloveyou', 'admin', 'welcome', 'letmein'];

/** Returns what is wrong with the password, or an empty list if it is acceptable. */
export function passwordProblems(password: string, email: string): string[] {
  const problems: string[] = [];
  const lower = password.toLowerCase();
  const localPart = email.split('@')[0]!.toLowerCase();
  if (password.length < 10) problems.push('at least 10 characters');
  // bcrypt silently ignores everything after 72 bytes, so longer passwords are refused.
  if (Buffer.byteLength(password) > 72) problems.push('no longer than 72 bytes');
  if (!/\p{Ll}/u.test(password)) problems.push('a lowercase letter');
  if (!/\p{Lu}/u.test(password)) problems.push('an uppercase letter');
  if (!/\d/.test(password)) problems.push('a digit');
  if (COMMON.some((word) => lower.includes(word))) problems.push('no common words such as "password" or "qwerty"');
  if (localPart.length >= 3 && lower.includes(localPart)) problems.push('not your email name');
  return problems;
}

export type MailDomainCheck = (domain: string) => Promise<boolean>;

const resolver = new Resolver({ timeout: 2000, tries: 2 });
const missing = (error: unknown) => ['ENOTFOUND', 'ENODATA'].includes((error as NodeJS.ErrnoException).code ?? '');

/**
 * Asks DNS whether the domain can receive mail. It catches typos and invented domains, not invented mailboxes.
 * If DNS itself is unavailable the address is accepted, so an outage does not block registration.
 */
export const domainAcceptsMail: MailDomainCheck = async (domain) => {
  try {
    const records = await resolver.resolveMx(domain);
    // A single empty "null MX" record means the domain refuses all mail (RFC 7505).
    return records.some((record) => record.exchange !== '' && record.exchange !== '.');
  } catch (error) {
    if (!missing(error)) return true;
    // Without MX records mail goes to the domain's own address, if it has one.
    try {
      return (await resolver.resolve4(domain)).length > 0;
    } catch (fallbackError) {
      return !missing(fallbackError);
    }
  }
};
