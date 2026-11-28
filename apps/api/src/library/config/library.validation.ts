import * as Joi from "joi"

/**
 * The library's private bucket and its own IAM user (ADR 0007). Optional so the API boots
 * without them; library uploads and downloads answer 503 until they are set.
 * LIBRARY_ENDPOINT points at a local S3-compatible server (e.g. MinIO) in development.
 */
export const libraryValidationSchema = Joi.object({
	LIBRARY_BUCKET: Joi.string().optional(),
	LIBRARY_REGION: Joi.string().default("us-east-1"),
	LIBRARY_ACCESS_KEY_ID: Joi.string().optional(),
	LIBRARY_SECRET_ACCESS_KEY: Joi.string().optional(),
	LIBRARY_ENDPOINT: Joi.string().uri().optional(),
})
