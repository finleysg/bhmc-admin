import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ApiClient } from "../api-client"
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
} from "../commands"
import type { CliConfig } from "../config"
import { CredentialStore } from "../credentials"
import {
	libraryCreateFolder,
	libraryDeleteFiles,
	libraryMoveFiles,
	librarySearch,
	librarySetTags,
	libraryTagFiles,
	libraryText,
	libraryUpload,
} from "../library"
import {
	clubDocumentsSet,
	clubDocumentsUpdate,
	contactMessagesList,
	documentsUpdate,
	documentsUpload,
	pageContentUpdate,
	tagsDelete,
} from "../content"
import {
	acesAdd,
	acesList,
	acesUpdate,
	damCupAdd,
	feeTypesUpdate,
	playersFind,
	policiesAdd,
	policiesUpdate,
} from "../records"

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

/** Django's login response: the token arrives only as the httponly access_token cookie. */
const loggedIn = (token: string | null) =>
	Promise.resolve(
		new Response(JSON.stringify({}), {
			status: 200,
			headers: token
				? { "Set-Cookie": `access_token=${token}; HttpOnly; Path=/; SameSite=Lax` }
				: {},
		}),
	)

const me = {
	id: 1,
	email: "ops@example.com",
	name: "Ops Person",
	isSuperuser: false,
	roles: ["event-admin"],
}

