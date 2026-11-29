#!/usr/bin/env node
import { Command } from "commander"

import { ApiClient } from "./api-client"
import {
	type CommandContext,
	dismissWarning,
	feesChange,
	inspectRegistration,
	login,
	logout,
	readiness,
	restoreWarning,
	seasonRollForward,
	whoami,
} from "./commands"
import { loadConfig } from "./config"
import { CredentialStore } from "./credentials"
import { CliError } from "./errors"
import {
	libraryAddVersion,
	libraryCreateFolder,
	libraryDeleteFiles,
	libraryFile,
	libraryFolders,
	libraryList,
	libraryMoveFiles,
	librarySearch,
	librarySetTags,
	libraryTagFiles,
	libraryTags,
	libraryText,
	libraryUpdateFile,
	libraryUpdateFolder,
	libraryUpload,
	libraryUrl,
} from "./library"
import { ask } from "./prompt"

/** Commands print JSON on stdout; failures print { error } on stderr and exit 1. */
function run(action: (ctx: CommandContext) => Promise<unknown>) {
	return async () => {
		const config = loadConfig()
		const credentials = new CredentialStore(config.credentialsPath)
		const ctx: CommandContext = {
			config,
			credentials,
			api: new ApiClient(config, credentials),
			ask,
		}
		try {
			process.stdout.write(`${JSON.stringify(await action(ctx), null, 2)}\n`)
		} catch (error) {
			const status = error instanceof CliError ? error.status : undefined
			const message = error instanceof Error ? error.message : String(error)
			process.stderr.write(`${JSON.stringify({ error: { message, status } }, null, 2)}\n`)
			process.exitCode = 1
		}
	}
}

const program = new Command()
	.name("bhmc")
	.description(
		"BHMC admin CLI. Connects to BHMC_API_URL (default http://localhost:3333) as the logged-in operator.",
	)

program
	.command("login")
	.description("Log in with your admin account and store the token for this API URL")
	.option("--email <email>", "account email (prompted if omitted)")
	.action((options: { email?: string }) => run((ctx) => login(ctx, options))())

program
	.command("logout")
	.description("Revoke and forget the stored token for this API URL")
	.action(run(logout))

program
	.command("whoami")
	.description("Show the logged-in user and their admin roles")
	.action(run(whoami))

const readinessCommand = program
	.command("readiness")
	.description("Ready to Open Registration: findings for one event, or a summary of a season")
	.option("--event <id>", "one event, with its findings")
	.option("--season <year>", "every event of a season, summarized")
	.action((options: { event?: string; season?: string }) => run((ctx) => readiness(ctx, options))())

readinessCommand
	.command("dismiss <eventId> <code> [subject]")
	.description("Accept a readiness warning for an event (dry run unless --apply)")
	.option("--apply", "make the change")
	.action(
		(eventId: string, code: string, subject: string | undefined, options: { apply?: boolean }) =>
			run((ctx) => dismissWarning(ctx, { eventId, code, subject, apply: options.apply }))(),
	)

readinessCommand
	.command("restore <eventId> <code> [subject]")
	.description("Bring back a dismissed readiness warning (dry run unless --apply)")
	.option("--apply", "make the change")
	.action(
		(eventId: string, code: string, subject: string | undefined, options: { apply?: boolean }) =>
			run((ctx) => restoreWarning(ctx, { eventId, code, subject, apply: options.apply }))(),
	)

const collect = (value: string, previous: string[]) => [...previous, value]

program
	.command("season")
	.description("Season-wide operations")
	.command("roll-forward")
	.description(
		"Create a season's events from another season's, 364 days later (dry run unless --apply)",
	)
	.requiredOption("--from <year>", "the season to copy")
	.option("--to <year>", "the season to create (default: the next one)")
	.option(
		"--drop <ids>",
		"source event ids to leave out, comma-separated (repeatable)",
		collect,
		[],
	)
	.option("--date <id=YYYY-MM-DD>", "a different date for a source event (repeatable)", collect, [])
	.option("--name <id=name>", "a different name for a source event (repeatable)", collect, [])
	.option("--apply", "create the events (all or none)")
	.action(
		(options: {
			from: string
			to?: string
			drop: string[]
			date: string[]
			name: string[]
			apply?: boolean
		}) => run((ctx) => seasonRollForward(ctx, options))(),
	)

program
	.command("fees")
	.description("Fee operations")
	.command("change")
	.description(
		"Change every amount of one fee type from an old amount to a new one across a season (dry run unless --apply)",
	)
	.requiredOption("--season <year>", "the season to change")
	.requiredOption("--fee-type <id|name>", 'the fee type, by id or name (e.g. "Cart Fee")')
	.requiredOption("--from <amount>", "the old amount")
	.requiredOption("--to <amount>", "the new amount")
	.option("--event-type <code>", "only events of this type (N weeknight, W weekend major, ...)")
	.option(
		"--apply",
		"make the change (events with registrations or open registration are left unchanged)",
	)
	.action(
		(options: {
			season: string
			feeType: string
			from: string
			to: string
			eventType?: string
			apply?: boolean
		}) => run((ctx) => feesChange(ctx, options))(),
	)

