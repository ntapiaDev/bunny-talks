import { z } from 'zod';
import {
  profileGenders,
  profileVisibilities,
  reservedProfileHandles,
} from '@bunny-talks/contracts';
import { profileCountries } from '../profile-countries.js';

const controlOrLineBreak = /[\p{Cc}\p{Zl}\p{Zp}]/u;

function profileText(max: number) {
  return z
    .string()
    .max(max * 4)
    .transform((value) => value.trim().normalize('NFC'))
    .refine(
      (value) => value.length > 0 && [...value].length <= max && !controlOrLineBreak.test(value),
    );
}

export const profileHandleSchema = z
  .string()
  .min(3)
  .max(24)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const profileHandleCheckSchema = z.strictObject({ handle: profileHandleSchema });
export const profileAvailabilitySchema = z.strictObject({ available: z.boolean() });
export const isReservedProfileHandle = (handle: string) =>
  reservedProfileHandles.some((entry) => entry === handle);

const fields = {
  nickname: profileText(40),
  handle: profileHandleSchema,
  visibility: z.enum(profileVisibilities),
  gender: z.enum(profileGenders),
  country: z.enum(Object.keys(profileCountries) as (keyof typeof profileCountries)[]),
  city: profileText(80),
};

export const createProfileSchema = z.strictObject({
  ...fields,
  gender: fields.gender.optional(),
  country: fields.country.optional(),
  city: fields.city.optional(),
});

export const socialProfileSchema = z.strictObject({
  ...fields,
  gender: fields.gender.nullable(),
  country: fields.country.nullable(),
  city: fields.city.nullable(),
});
export const readProfileSchema = z.strictObject({ profile: socialProfileSchema.nullable() });

export type CreateProfile = z.infer<typeof createProfileSchema>;
export type SocialProfile = z.infer<typeof socialProfileSchema>;
export type ProfileAvailability = z.infer<typeof profileAvailabilitySchema>;
