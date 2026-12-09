import { Buffer } from 'node:buffer';
import type { CredentialDescriptor } from '@bunny-talks/validation';
import { credentialDescriptorSchema } from '@bunny-talks/validation';

export function readCredentialDescriptor(row: {
  readonly descriptorVersion: number | null;
  readonly descriptorProfile: string | null;
  readonly descriptorSalt: Uint8Array | null;
}): CredentialDescriptor | undefined {
  if (row.descriptorSalt?.byteLength !== 16) return;
  const descriptor = credentialDescriptorSchema.safeParse({
    version: row.descriptorVersion,
    profile: row.descriptorProfile,
    salt: Buffer.from(row.descriptorSalt).toString('base64url'),
  });
  return descriptor.success ? descriptor.data : undefined;
}

export function credentialFields(descriptor: CredentialDescriptor) {
  return {
    descriptorVersion: descriptor.version,
    descriptorProfile: descriptor.profile,
    descriptorSalt: Buffer.from(descriptor.salt, 'base64url'),
  } as const;
}

export function sameCredentialDescriptor(
  left: CredentialDescriptor | undefined,
  right: CredentialDescriptor,
): boolean {
  return (
    left?.version === right.version && left.profile === right.profile && left.salt === right.salt
  );
}
