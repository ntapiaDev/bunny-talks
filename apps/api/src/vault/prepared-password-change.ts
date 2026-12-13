export interface PreparedPasswordChange {
  /** Opaque PHC, absent before preparation and for receipt-only replay. */
  readonly verifier: string | null;
  readonly expectedPublicationDigest: string;
  readonly expectedGeneration: number;
  readonly candidateDigest: string;
  readonly intentHash: string;
  readonly credential: {
    readonly descriptorVersion: 1;
    readonly descriptorProfile: 'argon2id-64m-t3-p4-v19';
    readonly descriptorSalt: Uint8Array<ArrayBuffer>;
  };
}
