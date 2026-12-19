import { authentication, openProductAuthentication } from '../auth/product-authentication';
import { verifyProductLocalIdentity } from '../vault/bootstrap/product-bootstrap';
import { createProfileAccess } from './profile-access';

export const profile = createProfileAccess(
  authentication,
  openProductAuthentication,
  verifyProductLocalIdentity,
);
