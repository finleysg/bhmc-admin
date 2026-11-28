import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import type { LibraryDisposition } from "@repo/domain/types"

/** Signed links last 5 minutes, so removing someone's role ends their access quickly. */
export const SIGNED_URL_SECONDS = 300

/** A Content-Disposition header value that carries non-ASCII names (RFC 6266). */
export function contentDisposition(disposition: LibraryDisposition, filename: string): string {
	const fallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")
	return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

/**
 * The library's private S3 bucket (ADR 0007), reached with its own IAM user. Objects are
 * never public: reads go through short-lived signed URLs issued after a permission check.
 */
@Injectable()
export class LibraryStorageService {
	private readonly bucket: string | undefined
	private readonly client: S3Client | undefined

	constructor(@Inject(ConfigService) config: ConfigService) {
		this.bucket = config.get<string>("LIBRARY_BUCKET")
		const accessKeyId = config.get<string>("LIBRARY_ACCESS_KEY_ID")
		const secretAccessKey = config.get<string>("LIBRARY_SECRET_ACCESS_KEY")
		if (this.bucket && accessKeyId && secretAccessKey) {
			const endpoint = config.get<string>("LIBRARY_ENDPOINT")
			this.client = new S3Client({
				region: config.get<string>("LIBRARY_REGION") ?? "us-east-1",
				credentials: { accessKeyId, secretAccessKey },
				// A local S3-compatible server (e.g. MinIO) for development.
				...(endpoint ? { endpoint, forcePathStyle: true } : {}),
			})
		}
	}

	private configured(): { client: S3Client; bucket: string } {
		if (!this.client || !this.bucket) {
			throw new ServiceUnavailableException("Document storage is not configured")
		}
		return { client: this.client, bucket: this.bucket }
	}

	async put(key: string, body: Buffer, contentType: string): Promise<void> {
		const { client, bucket } = this.configured()
		await client.send(
			new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
		)
	}

	/** A link to one object that expires in `expiresIn` seconds. */
	async signedUrl(
		key: string,
		filename: string,
		contentType: string,
		disposition: LibraryDisposition,
		expiresIn = SIGNED_URL_SECONDS,
	): Promise<string> {
		const { client, bucket } = this.configured()
		const command = new GetObjectCommand({
			Bucket: bucket,
			Key: key,
			ResponseContentDisposition: contentDisposition(disposition, filename),
			ResponseContentType: contentType,
		})
		return getSignedUrl(client, command, { expiresIn })
	}
}
