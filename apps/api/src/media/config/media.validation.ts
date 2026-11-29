import * as Joi from "joi"

/**
 * The public media bucket that Django also serves documents and photos from (Django's
 * AWS_STORAGE_BUCKET_NAME, under media/). Optional so the API boots without them; uploads
 * answer 503 until they are set. MEDIA_URL overrides the public base URL of media/ (it defaults
 * to https://<bucket>.s3.amazonaws.com/media/). MEDIA_ENDPOINT points at a local S3-compatible
 * server (e.g. MinIO) in development.
 */
export const mediaValidationSchema = Joi.object({
	MEDIA_BUCKET: Joi.string().optional(),
	MEDIA_REGION: Joi.string().default("us-east-1"),
	MEDIA_ACCESS_KEY_ID: Joi.string().optional(),
	MEDIA_SECRET_ACCESS_KEY: Joi.string().optional(),
	MEDIA_URL: Joi.string().uri().optional(),
	MEDIA_ENDPOINT: Joi.string().uri().optional(),
})
