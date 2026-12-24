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
import {
	eventPlayersList,
	groupDrop,
	groupMove,
	groupNotes,
	groupReplace,
	groupShow,
	openSpots,
	swapPlayers,
} from "./event-players"
import {
	champions,
	closeEvent,
	closeoutStatus,
	eventPoints,
	eventResults,
	ggImport,
	IMPORTS,
	lowScores,
	resultsPdf,
} from "./closeout"
import { documentsPost, ggRoster, ggRun, ggSyncEvent, ggTeesheet, prepStatus } from "./preparation"
import { directPaymentsAdd, directPaymentsList, directPaymentsVoid } from "./direct-payments"
import { payoutsList, payoutsSettle, payoutsShow, payoutsSnooze } from "./payouts"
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
import {
	clubDocumentsList,
	clubDocumentsUpdate,
	contactMessagesList,
	contactMessagesShow,
	clubDocumentsSet,
	documentsDelete,
	documentsList,
	documentsUpdate,
	documentsUpload,
	pageContentList,
	pageContentShow,
	pageContentUpdate,
	photosList,
	tagsDelete,
	tagsList,
	tagsRename,
} from "./content"
import {
	acesAdd,
	acesDelete,
	acesList,
	acesUpdate,
	boardAdd,
	boardList,
	boardRemove,
	boardUpdate,
	damCupAdd,
	damCupDelete,
	damCupList,
	damCupUpdate,
	feeTypesAdd,
	feeTypesDelete,
	feeTypesList,
	feeTypesUpdate,
	playersFind,
	policiesAdd,
	policiesDelete,
	policiesList,
	policiesShow,
	policiesUpdate,
} from "./records"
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
	.option("--search <words>", "only registrations of players matching a name, GHIN, or email")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((id: string | undefined, options: { event: string } & ListOpts) =>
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

/** Commander turns --page-size into pageSize. */
type ListOpts = { search?: string; page?: string; pageSize?: string }

const documents = program
	.command("documents")
	.description("Documents: results, tee times, flights, club documents")

documents
	.command("post <eventId> <paths...>")
	.description(
		"Post an event's Golf Genius reports (tee sheet, flights) from files or a folder of PDFs: filed in the document library and published (dry run unless --apply)",
	)
	.option("--apply", "post them")
	.action((eventId: string, paths: string[], options: { apply?: boolean }) =>
		run((ctx) => documentsPost(ctx, eventId, paths, options))(),
	)

documents
	.command("list")
	.description("Documents, newest first")
	.option("--event <id>", "only this event's")
	.option("--season <year>", "only this season's")
	.option("--type <code>", "only this type (R, T, L, P, D, M, F, S, O, Z)")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts & { event?: string; season?: string; type?: string }) =>
		run((ctx) => documentsList(ctx, options))(),
	)

documents
	.command("upload <path>")
	.description("Upload a document (dry run unless --apply)")
	.option("--type <code>", "document type (R, T, L, P, D, M, F, S, O, Z)")
	.option("--season <year>", "the season it belongs to")
	.option("--event <id>", "the event it belongs to")
	.option("--title <title>", "default: the file name")
	.option("--apply", "upload it")
	.action(
		(
			path: string,
			options: { type?: string; season?: string; event?: string; title?: string; apply?: boolean },
		) => run((ctx) => documentsUpload(ctx, path, options))(),
	)

documents
	.command("update <id>")
	.description("Change a document's details; its file stays (dry run unless --apply)")
	.option("--title <title>", "the new title")
	.option("--type <code>", "the new type")
	.option("--season <year>", "the new season")
	.option("--event <id|none>", "the event it belongs to, or none")
	.option("--apply", "make the change")
	.action(
		(
			id: string,
			options: { title?: string; type?: string; season?: string; event?: string; apply?: boolean },
		) => run((ctx) => documentsUpdate(ctx, id, options))(),
	)

documents
	.command("delete <id>")
	.description("Delete a document no club document or announcement uses (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => documentsDelete(ctx, id, options))(),
	)

