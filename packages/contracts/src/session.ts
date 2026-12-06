export interface SessionIdentityDto {
  readonly accountId: string;
  readonly sessionId: string;
  readonly deviceId: string;
  readonly deviceState: 'pending' | 'authorized';
  readonly expiresAt: string;
}

export interface SessionDto extends SessionIdentityDto {
  readonly credentialRevision: string;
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
