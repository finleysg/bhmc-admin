import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ApiClient } from "../api-client"
import { champions, closeEvent, ggImport, lowScores, resultsPdf } from "../closeout"
import type { CommandContext } from "../commands"
import type { CliConfig } from "../config"
import { CredentialStore } from "../credentials"

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const closeout = {
	eventId: 721,
	applies: true,
	closed: false,
	pendingPayouts: 12,
	steps: [
		{ key: "import-results", title: "Import Results", state: "todo" },
		{ key: "import-champions", title: "Import Champions", state: "todo" },
		{ key: "close", title: "Close Event", state: "todo", warnings: ["Skins pay out $20"] },
	],
}

describe("closeout commands", () => {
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
		await credentials.set(config.apiUrl, { token: "tok", email: "ops@example.com" })
		ctx = { config, credentials, api: new ApiClient(config, credentials), ask: jest.fn() }
		fetchMock = jest.fn()
		global.fetch = fetchMock
	})

	afterEach(async () => {
		await rm(dir, { recursive: true, force: true })
	})

	const calls = () => fetchMock.mock.calls.map(([url, init]) => [(init as RequestInit).method, url])

	it("previews an import, and refuses one that doesn't apply or isn't known", async () => {
		fetchMock.mockReturnValue(respond(200, closeout))

		expect(await ggImport(ctx, "721", "results", {})).toMatchObject({
			dryRun: true,
			wouldImport: "Import Results",
		})
		await expect(ggImport(ctx, "721", "points", {})).rejects.toThrow(/doesn't apply/)
		await expect(ggImport(ctx, "721", "teesheet", {})).rejects.toThrow(/Import one of/)
		expect(calls().every(([method]) => method === "GET")).toBe(true)
	})

	it("starts results as a job and runs champions at once", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { runId: "11111111-1111-4111-8111-111111111111" }))
		fetchMock.mockReturnValueOnce(respond(201, { championsCreated: 28, errors: [] }))

		await ggImport(ctx, "721", "results", { apply: true })
		await ggImport(ctx, "721", "champions", { apply: true })

		expect(calls()).toEqual([
			["POST", "http://api.test/golfgenius/events/721/jobs/import-results"],
			["POST", "http://api.test/golfgenius/events/721/import-champions"],
		])
	})

	it("previews closing with what it would confirm, and closes with --apply", async () => {
		fetchMock.mockReturnValueOnce(respond(200, closeout))
		fetchMock.mockReturnValueOnce(respond(201, { ...closeout, closed: true }))

		expect(await closeEvent(ctx, "721", {})).toEqual({
			dryRun: true,
			closed: false,
			wouldConfirm: 12,
			warnings: ["Skins pay out $20"],
		})
		await closeEvent(ctx, "721", { apply: true })

		expect(calls()[1]).toEqual(["POST", "http://api.test/events/721/close"])
	})

	it("saves the results PDF to look at, and posts it only with --apply", async () => {
		const pdf = Buffer.from("%PDF-1.7 test")
		fetchMock.mockReturnValueOnce(
			Promise.resolve({
				ok: true,
				status: 200,
				arrayBuffer: () =>
					Promise.resolve(pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.length)),
			} as Response),
		)
		const out = join(dir, "results.pdf")

		expect(await resultsPdf(ctx, "721", { out })).toMatchObject({ dryRun: true, savedTo: out })
		expect((await readFile(out)).toString()).toBe("%PDF-1.7 test")

		fetchMock.mockReturnValueOnce(respond(201, { id: 9, documentType: "R" }))
		await resultsPdf(ctx, "721", { apply: true })
		expect(calls()).toEqual([
			["GET", "http://api.test/events/721/results-pdf"],
			["POST", "http://api.test/events/721/results-pdf"],
		])
	})

	it("reads low scores and champions", async () => {
		fetchMock.mockReturnValue(respond(200, []))

		await lowScores(ctx, "2026")
		await champions(ctx, { season: "2026", event: "721" })
		expect(() => champions(ctx, {})).toThrow(/--season or --event/)

		expect(calls()).toEqual([
			["GET", "http://api.test/seasons/2026/low-scores"],
			["GET", "http://api.test/champions?season=2026&eventId=721"],
		])
	})
})