const clubDocuments = program
	.command("club-documents")
	.description("The fixed club document spots on the public site")

clubDocuments
	.command("list")
	.description("Each code and the document filling it")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => clubDocumentsList(ctx, options))())

clubDocuments
	.command("set <code> <documentId>")
	.description("Point a code at a document, filling or replacing it (dry run unless --apply)")
	.option("--apply", "make the change")
	.action((code: string, documentId: string, options: { apply?: boolean }) =>
		run((ctx) => clubDocumentsSet(ctx, code, documentId, options))(),
	)

clubDocuments
	.command("update <code>")
	.description("Rename a code or change its location (dry run unless --apply)")
	.option("--name <name>", "the display name")
	.option("--location <location>", "where it appears")
	.option("--apply", "make the change")
	.action((code: string, options: { name?: string; location?: string; apply?: boolean }) =>
		run((ctx) => clubDocumentsUpdate(ctx, code, options))(),
	)

const pageContent = program
	.command("page-content")
	.description("The titled text blocks on public pages")

pageContent
	.command("list")
	.description("Page content by key, with its markdown")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => pageContentList(ctx, options))())

pageContent
	.command("show <id>")
	.description("One page content")
	.action((id: string) => run((ctx) => pageContentShow(ctx, id))())

pageContent
	.command("update <id>")
	.description("Change the title or text; only the options given change (dry run unless --apply)")
	.option("--title <title>", 'the title ("" for no heading)')
	.option("--file <path>", "a markdown file with the new text")
	.option("--apply", "make the change")
	.action((id: string, options: { title?: string; file?: string; apply?: boolean }) =>
		run((ctx) => pageContentUpdate(ctx, id, options))(),
	)

const contactMessages = program
	.command("contact-messages")
	.description("Messages sent from the public contact page")

contactMessages
	.command("list")
	.description("Messages, newest first")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => contactMessagesList(ctx, options))())

contactMessages
	.command("show <id>")
	.description("One message")
	.action((id: string) => run((ctx) => contactMessagesShow(ctx, id))())

const photos = program.command("photos").description("Club photos")

photos
	.command("list")
	.description("Photos, newest first")
	.option("--season <year>", "only this season's")
	.option("--tag <name>", "only photos with this tag")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts & { season?: string; tag?: string }) =>
		run((ctx) => photosList(ctx, options))(),
	)

const tags = program.command("tags").description("Photo tags")

tags
	.command("list")
	.description("Tags, with how many photos, documents, and events use each")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => tagsList(ctx, options))())

tags
	.command("rename <id> <name>")
	.description("Rename a tag (dry run unless --apply)")
	.option("--apply", "make the change")
	.action((id: string, name: string, options: { apply?: boolean }) =>
		run((ctx) => tagsRename(ctx, id, name, options))(),
	)

tags
	.command("delete <id>")
	.description("Delete an unused tag (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => tagsDelete(ctx, id, options))(),
	)

program
	.command("players")
	.description("Players, for the ids the record commands take")
	.command("find <text>")
	.description("Players matching a name, GHIN, or email (at least 3 characters)")
	.action((text: string) => run((ctx) => playersFind(ctx, text))())

type AceOpts = { season?: string; hole?: string; player?: string; date?: string; apply?: boolean }
const aces = program.command("aces").description("Holes in one")

aces
	.command("list")
	.description("Aces, newest first")
	.option("--season <year>", "only this season's")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts & { season?: string }) => run((ctx) => acesList(ctx, options))())

aces
	.command("add")
	.description("Record an ace (dry run unless --apply)")
	.option("--season <year>", "the season")
	.option("--hole <name>", 'the hole, e.g. "East 7"')
	.option("--player <id>", "the player (see players find)")
	.option("--date <YYYY-MM-DD>", "the date of the shot")
	.option("--apply", "add it")
	.action((options: AceOpts) => run((ctx) => acesAdd(ctx, options))())

