/**
 * Imports a local directory tree into the Document Library.
 *
 *   pnpm --filter api library:import -- --source <dir> --into "<Folder>" --actor <email> [--dry-run]
 *
 * Uses the API's .env (DATABASE_URL and the LIBRARY_* bucket settings). See
 * docs/document-library-plan.md, "Import".
 */
import * as dotenv from "dotenv"
import * as path from "node:path"

const envFile = process.env.NODE_ENV === "development" ? ".env.development" : ".env"
dotenv.config({ path: path.resolve(__dirname, "..", "..", "..", envFile) })

import { Module } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"

import { AuditModule } from "../../audit"
import { LibraryImporter } from "../library-import"
import { LibraryModule } from "../library.module"

@Module({ imports: [AuditModule, LibraryModule] })
class LibraryImportModule {}

function parseArgs(argv: string[]) {
	const args = new Map<string, string | true>()
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (!arg.startsWith("--") || arg === "--") continue
		const next = argv[i + 1]
		if (next !== undefined && !next.startsWith("--")) {
			args.set(arg.slice(2), next)
			i++
		} else {
			args.set(arg.slice(2), true)
		}
	}
	const value = (name: string) => {
		const v = args.get(name)
		if (typeof v !== "string") throw new Error(`--${name} is required`)
		return v
	}
	return {
		source: path.resolve(value("source")),
		into: value("into"),
		actor: value("actor"),
		dryRun: args.get("dry-run") === true,
	}
}

async function main() {
	const options = parseArgs(process.argv.slice(2))
	const app = await NestFactory.createApplicationContext(LibraryImportModule, {
		logger: ["error", "warn"],
	})
	try {
		const report = await app.get(LibraryImporter).run({ ...options, log: console.log })
		const verb = options.dryRun ? "Would create" : "Created"
		console.log(
			`\n${verb} ${report.folders.length} folders and ${options.dryRun ? "import" : "imported"} ` +
				`${report.files.length} files. Skipped ${report.skipped.length}.`,
		)
	} finally {
		await app.close()
	}
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error)
	process.exit(1)
})