describe("CLI commands", () => {
	let dir: string
	let ctx: CommandContext
	let fetchMock: jest.Mock

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), "bhmc-cli-"))
		const config: CliConfig = {
			apiUrl: "http://api.test",
			djangoUrl: "http://django.test",
			credentialsPath: join(dir, "credentials.json"),
		}
		const credentials = new CredentialStore(config.credentialsPath)
		ctx = {
			config,
			credentials,
			api: new ApiClient(config, credentials),
			ask: jest.fn((question: string) =>
				Promise.resolve(question.startsWith("Email") ? "ops@example.com" : "s3cret"),
			),
		}
		fetchMock = jest.fn()
		global.fetch = fetchMock
	})

	afterEach(async () => {
		await rm(dir, { recursive: true, force: true })
	})

	describe("login", () => {
		it("logs in with Django, stores the token, and confirms it against the API", async () => {
			fetchMock.mockReturnValueOnce(loggedIn("tok-1")).mockReturnValueOnce(respond(200, me))

			const result = await login(ctx, {})

			expect(fetchMock).toHaveBeenNthCalledWith(
				1,
				"http://django.test/auth/token/login/",
				expect.objectContaining({
					method: "POST",
					body: JSON.stringify({ email: "ops@example.com", password: "s3cret" }),
				}),
			)
			expect(ctx.ask).toHaveBeenCalledWith("Password: ", { hidden: true })
			expect(await ctx.credentials.get("http://api.test")).toEqual({
				token: "tok-1",
				email: "ops@example.com",
			})
			expect(result).toEqual({ loggedIn: true, apiUrl: "http://api.test", user: me })
		})

		it("uses --email instead of asking for it", async () => {
			fetchMock.mockReturnValueOnce(loggedIn("tok-1")).mockReturnValueOnce(respond(200, me))

			await login(ctx, { email: "given@example.com" })

			expect(ctx.ask).toHaveBeenCalledTimes(1)
			expect(fetchMock.mock.calls[0]![1].body).toContain("given@example.com")
		})

		it("stores nothing when Django sends no token", async () => {
			fetchMock.mockReturnValueOnce(loggedIn(null))

			await expect(login(ctx, {})).rejects.toThrow("no access_token cookie")
			expect(await ctx.credentials.get("http://api.test")).toBeUndefined()
		})

		it("reports Django's message for bad credentials and stores nothing", async () => {
			fetchMock.mockReturnValueOnce(
				respond(400, { non_field_errors: ["Unable to log in with provided credentials."] }),
			)

			await expect(login(ctx, {})).rejects.toThrow("Unable to log in with provided credentials.")
			expect(await ctx.credentials.get("http://api.test")).toBeUndefined()
		})
	})

	describe("whoami", () => {
		it("calls the API as the operator, marked as the CLI", async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
			fetchMock.mockReturnValueOnce(respond(200, me))

			expect(await whoami(ctx)).toEqual({ apiUrl: "http://api.test", user: me })
			expect(fetchMock).toHaveBeenCalledWith(
				"http://api.test/me",
				expect.objectContaining({
					headers: expect.objectContaining({
						Authorization: "Token tok-1",
						"X-Admin-Client": "cli",
					}),
				}),
			)
		})

		it("says to log in when there is no stored token", async () => {
			await expect(whoami(ctx)).rejects.toThrow("Not logged in to http://api.test. Run: bhmc login")
			expect(fetchMock).not.toHaveBeenCalled()
		})

		it("says to log in again when the token is rejected", async () => {
			await ctx.credentials.set("http://api.test", { token: "old", email: "ops@example.com" })
			fetchMock.mockReturnValueOnce(respond(401, { message: "Invalid or expired token" }))

			await expect(whoami(ctx)).rejects.toMatchObject({
				message: "Your login has expired or was revoked. Run: bhmc login",
				status: 401,
			})
		})
	})

	describe("logout", () => {
		it("revokes the token with Django and forgets it", async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
			fetchMock.mockReturnValueOnce(respond(204, null))

			expect(await logout(ctx)).toEqual({ loggedOut: true, apiUrl: "http://api.test" })
			expect(fetchMock).toHaveBeenCalledWith(
				"http://django.test/auth/token/logout/",
				expect.objectContaining({ headers: { Authorization: "Token tok-1" } }),
			)
			expect(await ctx.credentials.get("http://api.test")).toBeUndefined()
		})

		it("succeeds when already logged out", async () => {
			expect(await logout(ctx)).toEqual({ loggedOut: true, apiUrl: "http://api.test" })
			expect(fetchMock).not.toHaveBeenCalled()
		})
	})

	describe("readiness", () => {
		const warning = {
			code: "fee-differs",
			subject: "3",
			severity: "warning",
			what: "Cart Fee is $14.00",
			dismissed: false,
		}
		const eventReadiness = (dismissed = false) => ({
			eventId: 7,
			applies: true,
			level: dismissed ? "green" : "yellow",
			findings: [{ ...warning, dismissed }],
		})

		beforeEach(async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		})

		const call = (n: number) => fetchMock.mock.calls[n] as [string, RequestInit]

		it("shows one event's findings", async () => {
			fetchMock.mockReturnValueOnce(respond(200, eventReadiness()))
			expect(await readiness(ctx, { event: "7" })).toEqual(eventReadiness())
			expect(call(0)[0]).toBe("http://api.test/events/7/readiness")
		})

		it("summarizes a season", async () => {
			fetchMock.mockReturnValueOnce(respond(200, []))
			await readiness(ctx, { season: "2027" })
			expect(call(0)[0]).toBe("http://api.test/readiness?season=2027")
		})

		it("needs an event or a season", async () => {
			await expect(readiness(ctx, {})).rejects.toThrow("Give --event <id> or --season <year>")
		})

		it("previews a dismissal without changing anything", async () => {
			fetchMock.mockReturnValueOnce(respond(200, eventReadiness()))

			const result = await dismissWarning(ctx, { eventId: "7", code: "fee-differs", subject: "3" })

			expect(result).toEqual({ dryRun: true, wouldDismiss: warning })
			expect(fetchMock).toHaveBeenCalledTimes(1)
		})

		it("dismisses with --apply", async () => {
			fetchMock
				.mockReturnValueOnce(respond(200, eventReadiness()))
				.mockReturnValueOnce(respond(201, eventReadiness(true)))

			const result = await dismissWarning(ctx, {
				eventId: "7",
				code: "fee-differs",
				subject: "3",
				apply: true,
			})

			expect(result).toEqual(eventReadiness(true))
			expect(call(1)[0]).toBe("http://api.test/events/7/readiness/dismissals")
			expect(call(1)[1]).toMatchObject({
				method: "POST",
				body: JSON.stringify({ code: "fee-differs", subject: "3" }),
			})
			expect((call(1)[1].headers as Record<string, string>)["X-Admin-Client"]).toBe("cli")
		})

		it("restores with --apply", async () => {
			fetchMock
				.mockReturnValueOnce(respond(200, eventReadiness(true)))
				.mockReturnValueOnce(respond(200, eventReadiness()))

			await restoreWarning(ctx, { eventId: "7", code: "fee-differs", subject: "3", apply: true })

			expect(call(1)[0]).toBe(
				"http://api.test/events/7/readiness/dismissals?code=fee-differs&subject=3",
			)
			expect(call(1)[1].method).toBe("DELETE")
		})

		it("names the event's warnings when the one asked for is not there", async () => {
			fetchMock.mockReturnValueOnce(respond(200, eventReadiness()))

			await expect(
				dismissWarning(ctx, { eventId: "7", code: "schedule-differs", subject: "startTime" }),
			).rejects.toThrow(
				"Event 7 has no warning schedule-differs startTime. Its warnings: fee-differs 3",
			)
		})
	})

	describe("season roll-forward", () => {
		const proposal = (sourceEventId: number, name: string, startDate: string) => ({
			sourceEventId,
			name,
			startDate,
			issues: [],
		})
		const proposed = {
			fromSeason: 2026,
			toSeason: 2027,
			events: [
				proposal(667, "2027 Season Registration", "2027-01-17"),
				proposal(670, "Individual LG/LN", "2027-03-31"),
				proposal(720, "Payment Testing", "2027-01-16"),
			],
		}
		const call = (n: number) => fetchMock.mock.calls[n] as [string, RequestInit]
		const sent = (n: number) => JSON.parse(call(n)[1].body as string) as unknown

		beforeEach(async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		})

		it("previews the adjusted events into the next season without creating them", async () => {
			fetchMock
				.mockReturnValueOnce(respond(200, proposed))
				.mockReturnValueOnce(respond(200, { ...proposed, events: [] }))

			const result = await seasonRollForward(ctx, {
				from: "2026",
				drop: ["720"],
				date: ["670=2027-04-07"],
				name: ["670=Opener"],
			})

			expect(call(0)[0]).toBe("http://api.test/seasons/roll-forward/preview")
			expect(sent(0)).toEqual({ fromSeason: 2026, toSeason: 2027 })
			expect(call(1)[0]).toBe("http://api.test/seasons/roll-forward/preview")
			expect(sent(1)).toEqual({
				fromSeason: 2026,
				toSeason: 2027,
				events: [
					{ sourceEventId: 667, name: "2027 Season Registration", startDate: "2027-01-17" },
					{ sourceEventId: 670, name: "Opener", startDate: "2027-04-07" },
				],
			})
			expect(result).toMatchObject({ dryRun: true, dropped: [720], refused: 0 })
		})

		it("creates the events with --apply", async () => {
			fetchMock
				.mockReturnValueOnce(respond(200, proposed))
				.mockReturnValueOnce(respond(201, { created: [] }))

			await seasonRollForward(ctx, { from: "2026", to: "2027", drop: ["720,667"], apply: true })

			expect(call(1)[0]).toBe("http://api.test/seasons/roll-forward")
			expect(sent(1)).toEqual({
				fromSeason: 2026,
				toSeason: 2027,
				events: [{ sourceEventId: 670, name: "Individual LG/LN", startDate: "2027-03-31" }],
			})
		})

		it("refuses an event that is not in the source season", async () => {
			fetchMock.mockReturnValueOnce(respond(200, proposed))

			await expect(seasonRollForward(ctx, { from: "2026", drop: ["999"] })).rejects.toThrow(
				"Event 999 is not an event of the 2026 season",
			)
		})
	})

	describe("fees change", () => {
		const call = (n: number) => fetchMock.mock.calls[n] as [string, RequestInit]
		const sent = (n: number) => JSON.parse(call(n)[1].body as string) as unknown
		const change = { feeTypeName: "Cart Fee", applied: false, events: [] }

		beforeEach(async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		})

		it("previews the change, finding the fee type by name", async () => {
			fetchMock
				.mockReturnValueOnce(respond(200, [{ id: 9, name: "Cart Fee" }]))
				.mockReturnValueOnce(respond(200, change))

			const result = await feesChange(ctx, {
				season: "2027",
				feeType: "cart fee",
				from: "$14",
				to: "15",
				eventType: "n",
			})

			expect(call(0)[0]).toBe("http://api.test/fee-types/choices")
			expect(call(1)[0]).toBe("http://api.test/seasons/fee-change/preview")
			expect(sent(1)).toEqual({
				season: 2027,
				feeTypeId: 9,
				fromAmount: 14,
				toAmount: 15,
				eventType: "N",
			})
			expect(result).toMatchObject({ dryRun: true, feeTypeName: "Cart Fee" })
		})

		it("applies with --apply, taking a fee type id as given", async () => {
			fetchMock.mockReturnValueOnce(respond(200, { ...change, applied: true }))

			await feesChange(ctx, { season: "2027", feeType: "9", from: "14", to: "15", apply: true })

			expect(call(0)[0]).toBe("http://api.test/seasons/fee-change")
			expect(sent(0)).toMatchObject({ feeTypeId: 9, eventType: null })
		})

		it("names the fee types when the one given is unknown", async () => {
			fetchMock.mockReturnValueOnce(respond(200, [{ id: 9, name: "Cart Fee" }]))

			await expect(
				feesChange(ctx, { season: "2027", feeType: "Carts", from: "14", to: "15" }),
			).rejects.toThrow('No fee type named "Carts". Fee types: Cart Fee')
		})
	})

	describe("inspectRegistration", () => {
		beforeEach(async () => {
			await ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		})

		it("inspects one registration of the event", async () => {
			fetchMock.mockReturnValueOnce(respond(200, { id: 51 }))

			expect(await inspectRegistration(ctx, { event: "742", id: "51" })).toEqual({ id: 51 })
			expect(fetchMock.mock.calls[0]![0]).toBe(
				"http://api.test/registration-inspector/events/742/registrations/51",
			)
		})

		it("lists the event's registrations, or a player's, a page at a time", async () => {
			fetchMock.mockReturnValue(respond(200, { items: [], total: 0, page: 1, pageSize: 25 }))

			await inspectRegistration(ctx, { event: "742" })
			await inspectRegistration(ctx, { event: "742", search: "Smith", page: "2" })
			expect(fetchMock.mock.calls[0]![0]).toBe(
				"http://api.test/registration-inspector/events/742/registrations",
			)
			expect(fetchMock.mock.calls[1]![0]).toBe(
				"http://api.test/registration-inspector/events/742/registrations?q=Smith&page=2",
			)
		})

		it("refuses a bad event or registration id", async () => {
			await expect(inspectRegistration(ctx, { event: "x" })).rejects.toThrow("Not an event id")
			await expect(inspectRegistration(ctx, { event: "742", id: "abc" })).rejects.toThrow(
				"Not a registration id",
			)
			expect(fetchMock).not.toHaveBeenCalled()
		})
	})

	describe("library", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		const writes = () =>
			fetchMock.mock.calls.filter(([, init]: [string, RequestInit]) => init.method !== "GET")

		it("reads a file's text from an offset, and refuses an empty search", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, { text: "x" }))
			await libraryText(ctx, "5", { offset: "50000" })
			expect(fetchMock.mock.calls[0]![0]).toBe("http://api.test/library/files/5/text?offset=50000")
			expect(() => librarySearch(ctx, " ", {})).toThrow("Give search words, --tag, or both")
		})

		it("previews tags without writing, and replaces them with --apply", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, { id: 5, name: "Minutes.pdf", tags: [{ id: 1, name: "minutes" }] }),
			)
			expect(await librarySetTags(ctx, "5", ["2026"], {})).toEqual({
				dryRun: true,
				file: { id: 5, name: "Minutes.pdf" },
				before: ["minutes"],
				after: ["2026"],
			})
			expect(writes()).toEqual([])

			fetchMock.mockReturnValueOnce(respond(200, []))
			await librarySetTags(ctx, "5", ["2026"], { apply: true })
			expect(fetchMock).toHaveBeenLastCalledWith(
				"http://api.test/library/files/5/tags",
				expect.objectContaining({ method: "PUT", body: JSON.stringify({ names: ["2026"] }) }),
			)
		})

		it("sends bulk changes as the API's dry run unless --apply", async () => {
			await signIn()
			const sentBody = () =>
				JSON.parse((fetchMock.mock.lastCall as [string, RequestInit])[1].body as string) as unknown
			fetchMock.mockReturnValue(respond(200, { dryRun: true, count: 0, changes: [] }))

			await libraryMoveFiles(ctx, ["5", "6"], { folder: "root" })
			expect(fetchMock.mock.lastCall![0]).toBe("http://api.test/library/files/bulk-move")
			expect(sentBody()).toEqual({ fileIds: [5, 6], folderId: null, dryRun: true })

			await libraryDeleteFiles(ctx, ["5"], { apply: true })
			expect(fetchMock.mock.lastCall![0]).toBe("http://api.test/library/files/bulk-delete")
			expect(sentBody()).toEqual({ fileIds: [5], dryRun: false })

			await libraryTagFiles(ctx, ["5"], { add: ["2026"] })
			expect(sentBody()).toEqual({ fileIds: [5], add: ["2026"], remove: [], dryRun: true })
		})

		it("refuses bulk changes missing a folder, tags, or valid file ids", () => {
			expect(() => libraryMoveFiles(ctx, ["5"], {})).toThrow("Give --folder")
			expect(() => libraryTagFiles(ctx, ["5"], {})).toThrow("Give --add, --remove, or both")
			expect(() => libraryDeleteFiles(ctx, ["5", "x"], {})).toThrow("Not a file id: x")
			expect(fetchMock).not.toHaveBeenCalled()
		})

		it("refuses a folder change to a Board member who isn't a document admin", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, { folders: [], isDocumentAdmin: false }))
			await expect(libraryCreateFolder(ctx, "2027", { apply: true })).rejects.toThrow(
				"Only document admins",
			)
			expect(writes()).toEqual([])
		})

		it("previews an upload onto a taken name, then sends the file as multipart", async () => {
			await signIn()
			const path = join(dir, "Minutes.pdf")
			await writeFile(path, "%PDF-1.4\n")
			fetchMock.mockReturnValueOnce(
				respond(200, {
					path: [{ id: 9, name: "Board" }],
					folders: [],
					files: [{ id: 5, name: "minutes.PDF", version: 2 }],
				}),
			)
			const preview = await libraryUpload(ctx, path, { folder: "9", onConflict: "version" })
			expect(preview).toMatchObject({
				dryRun: true,
				file: { name: "Minutes.pdf", size: 9 },
				existing: { id: 5 },
				outcome: "version 3 of file 5",
			})
			expect(writes()).toEqual([])

			fetchMock.mockReturnValueOnce(respond(201, { id: 5, version: 3 }))
			await libraryUpload(ctx, path, { folder: "9", onConflict: "version", apply: true })
			const [url, init] = fetchMock.mock.lastCall as [string, RequestInit]
			expect(url).toBe("http://api.test/library/folders/9/files")
			expect(init.headers).toEqual({ Authorization: "Token tok-1", "X-Admin-Client": "cli" })
			const form = init.body as FormData
			expect(form.get("onConflict")).toBe("version")
			expect((form.get("file") as File).name).toBe("Minutes.pdf")
		})

		it("previews the name the API will save, so extra spaces still find the existing file", async () => {
			await signIn()
			const path = join(dir, " Board  Minutes.txt")
			await writeFile(path, "minutes")
			fetchMock.mockReturnValueOnce(
				respond(200, {
					path: [],
					folders: [],
					files: [{ id: 5, name: "board minutes.txt", version: 1 }],
				}),
			)
			expect(await libraryUpload(ctx, path, { onConflict: "version" })).toMatchObject({
				file: { name: "Board Minutes.txt" },
				existing: { id: 5 },
				outcome: "version 2 of file 5",
			})
		})

		it("refuses a missing local file before calling the API", async () => {
			await signIn()
			await expect(libraryUpload(ctx, join(dir, "nope.pdf"), {})).rejects.toThrow("No such file")
			expect(fetchMock).not.toHaveBeenCalled()
		})
	})

	describe("club content", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		const writes = () =>
			fetchMock.mock.calls.filter(([, init]: [string, RequestInit]) => init.method !== "GET")

		it("previews a document upload, then sends it with its type and season", async () => {
			await signIn()
			const path = join(dir, "Results.pdf")
			await writeFile(path, "%PDF-1.4\n")

			const preview = await documentsUpload(ctx, path, { type: "r", season: "2027", event: "12" })
			expect(preview).toEqual({
				dryRun: true,
				wouldUpload: {
					file: "Results.pdf",
					size: 9,
					title: "Results",
					documentType: "R",
					year: "2027",
					eventId: "12",
				},
			})
			expect(fetchMock).not.toHaveBeenCalled()

			fetchMock.mockReturnValueOnce(respond(201, { id: 3 }))
			await documentsUpload(ctx, path, { type: "R", season: "2027", apply: true })
			const [url, init] = fetchMock.mock.lastCall as [string, RequestInit]
			expect(url).toBe("http://api.test/documents")
			const form = init.body as FormData
			expect(form.get("documentType")).toBe("R")
			expect((form.get("file") as File).type).toBe("application/pdf")
		})

		it("refuses an unknown document type or a missing season", async () => {
			await expect(documentsUpload(ctx, "x.pdf", { type: "Q", season: "2027" })).rejects.toThrow(
				"Not a document type: Q",
			)
			await expect(documentsUpload(ctx, "x.pdf", { type: "R" })).rejects.toThrow("Give --season")
		})

		it("previews a document change and clears its event with --event none", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, { id: 4, title: "T", documentType: "R", year: 2027, event: 12 }),
			)

			const preview = await documentsUpdate(ctx, "4", { event: "none" })

			expect(preview).toMatchObject({ before: { eventId: 12 }, after: { eventId: null } })
			expect(writes()).toEqual([])
		})

		it("replaces the document of a filled club document code", async () => {
			await signIn()
			fetchMock
				.mockReturnValueOnce(
					respond(200, { code: "CUP", staticDocumentId: 9, document: { id: 1, title: "Old" } }),
				)
				.mockReturnValueOnce(respond(200, { id: 9 }))

			await clubDocumentsSet(ctx, "CUP", "6", { apply: true })

			const [url, init] = fetchMock.mock.lastCall as [string, RequestInit]
			expect(url).toBe("http://api.test/static-documents/9")
			expect(init).toMatchObject({ method: "PUT", body: JSON.stringify({ documentId: 6 }) })
		})

		it("previews deleting a tag in use as refused", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, { id: 2, name: "Opener", photos: 1, documents: 0, events: 0 }),
			)

			expect(await tagsDelete(ctx, "2", {})).toMatchObject({ refused: "The tag is in use" })
			expect(writes()).toEqual([])
		})
	})

	describe("club records", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })
		const writes = () =>
			fetchMock.mock.calls.filter(([, init]: [string, RequestInit]) => init.method !== "GET")

		it("previews an ace without calling the API, then adds it", async () => {
			await signIn()
			const options = { season: "2026", hole: "East 7", player: "12", date: "2026-06-17" }

			expect(await acesAdd(ctx, options)).toEqual({
				dryRun: true,
				wouldAdd: { season: 2026, holeName: "East 7", playerId: 12, shotDate: "2026-06-17" },
			})
			expect(fetchMock).not.toHaveBeenCalled()

			fetchMock.mockReturnValueOnce(respond(201, { id: 3 }))
			await acesAdd(ctx, { ...options, apply: true })
			const [url, init] = fetchMock.mock.lastCall as [string, RequestInit]
			expect(url).toBe("http://api.test/aces")
			expect(init.method).toBe("POST")
		})

		it("refuses an ace without its required options or with a bad date", async () => {
			await expect(acesAdd(ctx, { season: "2026", hole: "East 7" })).rejects.toThrow(
				"Give --season, --hole, and --player",
			)
			await expect(acesUpdate(ctx, "3", { date: "June 17" })).rejects.toThrow("Not a date")
		})

		it("previews clearing an ace's date with --date none", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, {
					id: 3,
					season: 2026,
					holeName: "East 7",
					player: { id: 12 },
					shotDate: "2026-06-17",
				}),
			)

			const preview = await acesUpdate(ctx, "3", { date: "none" })

			expect(preview).toMatchObject({
				before: { shotDate: "2026-06-17" },
				after: { shotDate: null },
			})
			expect(writes()).toEqual([])
		})

		it("previews a Dam Cup result for a taken season as refused, and refuses quarter points", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, { items: [{ id: 9, season: 2026 }], total: 1, page: 1, pageSize: 25 }),
			)

			const preview = await damCupAdd(ctx, { season: "2026", good: "30.5", bad: "33.5", site: "x" })

			expect(preview).toMatchObject({ refused: "2026 already has a result (id 9)" })
			await expect(
				damCupAdd(ctx, { season: "2027", good: "30.25", bad: "33", site: "x" }),
			).rejects.toThrow("Not whole or half points: 30.25")
		})

		it("finds players by name", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(
				respond(200, [{ id: 12, firstName: "A", lastName: "B", email: "a@b.c", ghin: null }]),
			)

			expect(await playersFind(ctx, "fin")).toEqual([
				{ id: 12, firstName: "A", lastName: "B", email: "a@b.c", ghin: null },
			])
			expect(fetchMock.mock.lastCall![0]).toBe(
				"http://api.test/registration/players?searchText=fin",
			)
		})
	})

	describe("fee types and policies", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })

		it("matches fee type choices without regard to case, and refuses unknown ones", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, {}))

			await feeTypesUpdate(ctx, "9", { restriction: "members", apply: true })

			expect(fetchMock.mock.lastCall![1]).toMatchObject({
				method: "PATCH",
				body: JSON.stringify({ restriction: "Members" }),
			})
			await expect(feeTypesUpdate(ctx, "9", { payout: "Gold" })).rejects.toThrow(
				"Not a payout type: Gold",
			)
		})

		it("reads a policy's text from a markdown file", async () => {
			await signIn()
			const path = join(dir, "ob.md")
			await writeFile(path, "White stakes are **OB**.\n")

			const preview = await policiesAdd(ctx, { type: "r", title: "Out of bounds", file: path })

			expect(preview).toEqual({
				dryRun: true,
				wouldAdd: {
					policyType: "R",
					title: "Out of bounds",
					description: "White stakes are **OB**.\n",
				},
			})
			expect(fetchMock).not.toHaveBeenCalled()
		})

		it("refuses a policy update with nothing to change or a missing file", async () => {
			await expect(policiesUpdate(ctx, "4", {})).rejects.toThrow("Give at least one of")
			await expect(policiesUpdate(ctx, "4", { file: join(dir, "missing.md") })).rejects.toThrow(
				"No such file",
			)
		})
	})

	describe("page content, contact messages, and club document codes", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })

		it("previews new page content text from a markdown file with its key", async () => {
			await signIn()
			const path = join(dir, "membership.md")
			await writeFile(path, "Join **now**.\n")
			fetchMock.mockReturnValueOnce(
				respond(200, { id: 3, key: "membership", title: "Membership", content: "Old" }),
			)

			const preview = await pageContentUpdate(ctx, "3", { file: path })

			expect(preview).toEqual({
				dryRun: true,
				pageContentId: 3,
				key: "membership",
				before: { title: "Membership", content: "Old" },
				after: { title: "Membership", content: "Join **now**.\n" },
			})
		})

		it("sends an empty title as no heading, and needs a change", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, {}))

			await pageContentUpdate(ctx, "3", { title: "", apply: true })

			expect(fetchMock.mock.lastCall).toEqual([
				"http://api.test/page-content/3",
				expect.objectContaining({ method: "PATCH", body: JSON.stringify({ title: null }) }),
			])
			await expect(pageContentUpdate(ctx, "3", {})).rejects.toThrow("Give --title or --file")
		})

		it("renames a club document code", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, {}))

			await clubDocumentsUpdate(ctx, "CUP", { name: "Dam Cup Rules", apply: true })

			expect(fetchMock.mock.lastCall).toEqual([
				"http://api.test/club-document-codes/CUP",
				expect.objectContaining({
					method: "PATCH",
					body: JSON.stringify({ displayName: "Dam Cup Rules" }),
				}),
			])
		})

		it("lists contact messages with a search", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, { items: [], total: 0, page: 1, pageSize: 25 }))

			await contactMessagesList(ctx, { search: "join" })

			expect(fetchMock.mock.lastCall![0]).toBe("http://api.test/contact-messages?q=join")
		})
	})

	describe("paging", () => {
		const signIn = () =>
			ctx.credentials.set("http://api.test", { token: "tok-1", email: "ops@example.com" })

		it("sends the search, page, and page size with a list's filters", async () => {
			await signIn()
			fetchMock.mockReturnValueOnce(respond(200, { items: [], total: 0, page: 2, pageSize: 50 }))

			await acesList(ctx, { search: "finley", page: "2", pageSize: "50", season: "2026" })

			expect(fetchMock.mock.lastCall![0]).toBe(
				"http://api.test/aces?q=finley&page=2&pageSize=50&season=2026",
			)
		})

		it("refuses a page size that isn't offered and a bad page", () => {
			expect(() => acesList(ctx, { pageSize: "30" })).toThrow(
				"--page-size must be one of 25, 50, 100",
			)
			expect(() => acesList(ctx, { page: "0" })).toThrow("Not a page: 0")
		})
	})
})