aces
	.command("update <id>")
	.description("Change an ace; only the options given change (dry run unless --apply)")
	.option("--season <year>", "the season")
	.option("--hole <name>", "the hole")
	.option("--player <id>", "the player")
	.option("--date <YYYY-MM-DD|none>", "the date of the shot, or none")
	.option("--apply", "make the change")
	.action((id: string, options: AceOpts) => run((ctx) => acesUpdate(ctx, id, options))())

aces
	.command("delete <id>")
	.description("Delete an ace (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => acesDelete(ctx, id, options))(),
	)

type BoardOpts = { player?: string; role?: string; term?: string; apply?: boolean }
const board = program.command("board").description("Board members, shown on the contact page")

board
	.command("list")
	.description("Board members")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => boardList(ctx, options))())

board
	.command("add")
	.description("Add a board member (dry run unless --apply)")
	.option("--player <id>", "the player (see players find)")
	.option("--role <role>", "e.g. Treasurer")
	.option("--term <year>", "the last season of the term")
	.option("--apply", "add them")
	.action((options: BoardOpts) => run((ctx) => boardAdd(ctx, options))())

board
	.command("update <id>")
	.description("Change a board member; only the options given change (dry run unless --apply)")
	.option("--player <id>", "the player")
	.option("--role <role>", "the role")
	.option("--term <year>", "the last season of the term")
	.option("--apply", "make the change")
	.action((id: string, options: BoardOpts) => run((ctx) => boardUpdate(ctx, id, options))())

board
	.command("remove <id>")
	.description("Remove a board member; the player stays (dry run unless --apply)")
	.option("--apply", "remove them")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => boardRemove(ctx, id, options))(),
	)

type DamCupOpts = { season?: string; good?: string; bad?: string; site?: string; apply?: boolean }
const damCup = program.command("dam-cup").description("Dam Cup results, one per season")

damCup
	.command("list")
	.description("Results, newest first")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => damCupList(ctx, options))())

damCup
	.command("add")
	.description("Record a season's result (dry run unless --apply)")
	.option("--season <year>", "the season")
	.option("--good <points>", "Good Guys points")
	.option("--bad <points>", "Bad Guys points")
	.option("--site <name>", "where it was played")
	.option("--apply", "add it")
	.action((options: DamCupOpts) => run((ctx) => damCupAdd(ctx, options))())

damCup
	.command("update <id>")
	.description("Change a result; only the options given change (dry run unless --apply)")
	.option("--season <year>", "the season")
	.option("--good <points>", "Good Guys points")
	.option("--bad <points>", "Bad Guys points")
	.option("--site <name>", "where it was played")
	.option("--apply", "make the change")
	.action((id: string, options: DamCupOpts) => run((ctx) => damCupUpdate(ctx, id, options))())

damCup
	.command("delete <id>")
	.description("Delete a result (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => damCupDelete(ctx, id, options))(),
	)

type FeeTypeOpts = {
	name?: string
	code?: string
	payout?: string
	restriction?: string
	apply?: boolean
}
const feeTypes = program.command("fee-types").description("The kinds of event fee (Event Admin)")

feeTypes
	.command("list")
	.description("Fee types, with how many event fees use each")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts) => run((ctx) => feeTypesList(ctx, options))())

feeTypes
	.command("add")
	.description("Add a fee type (dry run unless --apply)")
	.option("--name <name>", "the name shown on event pages")
	.option("--code <code>", "up to 3 characters")
	.option("--payout <type>", "Cash, Credit (default), Passthru, or None")
	.option("--restriction <who>", "who can choose it (default None: everyone)")
	.option("--apply", "add it")
	.action((options: FeeTypeOpts) => run((ctx) => feeTypesAdd(ctx, options))())

feeTypes
	.command("update <id>")
	.description("Change a fee type; only the options given change (dry run unless --apply)")
	.option("--name <name>", "the name")
	.option("--code <code>", "the code")
	.option("--payout <type>", "the payout type")
	.option("--restriction <who>", "who can choose it")
	.option("--apply", "make the change")
	.action((id: string, options: FeeTypeOpts) => run((ctx) => feeTypesUpdate(ctx, id, options))())