program
	.command("inspect")
	.description("Diagnostics")
	.command("registration [id]")
	.description(
		"One registration of an event with its slots, fees, payments, live Stripe check, and change log; without an id, the event's registrations",
	)
	.requiredOption("--event <id>", "the event")
	.option("--player <text>", "only registrations of players matching a name, GHIN, or email")
	.action((id: string | undefined, options: { event: string; player?: string }) =>
		run((ctx) => inspectRegistration(ctx, { id, ...options }))(),
	)

const library = program
	.command("library")
	.description('The board\'s document library. Folders are ids, or "root" for the top level')

library
	.command("folders")
	.description("Every folder you can see, and whether you are a document admin")
	.action(run(libraryFolders))

library
	.command("ls [folderId]")
	.description("A folder's subfolders and files (default: root)")
	.action((folderId: string | undefined) => run((ctx) => libraryList(ctx, folderId))())

library
	.command("file <id>")
	.description("A file's path, tags, and versions")
	.action((id: string) => run((ctx) => libraryFile(ctx, id))())

library
	.command("text <id>")
	.description("The text extracted from a file's current version, 50,000 characters at a time")
	.option("--offset <n>", "the character to start from")
	.action((id: string, options: { offset?: string }) =>
		run((ctx) => libraryText(ctx, id, options))(),
	)

library
	.command("search [words]")
	.description("Files whose name or text matches, optionally only those with a tag")
	.option("--tag <name>", "only files with this tag")
	.action((words: string | undefined, options: { tag?: string }) =>
		run((ctx) => librarySearch(ctx, words, options))(),
	)

library
	.command("url <id>")
	.description("A 5-minute download link (default: the current version)")
	.option("--version <n>", "an earlier version")
	.action((id: string, options: { version?: string }) =>
		run((ctx) => libraryUrl(ctx, id, options))(),
	)

library.command("tags").description("Tags, with how many files carry each").action(run(libraryTags))

library
	.command("tag <id> [names...]")
	.description("Replace a file's tags; no names removes them all (dry run unless --apply)")
	.option("--apply", "make the change")
	.action((id: string, names: string[], options: { apply?: boolean }) =>
		run((ctx) => librarySetTags(ctx, id, names, options))(),
	)

library
	.command("file-update <id>")
	.description("Rename or move a file; document admins (dry run unless --apply)")
	.option("--name <name>", "the new name, with the same extension")
	.option("--folder <id|root>", "the folder to move it to")
	.option("--apply", "make the change")
	.action((id: string, options: { name?: string; folder?: string; apply?: boolean }) =>
		run((ctx) => libraryUpdateFile(ctx, id, options))(),
	)

library
	.command("move <ids...>")
	.description("Move files into one folder, all or none; document admins (dry run unless --apply)")
	.option("--folder <id|root>", "the folder to move them to")
	.option("--apply", "make the change")
	.action((ids: string[], options: { folder?: string; apply?: boolean }) =>
		run((ctx) => libraryMoveFiles(ctx, ids, options))(),
	)

library
	.command("delete <ids...>")
	.description("Move files to Trash, all or none; document admins (dry run unless --apply)")
	.option("--apply", "make the change")
	.action((ids: string[], options: { apply?: boolean }) =>
		run((ctx) => libraryDeleteFiles(ctx, ids, options))(),
	)

library
	.command("tag-files <ids...>")
	.description(
		"Add and remove tags on files, keeping their other tags, all or none (dry run unless --apply)",
	)
	.option("--add <names...>", "tags to add")
	.option("--remove <names...>", "tags to remove")
	.option("--apply", "make the change")
	.action((ids: string[], options: { add?: string[]; remove?: string[]; apply?: boolean }) =>
		run((ctx) => libraryTagFiles(ctx, ids, options))(),
	)

library
	.command("mkdir <name>")
	.description("Create a folder; document admins (dry run unless --apply)")
	.option("--parent <id|root>", "the folder to create it in (default: root)")
	.option("--apply", "create it")
	.action((name: string, options: { parent?: string; apply?: boolean }) =>
		run((ctx) => libraryCreateFolder(ctx, name, options))(),
	)

library
	.command("folder-update <id>")
	.description(
		"Rename or move a folder with its contents; document admins (dry run unless --apply)",
	)
	.option("--name <name>", "the new name")
	.option("--parent <id|root>", "the folder to move it into")
	.option("--apply", "make the change")
	.action((id: string, options: { name?: string; parent?: string; apply?: boolean }) =>
		run((ctx) => libraryUpdateFolder(ctx, id, options))(),
	)

library
	.command("upload <path>")
	.description("Upload a file under its own name (dry run unless --apply)")
	.option("--folder <id|root>", "the folder to upload into (default: root)")
	.option(
		"--on-conflict <choice>",
		"when the name is taken: version (add a new version) or keep-both (save a (2) copy)",
	)
	.option("--apply", "upload it")
	.action((path: string, options: { folder?: string; onConflict?: string; apply?: boolean }) =>
		run((ctx) => libraryUpload(ctx, path, options))(),
	)

library
	.command("add-version <id> <path>")
	.description("Upload a file as the next version of a library file (dry run unless --apply)")
	.option("--apply", "upload it")
	.action((id: string, path: string, options: { apply?: boolean }) =>
		run((ctx) => libraryAddVersion(ctx, id, path, options))(),
	)

void program.parseAsync()
