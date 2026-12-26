import { randomBytes } from "node:crypto"
import { extname } from "node:path"

import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"

import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"

/** Django's media/ location in the bucket; database columns hold keys relative to it. */
const MEDIA_PREFIX = "media/"

/**
 * A filename as Django's storage cleans it (get_valid_name): spaces become underscores and
 * anything but letters, digits, dashes, underscores, and dots is dropped.
 */
export function validMediaName(filename: string): string {
	const base = filename.split(/[\\/]/).pop() ?? ""
	const cleaned = base
		.trim()
		.replace(/ /g, "_")
		.replace(/[^\w.-]/g, "")
	return cleaned || "file"
}

/** documents_document.file and documents_photo.raw_image are varchar(100) (Django's FileField default). */
export const MEDIA_KEY_MAX_LENGTH = 100

/**
 * The key (relative to media/) a file is stored under: `<folder>/<year>/<name>`, with an
 * optional collision suffix before the extension. The name is shortened so the key always
 * fits its database column.
 */
export function mediaKey(
	folder: "documents" | "photos",
	year: number,
	filename: string,
	suffix = "",
): string {
	const name = validMediaName(filename)
	const prefix = `${folder}/${year}/`
	// A pathological extension is cut too, so the stem always keeps some room.
	const ext = extname(name).slice(0, 10)
	const stem = name.slice(0, name.length - extname(name).length) || "file"
	const room = MEDIA_KEY_MAX_LENGTH - prefix.length - suffix.length - ext.length
	return `${prefix}${stem.slice(0, Math.max(room, 1))}${suffix}${ext}`
}

/**
 * The public media bucket shared with Django. Documents live at documents/<year>/<name> and
 * photos at photos/<year>/<name>, under media/. Objects are public; a name already taken
 * gets a random suffix instead of overwriting another record's file.
 */
@Injectable()
export class MediaStorageService {
	private readonly bucket: string | undefined
	private readonly client: S3Client | undefined
	private readonly baseUrl: string

	constructor(@Inject(ConfigService) config: ConfigService) {
		this.bucket = config.get<string>("MEDIA_BUCKET")
		const accessKeyId = config.get<string>("MEDIA_ACCESS_KEY_ID")
		const secretAccessKey = config.get<string>("MEDIA_SECRET_ACCESS_KEY")
		if (this.bucket && accessKeyId && secretAccessKey) {
			const endpoint = config.get<string>("MEDIA_ENDPOINT")
			this.client = new S3Client({
				region: config.get<string>("MEDIA_REGION") ?? "us-east-1",
				credentials: { accessKeyId, secretAccessKey },
				...(endpoint ? { endpoint, forcePathStyle: true } : {}),
			})
		}
		const configured = config.get<string>("MEDIA_URL")
		this.baseUrl = configured
			? configured.replace(/\/?$/, "/")
			: `https://${this.bucket ?? "bhmc"}.s3.amazonaws.com/${MEDIA_PREFIX}`
	}

	/** The public URL of a stored key (relative to media/). */
	url(key: string): string {
		return `${this.baseUrl}${key}`
	}

	/** Stores a file under `<folder>/<year>/` and returns its key (relative to media/). */
	async put(
		folder: "documents" | "photos",
		year: number,
		filename: string,
		body: Buffer,
		contentType: string,
	): Promise<string> {
		let key = mediaKey(folder, year, filename)
		if (await this.exists(key)) {
			key = mediaKey(folder, year, filename, `_${randomBytes(4).toString("hex")}`)
		}
		await this.putAt(key, body, contentType)
		return key
	}

	/** Stores a file at a key, replacing any file already there. */
	async putAt(key: string, body: Buffer, contentType: string): Promise<void> {
		const { client, bucket } = this.configured()
		await client.send(
			new PutObjectCommand({
				Bucket: bucket,
				Key: MEDIA_PREFIX + key,
				Body: body,
				ContentType: contentType,
				CacheControl: "max-age=94608000",
			}),
		)
	}

	/** Reads a stored file. */
	async read(key: string): Promise<Buffer> {
		const { client, bucket } = this.configured()
		const { Body } = await client.send(
			new GetObjectCommand({ Bucket: bucket, Key: MEDIA_PREFIX + key }),
		)
		if (!Body) throw new Error(`${key} has no contents`)
		return Buffer.from(await Body.transformToByteArray())
	}

	async exists(key: string): Promise<boolean> {
		const { client, bucket } = this.configured()
		try {
			await client.send(new HeadObjectCommand({ Bucket: bucket, Key: MEDIA_PREFIX + key }))
			return true
		} catch (error) {
			const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
				?.httpStatusCode
			if (status === 404) return false
			throw error
		}
	}

	private configured(): { client: S3Client; bucket: string } {
		if (!this.client || !this.bucket) {
			throw new ServiceUnavailableException("Media storage is not configured")
		}
		return { client: this.client, bucket: this.bucket }
	}
}