feeTypes
	.command("delete <id>")
	.description("Delete a fee type no event uses (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => feeTypesDelete(ctx, id, options))(),
	)

type PolicyOpts = { type?: string; title?: string; file?: string; apply?: boolean }
const policies = program.command("policies").description("Policies, local rules, and FAQs")

policies
	.command("list")
	.description("Policies, with their text")
	.option("--type <code>", "only one tab: P, R, S, N, A, or F")
	.option("--search <words>", "only matching ones")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((options: ListOpts & { type?: string }) => run((ctx) => policiesList(ctx, options))())

policies
	.command("show <id>")
	.description("One policy")
	.action((id: string) => run((ctx) => policiesShow(ctx, id))())

policies
	.command("add")
	.description("Add a policy (dry run unless --apply)")
	.option("--type <code>", "the tab: P, R, S, N, A, or F")
	.option("--title <title>", "the title")
	.option("--file <path>", "a markdown file with the text")
	.option("--apply", "add it")
	.action((options: PolicyOpts) => run((ctx) => policiesAdd(ctx, options))())

policies
	.command("update <id>")
	.description("Change a policy; only the options given change (dry run unless --apply)")
	.option("--type <code>", "the tab")
	.option("--title <title>", "the title")
	.option("--file <path>", "a markdown file with the new text")
	.option("--apply", "make the change")
	.action((id: string, options: PolicyOpts) => run((ctx) => policiesUpdate(ctx, id, options))())

policies
	.command("delete <id>")
	.description("Delete a policy (dry run unless --apply)")
	.option("--apply", "delete it")
	.action((id: string, options: { apply?: boolean }) =>
		run((ctx) => policiesDelete(ctx, id, options))(),
	)

program
	.command("prep <eventId>")
	.description("Pre-event preparation: the checklist and Ready to Play findings for an event")
	.option("--live", "also compare Golf Genius's tee sheet with the imported one")
	.action((eventId: string, options: { live?: boolean }) =>
		run((ctx) => prepStatus(ctx, eventId, options))(),
	)

const gg = program
	.command("gg")
	.description("Golf Genius: sync an event, its roster, and its tee sheet; import its results")

gg.command("sync-event <eventId>")
	.description(
		"Link the event to Golf Genius and sync its rounds and tournaments (dry run unless --apply)",
	)
	.option("--apply", "sync it")
	.action((eventId: string, options: { apply?: boolean }) =>
		run((ctx) => ggSyncEvent(ctx, eventId, options))(),
	)

gg.command("roster <eventId>")
	.description(
		"Sync the roster to Golf Genius: the dry run prints the plan and its planId; apply with --apply --plan <planId>",
	)
	.option("--plan <planId>", "the planId from the dry run")
	.option("--apply", "apply that plan")
	.option("--wait", "wait for the job to finish")
	.action((eventId: string, options: { apply?: boolean; plan?: string; wait?: boolean }) =>
		run((ctx) => ggRoster(ctx, eventId, options))(),
	)

gg.command("teesheet <eventId>")
	.description("Import the tee sheet from Golf Genius (dry run unless --apply)")
	.option("--apply", "import it")
	.option("--wait", "wait for the job to finish")
	.action((eventId: string, options: { apply?: boolean; wait?: boolean }) =>
		run((ctx) => ggTeesheet(ctx, eventId, options))(),
	)

gg.command("run <runId>")
	.description("A Golf Genius job's status, progress, and result")
	.option("--wait", "wait for it to finish")
	.action((runId: string, options: { wait?: boolean }) =>
		run((ctx) => ggRun(ctx, runId, options))(),
	)

gg.command("import <eventId> <import>")
	.description(
		`Run a closeout import: ${IMPORTS.join(", ")} (dry run unless --apply). scores, points, and results run as jobs`,
	)
	.option("--apply", "import it")
	.option("--wait", "wait for a job to finish")
	.action((eventId: string, which: string, options: { apply?: boolean; wait?: boolean }) =>
		run((ctx) => ggImport(ctx, eventId, which, options))(),
	)

