export interface SessionIdentityDto {
  readonly accountId: string;
  readonly sessionId: string;
  readonly deviceId: string;
  readonly deviceState: 'pending' | 'authorized';
  readonly expiresAt: string;
}

export interface SessionDto extends SessionIdentityDto {
  readonly firstDeviceBootstrapEligible: boolean;
  readonly credentialRevision: string;
  readonly credentialDescriptor: {
    readonly version: 1;
    readonly profile: 'argon2id-64m-t3-p4-v19';
    readonly salt: string;
  };
}

export interface SessionCandidates {
  readonly access: string;
  readonly refresh: string;
  readonly preparedAt: number;
}

export interface SessionInstallation {
  readonly installation: string;
}

export interface RotationInput extends SessionInstallation {
  readonly refresh: string;
  readonly generation: number;
}

export interface SessionIssueReceipt {
  readonly operationId: string;
  readonly generation: number;
  readonly session: SessionIdentityDto;
}
