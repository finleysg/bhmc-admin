import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

/** Checks a Cloudflare Turnstile token from the public contact form. */
@Injectable()
export class TurnstileService {
	private readonly logger = new Logger(TurnstileService.name)

	constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

	/** True when Cloudflare accepts the token; false when it refuses it or can't be reached. */
	async verify(token: string, remoteIp: string | undefined): Promise<boolean> {
		const secret = this.config.get<string>("TURNSTILE_SECRET_KEY")
		if (!secret) {
			this.logger.error("TURNSTILE_SECRET_KEY is not set; refusing contact messages")
			throw new ServiceUnavailableException("The contact form is not available right now")
		}
		try {
			const res = await fetch(SITEVERIFY_URL, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ secret, response: token, remoteip: remoteIp }),
			})
			const result = (await res.json()) as { success?: boolean; "error-codes"?: string[] }
			if (!result.success) {
				this.logger.warn(`Turnstile refused a token: ${result["error-codes"]?.join(",") ?? "?"}`)
			}
			return result.success === true
		} catch (error) {
			this.logger.error(`Turnstile siteverify failed: ${String(error)}`)
			return false
		}
	}
}