program
	.command("closeout <eventId>")
	.description("Results and closeout: the imports that apply to an event, then closing it")
	.action((eventId: string) => run((ctx) => closeoutStatus(ctx, eventId))())

program
	.command("close <eventId>")
	.description(
		"Close an event after the challenge period, confirming its pending payouts (dry run unless --apply)",
	)
	.option("--apply", "close it")
	.action((eventId: string, options: { apply?: boolean }) =>
		run((ctx) => closeEvent(ctx, eventId, options))(),
	)

const directPayments = program
	.command("direct-payments")
	.description("Money paid directly for an event (cash, a check, a Venmo), for unusual situations")

directPayments
	.command("list <eventId>")
	.description("The event's direct payments")
	.action((eventId: string) => run((ctx) => directPaymentsList(ctx, eventId))())

directPayments
	.command("add <eventId> <amount>")
	.description("Record a payment; no registration changes (dry run unless --apply)")
	.requiredOption("--method <method>", "Cash, Check, Venmo, or Other")
	.requiredOption("--note <text>", "what it was for, and who has the money")
	.requiredOption("--paid-by <name>", "who paid")
	.option("--apply", "record it")
	.action(
		(
			eventId: string,
			amount: string,
			options: { method: string; note: string; paidBy: string; apply?: boolean },
		) => run((ctx) => directPaymentsAdd(ctx, eventId, amount, options))(),
	)

directPayments
	.command("void <eventId> <entryId>")
	.description("Void a payment recorded by mistake (dry run unless --apply)")
	.requiredOption("--reason <text>", "why")
	.option("--apply", "void it")
	.action((eventId: string, entryId: string, options: { reason: string; apply?: boolean }) =>
		run((ctx) => directPaymentsVoid(ctx, eventId, entryId, options))(),
	)

const payouts = program
	.command("payouts")
	.description("Event payouts: pro shop credit and cash skins")

payouts
	.command("list")
	.description("The season's events with payouts, and where each stands")
	.option("--season <year>", "season (default: this year)")
	.action((options: { season?: string }) => run((ctx) => payoutsList(ctx, options))())

payouts
	.command("show <eventId>")
	.description("One event's payouts, by player")
	.action((eventId: string) => run((ctx) => payoutsShow(ctx, eventId))())

payouts
	.command("settle <eventId> <credit|cash>")
	.description(
		"Mark credit payouts Posted or cash payouts Delivered, emailing the players paid (dry run unless --apply)",
	)
	.option("--no-email", "don't email the players (superusers only, for old payouts)")
	.option("--apply", "mark them")
	.action((eventId: string, kind: string, options: { apply?: boolean; email?: boolean }) =>
		run((ctx) => payoutsSettle(ctx, eventId, kind, options))(),
	)

payouts
	.command("snooze <eventId> <credit|cash>")
	.description("Put off the reminder emails about an event's payouts (dry run unless --apply)")
	.option("--days <n>", "days until reminders start again", "7")
	.option("--apply", "put them off")
	.action((eventId: string, kind: string, options: { days: string; apply?: boolean }) =>
		run((ctx) => payoutsSnooze(ctx, eventId, kind, options))(),
	)

program
	.command("results-pdf <eventId>")
	.description(
		"Make the results PDF (weeknights): --out saves it to look at; --apply posts it on the event page",
	)
	.option("--out <file>", "save the PDF here")
	.option("--apply", "post it")
	.action((eventId: string, options: { out?: string; apply?: boolean }) =>
		run((ctx) => resultsPdf(ctx, eventId, options))(),
	)

program
	.command("results <eventId>")
	.description("An event's imported results, a section per tournament")
	.action((eventId: string) => run((ctx) => eventResults(ctx, eventId))())

