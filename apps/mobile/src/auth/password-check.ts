import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { HttpTransport } from '../shared/http/application-http';
import { acceptsNewPassword } from './password-policy';

type RangeLookup = (prefix: string, signal: AbortSignal) => ReturnType<HttpTransport>;
type Result = 'clear' | 'compromised' | 'unavailable' | 'invalid' | 'cancelled';

function inspectRange(bytes: Uint8Array, wanted: string): Result {
  if (bytes.length > 131_072) return 'unavailable';
  const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const lines = body.split(/\r?\n/u);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length < 800) return 'unavailable';
  const seen = new Set<string>();
  let compromised = false;
  for (const line of lines) {
    const match = /^([A-F0-9]{35}):([0-9]{1,15})$/u.exec(line);
    if (!match || match[0] !== line || seen.has(match[1]!)) return 'unavailable';
    seen.add(match[1]!);
    if (match[1] === wanted && Number(match[2]) > 0) compromised = true;
  }
  return compromised ? 'compromised' : 'clear';
}

export type RegistrationPasswordApproval = {
  authorize(password: string): Promise<Result>;
  approved(password: string): boolean;
};

/** One owner per new-password input. Cancellation invalidates both results and approval. */
export function createPasswordCheck(lookup: RangeLookup, { checkOnDemand = true } = {}) {
  let active: AbortController | undefined;
  let checked: { password: string; result: Result; approved: boolean } | undefined;
  const cancel = () => {
    active?.abort();
    active = undefined;
    checked = undefined;
  };
  async function check(password: string): Promise<Result> {
    if (checked?.password === password) return checked.result;
    cancel();
    if (!acceptsNewPassword(password)) return 'invalid';
    const owner = new AbortController();
    active = owner;
    const deadline = performance.now() + 2000;
    const timeout = setTimeout(() => owner.abort(), 2000);
    const bytes = new TextEncoder().encode(password);
    let digest: Uint8Array | undefined;
    let result: Result = 'unavailable';
    try {
      digest = sha1(bytes);
      const hex = bytesToHex(digest).toUpperCase();
      const response = await lookup(hex.slice(0, 5), owner.signal);
      if (
        response.ok &&
        response.status === 200 &&
        !owner.signal.aborted &&
        performance.now() < deadline
      )
        result = inspectRange(response.body, hex.slice(5));
    } catch {
      result = 'unavailable';
    } finally {
      clearTimeout(timeout);
      bytes.fill(0);
      digest?.fill(0);
    }
    if (active !== owner) return 'cancelled';
    active = undefined;
    if (owner.signal.aborted || performance.now() >= deadline) result = 'unavailable';
    checked = { password, result, approved: result === 'clear' };
    return result;
  }
  return {
    cancel,
    check,
    authorize: checkOnDemand ? check : async (): Promise<Result> => 'cancelled',
    confirm(password: string) {
      if (
        checked?.password !== password ||
        (checked.result !== 'compromised' && checked.result !== 'unavailable')
      )
        return false;
      checked.approved = true;
      return true;
    },
    approved(password: string) {
      return checked?.password === password && checked.approved;
    },
  };
}
