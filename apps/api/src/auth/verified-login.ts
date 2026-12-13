import type { CredentialDescriptor } from '@bunny-talks/validation';
import { AuthenticationError } from './authentication-error.js';
import { sameCredentialDescriptor } from './credential-v1.js';
import type { ReservePasswordStart } from './password-verifier.js';
import { validatePasswordVerifier, verifyCredentialSecret } from './password-verifier.js';

export interface LoginCredential {
  readonly accountId: string;
  readonly canonical: string;
  readonly verifiedAtMs: number;
  readonly verifier: string;
  readonly revision: bigint;
  readonly descriptor: CredentialDescriptor | undefined;
  readonly verifierUpdatedAtMs: number;
}

// Only the successful verification branch may register a proof. Constructor/prototype identity
// and caller-controlled properties are never evidence of authentication.
export function isUsableLoginCredential(
  credential: LoginCredential | null,
): credential is LoginCredential & { descriptor: CredentialDescriptor } {
  return (
    credential?.descriptor !== undefined &&
    credential.revision > 0n &&
    Number.isFinite(credential.verifiedAtMs) &&
    credential.verifiedAtMs <= Date.now() &&
    validatePasswordVerifier(credential.verifier)
  );
}

const verifiedCredentials = new WeakMap<object, LoginCredential>();

export function requireVerifiedLogin(proof: unknown): LoginCredential {
  const credential =
    typeof proof === 'object' && proof !== null ? verifiedCredentials.get(proof) : undefined;
  if (!credential) throw new AuthenticationError('INVALID_CREDENTIALS');
  return credential;
}

// Public fixture PHC used only on the uniform non-authenticating branch.
export const dummyLoginVerifier =
  '$argon2id$v=19$m=19456,t=2,p=1$QVEvZBE76hVhU23sZlzgFA$T+I4ZiilZhhycwzfqJVkquDvzYTwfvg7IsGyu4ilJ8c';

/** Only successful real password verification registers an authentic runtime capability. */
export class VerifiedLogin {
  readonly #credential: LoginCredential;
  private constructor(credential: LoginCredential) {
    this.#credential = Object.freeze({ ...credential });
  }
  public get credential(): LoginCredential {
    return requireVerifiedLogin(this);
  }

  public static async verify(
    credentialSecret: string,
    descriptor: CredentialDescriptor,
    credential: LoginCredential | null,
    reserve?: ReservePasswordStart,
  ): Promise<VerifiedLogin | undefined> {
    const snapshot =
      credential === null
        ? null
        : Object.freeze({
            ...credential,
            descriptor: credential.descriptor && Object.freeze({ ...credential.descriptor }),
          });
    const usable =
      isUsableLoginCredential(snapshot) &&
      sameCredentialDescriptor(snapshot.descriptor, descriptor);
    const verifier = usable ? snapshot.verifier : dummyLoginVerifier;
    const matches = await verifyCredentialSecret(credentialSecret, verifier, reserve);
    if (usable && matches) {
      const proof = new VerifiedLogin(snapshot);
      verifiedCredentials.set(proof, proof.#credential);
      Object.freeze(proof);
      return proof;
    }
    return undefined;
  }
}
