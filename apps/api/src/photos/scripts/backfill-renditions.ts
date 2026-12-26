/**
 * Makes the mobile and web sizes of photos that don't have them yet.
 *
 *   pnpm --filter api photos:backfill -- [--dry-run]
 *
 * In the production container: node dist/photos/scripts/backfill-renditions.js [--dry-run]
 *
 * Uses the API's .env (DATABASE_URL and the MEDIA_* bucket settings) and writes to that bucket.
 */
import * as dotenv from "dotenv"
import * as path from "node:path"

const envFile = process.env.NODE_ENV === "development" ? ".env.development" : ".env"
dotenv.config({ path: path.resolve(__dirname, "..", "..", "..", envFile) })

import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"

import { AuditModule } from "../../audit"
import { PhotoBackfill } from "../photo-backfill"
import { PhotosModule } from "../photos.module"

@Module({ imports: [AuditModule, PhotosModule] })
class PhotoBackfillModule {}

async function main() {
	const dryRun = process.argv.includes("--dry-run")
	const app = await NestFactory.createApplicationContext(PhotoBackfillModule, {
		logger: ["error", "warn"],
	})
	try {
		const report = await app.get(PhotoBackfill).run({ dryRun, log: console.log })
		console.log(
			`\n${dryRun ? "Would make" : "Made"} sizes for ${report.made.length} photos. ` +
				`${report.complete} already had them. ${report.failed.length} failed.`,
		)
		if (report.failed.length > 0) process.exitCode = 1
	} finally {
		await app.close()
	}
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error)
	process.exit(1)
})
