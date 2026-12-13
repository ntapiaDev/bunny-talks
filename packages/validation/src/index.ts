export * from './schemas/credential.schema.js';
export * from './schemas/email.schema.js';
export * from './schemas/password-change.schema.js';
export * from './schemas/registration.schema.js';
export * from './schemas/session.schema.js';
export * from './schemas/vault-bootstrap.schema.js';
export * from './schemas/vault-publication.schema.js';

export {
  installationLoginSchema,
  loginDescriptorRequestSchema,
  loginSchema,
} from './schemas/login.schema.js';
export type { LoginInput } from './schemas/login.schema.js';
export { requireUniqueJsonKeys } from './strict-json.js';
