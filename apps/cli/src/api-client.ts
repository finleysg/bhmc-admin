import { readFile } from "node:fs/promises"
import { basename } from "node:path"

import type { CliConfig } from "./config"
import type { CredentialStore } from "./credentials"
import { CliError, responseMessage } from "./errors"

/**
 * Calls the NestJS admin API as the logged-in operator. Every request sends
 * X-Admin-Client: cli, so the audit record shows the change came from the CLI.
 */
export class ApiClient {
	constructor(
		private readonly config: CliConfig,
		private readonly credentials: CredentialStore,
	) {}

	request<T>(method: string, path: string, body?: unknown): Promise<T> {
		return this.send<T>(method, path, {
			headers: { "Content-Type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		})
	}

	get<T>(path: string): Promise<T> {
		return this.request<T>("GET", path)
	}

	/**
	 * POSTs a file from disk as multipart field "file", named after its basename, with any other
	 * fields. `contentType` labels the file (the API stores it as given).
	 */
	async upload<T>(
		path: string,
		filePath: string,
		fields: Record<string, string> = {},
		contentType?: string,
	): Promise<T> {
		const form = new FormData()
		for (const [name, value] of Object.entries(fields)) form.append(name, value)
		const blob = new Blob([await readFile(filePath)], contentType ? { type: contentType } : {})
		form.append("file", blob, basename(filePath))
		// fetch sets the multipart Content-Type with its boundary.
		return this.send<T>("POST", path, { body: form })
	}

	/** POSTs several files from disk under one multipart field (e.g. "files"). */
	async uploadFiles<T>(
		path: string,
		field: string,
		files: { path: string; contentType: string }[],
	): Promise<T> {
		const form = new FormData()
		for (const file of files) {
			const blob = new Blob([await readFile(file.path)], { type: file.contentType })
			form.append(field, blob, basename(file.path))
		}
		return this.send<T>("POST", path, { body: form })
	}

	/** GETs a file (such as a PDF) as bytes. */
	async download(path: string): Promise<Buffer> {
		const res = await this.fetchOk("GET", path, {})
		return Buffer.from(await res.arrayBuffer())
	}

	private async send<T>(
		method: string,
		path: string,
		init: { headers?: Record<string, string>; body?: string | FormData },
	): Promise<T> {
		const res = await this.fetchOk(method, path, init)
		return (await res.json()) as T
	}

	private async fetchOk(
		method: string,
		path: string,
		init: { headers?: Record<string, string>; body?: string | FormData },
	): Promise<Response> {
		const credential = await this.credentials.get(this.config.apiUrl)
		if (!credential) {
			throw new CliError(`Not logged in to ${this.config.apiUrl}. Run: bhmc login`)
		}

		const res = await fetch(`${this.config.apiUrl}${path}`, {
			method,
			headers: {
				Authorization: `Token ${credential.token}`,
				"X-Admin-Client": "cli",
				...init.headers,
			},
			body: init.body,
		})
		if (res.status === 401) {
			throw new CliError("Your login has expired or was revoked. Run: bhmc login", 401)
		}
		if (!res.ok) throw new CliError(await responseMessage(res), res.status)
		return res
	}
}
