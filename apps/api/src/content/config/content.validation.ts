import * as Joi from "joi"

/**
 * The Cloudflare Turnstile secret that checks the public contact form. Optional so the API boots
 * without it; the contact form answers 503 until it is set. In development, Cloudflare's test
 * secret 1x0000000000000000000000000000000AA passes every token.
 */
export const contentValidationSchema = Joi.object({
	TURNSTILE_SECRET_KEY: Joi.string().optional(),
})
