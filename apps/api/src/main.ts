import * as dotenv from "dotenv"
import * as path from "path"

const envFile = process.env.NODE_ENV === "development" ? ".env.development" : ".env"
dotenv.config({ path: path.resolve(__dirname, "..", envFile) })

import cookieParser from "cookie-parser"
import type { PostHog } from "posthog-node"

import { Logger, LogLevel } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { NestExpressApplication } from "@nestjs/platform-express"

import { AppModule } from "./app.module"
import { POSTHOG_CLIENT } from "./posthog"

async function bootstrap() {
	const logLevelsOrder: LogLevel[] = ["verbose", "debug", "log", "warn", "error"]
	const logLevel = process.env.LOG_LEVEL || "log"
	let enabledLevels: LogLevel[]
	if (logLevel === "off") {
		enabledLevels = []
	} else {
		const index = logLevelsOrder.indexOf(logLevel as LogLevel)
		if (index === -1) {
			enabledLevels = ["log", "warn", "error"] // default
		} else {
			enabledLevels = logLevelsOrder.slice(index)
		}
	}
	const app = await NestFactory.create<NestExpressApplication>(AppModule, {
		logger: enabledLevels.length > 0 ? enabledLevels : false,
		rawBody: true,
	})
	const logger = new Logger("CORS")
	const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001
	const allowedOrigins = (
		process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://localhost:3100"
	)
		.split(",")
		.map((o) => o.trim())

	// One proxy hop: CapRover's nginx, or a site forwarding nginx's X-Forwarded-For. req.ip is then
	// the visitor (the contact form, sign-in, and sign-up limits key on it), and a spoofed header can't fake it.
	app.set("trust proxy", 1)
	app.use(cookieParser())
	// Enable CORS for allowed origins (credentials allowed for cookie/session forwarding)
	app.enableCors({
		origin: (origin, callback) => {
			// Allow requests with no origin (like mobile apps or curl)
			if (!origin || allowedOrigins.includes(origin)) {
				callback(null, true)
			} else {
				logger.warn(`CORS rejected origin: ${origin}`)
				callback(null, false)
			}
		},
		credentials: true,
	})

	await app.listen(port)

	const posthog = app.get<PostHog | null>(POSTHOG_CLIENT, { strict: false })
	if (posthog) {
		const properties = { app: "api" }
		process.on("unhandledRejection", (reason) => {
			posthog.captureException(
				reason instanceof Error ? reason : new Error(String(reason)),
				undefined,
				properties,
			)
		})
		process.on("uncaughtException", (error) => {
			posthog.captureException(error, undefined, properties)
			void posthog.flush().then(() => process.exit(1))
		})
	}
	console.log(`API listening on http://localhost:${port}`)
}
void bootstrap()
