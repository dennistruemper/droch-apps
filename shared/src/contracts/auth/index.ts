import * as v from "valibot";
import { emailAddressSchema, uuidSchema } from "../../validation/index.ts";

export const emailSchema = v.pipe(
  emailAddressSchema,
  v.maxLength(254),
  v.transform((email) => email.trim().toLowerCase()),
);

export const requestCodeSchema = v.object({ email: emailSchema });

export const verifyCodeSchema = v.object({
  email: emailSchema,
  code: v.pipe(v.string(), v.regex(/^(?:\d{4}|\d{6})$/u)),
  name: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(32))),
});

export const userSchema = v.object({
  id: uuidSchema,
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(32)),
});

export const sessionSchema = v.object({ user: v.nullable(userSchema) });

export type User = v.InferOutput<typeof userSchema>;

export const codeInstructionsSchema = v.object({
  codeLength: v.picklist([4, 6]),
  message: v.string(),
});