program
	.command("points <eventId>")
	.description("The season points an event awarded")
	.action((eventId: string) => run((ctx) => eventPoints(ctx, eventId))())

program
	.command("low-scores <season>")
	.description("A season's low scores on each course, gross and net")
	.action((season: string) => run((ctx) => lowScores(ctx, season))())

program
	.command("champions")
	.description("Champions for a season, an event, or both")
	.option("--season <season>", "the season")
	.option("--event <eventId>", "the event")
	.action((options: { season?: string; event?: string }) => run((ctx) => champions(ctx, options))())

// Event player management: an event's players and groups, and changes to them.

program
	.command("event-players <eventId>")
	.description("An event's players by name, with their group, slot, start, and what they've paid")
	.option("--search <words>", "only players matching a name, email, or GHIN")
	.option("--page <n>", "the page, from 1")
	.option("--page-size <n>", "25 (default), 50, or 100")
	.action((eventId: string, options: ListOpts) =>
		run((ctx) => eventPlayersList(ctx, eventId, options))(),
	)

program
	.command("open-spots <eventId>")
	.description("The starts on a course with room for a number of players")
	.option("--course <id>", "the course")
	.option("--players <n>", "how many players need room")
	.action((eventId: string, options: { course?: string; players?: string }) =>
		run((ctx) => openSpots(ctx, eventId, options))(),
	)

const group = program.command("group").description("One group (registration) of an event")

group
	.command("show <eventId> <groupId>")
	.description("A group's start, notes, and slots with their players and fees")
	.action((eventId: string, groupId: string) => run((ctx) => groupShow(ctx, eventId, groupId))())

group
	.command("drop <eventId> <groupId>")
	.description(
		"Drop players from the group, refunding the given Stripe fees first (dry run unless --apply)",
	)
	.option("--slots <ids>", "the players' slot ids, comma-separated")
	.option("--refund <feeIds>", "fees to refund through Stripe, comma-separated")
	.option("--apply", "drop them")
	.action(
		(
			eventId: string,
			groupId: string,
			options: { slots?: string; refund?: string; apply?: boolean },
		) => run((ctx) => groupDrop(ctx, eventId, groupId, options))(),
	)

group
	.command("move <eventId> <groupId>")
	.description("Move players to another start with room for them (dry run unless --apply)")
	.option("--slots <ids>", "the players' slot ids, comma-separated")
	.option("--hole <id>", "the start's hole id (see open-spots)")
	.option("--order <n>", "the start's order (see open-spots)")
	.option("--apply", "move them")
	.action(
		(
			eventId: string,
			groupId: string,
			options: { slots?: string; hole?: string; order?: string; apply?: boolean },
		) => run((ctx) => groupMove(ctx, eventId, groupId, options))(),
	)

group
	.command("replace <eventId> <groupId>")
	.description("Put another player in a slot of the group (dry run unless --apply)")
	.option("--slot <id>", "the slot")
	.option("--player <id>", "the replacement (see players find)")
	.option("--apply", "replace")
	.action(
		(
			eventId: string,
			groupId: string,
			options: { slot?: string; player?: string; apply?: boolean },
		) => run((ctx) => groupReplace(ctx, eventId, groupId, options))(),
	)

group
	.command("notes <eventId> <groupId>")
	.description("Set or clear the group's notes (dry run unless --apply)")
	.option("--text <notes>", "the notes")
	.option("--clear", "clear them")
	.option("--apply", "save")
	.action(
		(
			eventId: string,
			groupId: string,
			options: { text?: string; clear?: boolean; apply?: boolean },
		) => run((ctx) => groupNotes(ctx, eventId, groupId, options))(),
	)

program
	.command("swap <eventId> <slotA> <slotB>")
	.description("Swap the players of two slots in different groups (dry run unless --apply)")
	.option("--apply", "swap them")
	.action((eventId: string, slotA: string, slotB: string, options: { apply?: boolean }) =>
		run((ctx) => swapPlayers(ctx, eventId, slotA, slotB, options))(),
	)

void program.parseAsync()
