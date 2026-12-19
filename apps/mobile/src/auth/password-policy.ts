import { loginSchema } from '@bunny-talks/validation';

const composition = [
  ['uppercase', /\p{Lu}/u],
  ['lowercase', /\p{Ll}/u],
  ['digit', /\p{Nd}/u],
  ['special', /[\p{P}\p{S}]/u],
] as const;

export function evaluateNewPassword(password: string) {
  const meetsLength = /^.{12}/su.test(password);
  const invalidFormat = meetsLength && !loginSchema.shape.password.safeParse(password).success;
  const compositionOptional = meetsLength && !invalidFormat && /^.{15}/su.test(password);
  const criteria = [
    { name: 'length', met: meetsLength && !invalidFormat },
    ...composition.map(([name, pattern]) => ({
      name,
      met: !invalidFormat && (compositionOptional || pattern.test(password)),
    })),
  ] as const;

  if (!meetsLength) return { status: 'tooShort', valid: false, criteria } as const;
  if (invalidFormat) return { status: 'invalidFormat', valid: false, criteria } as const;
  if (!criteria.every(({ met }) => met))
    return { status: 'missingComposition', valid: false, criteria } as const;
  return { status: 'accepted', valid: true, criteria } as const;
}

export function acceptsNewPassword(password: string): boolean {
  return evaluateNewPassword(password).valid;
}
