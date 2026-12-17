import { loginSchema } from '@bunny-talks/validation';

export function evaluateNewPassword(password: string) {
  const criteria = [
    /.{12}/su.test(password),
    /\p{Lu}/u.test(password),
    /\p{Ll}/u.test(password),
    /\p{Nd}/u.test(password),
    /[\p{P}\p{S}]/u.test(password),
  ];
  const met = criteria.filter(Boolean).length;
  const total = criteria.length;
  return {
    met,
    total,
    valid: met === total && loginSchema.shape.password.safeParse(password).success,
  };
}

export function acceptsNewPassword(password: string): boolean {
  return evaluateNewPassword(password).valid;
}
