export type DiagnosticEntry = {
  label: string;
  status: 'pass' | 'fail' | 'info';
  durationMs?: number;
  kdfCount?: number;
  readyToStop?: true;
  error?: unknown;
  storeOpenings?: { fresh: number; existing: number };
};
