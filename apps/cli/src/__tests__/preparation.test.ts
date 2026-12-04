import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ApiClient } from "../api-client"
import type { CommandContext } from "../commands"
import type { CliConfig } from "../config"
import { CredentialStore } from "../credentials"
import { documentsPost, ggRoster, ggRun, ggTeesheet, prepStatus } from "../preparation"

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

describe("pre-event preparation commands", () => {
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

	it("reads the checklist, live when asked", async () => {
		fetchMock.mockReturnValue(respond(200, { eventId: 721, steps: [] }))

		await prepStatus(ctx, "721", { live: true })

		expect(calls()).toEqual([["GET", "http://api.test/events/721/preparation?live=true"]])
	})

	it("previews a roster sync, and applies only with the previewed plan", async () => {
		fetchMock.mockReturnValueOnce(
			respond(201, { planId: "plan-abc", add: [], update: [], remove: [] }),
		)

		expect(await ggRoster(ctx, "721", {})).toMatchObject({ dryRun: true, planId: "plan-abc" })
		await expect(ggRoster(ctx, "721", { apply: true })).rejects.toThrow(/--plan/)

		fetchMock.mockReturnValueOnce(respond(201, { runId: "11111111-1111-4111-8111-111111111111" }))
		const applied = await ggRoster(ctx, "721", { apply: true, plan: "plan-abc" })

		expect(applied).toEqual({ runId: "11111111-1111-4111-8111-111111111111" })
		const [, init] = fetchMock.mock.calls[1] as [string, RequestInit]
		expect(fetchMock.mock.calls[1][0]).toBe(
			"http://api.test/golfgenius/events/721/jobs/export-roster",
		)
		expect(init.body).toBe(JSON.stringify({ planId: "plan-abc" }))
	})

	it("imports the tee sheet and waits for the job when asked", async () => {
		const runId = "22222222-2222-4222-8222-222222222222"
		fetchMock
			.mockReturnValueOnce(respond(201, { runId }))
			.mockReturnValueOnce(
				respond(200, {
					runId,
					actionName: "Import Teesheet",
					status: "complete",
					details: '{"created":8}',
				}),
			)

		const result = await ggTeesheet(ctx, "721", { apply: true, wait: true })

		expect(result).toMatchObject({ status: "complete", result: { created: 8 } })
		expect(calls()).toEqual([
			["POST", "http://api.test/golfgenius/events/721/jobs/import-teesheet"],
			["GET", `http://api.test/golfgenius/runs/${runId}`],
		])
	})

	it("refuses a run id that isn't one", async () => {
		await expect(ggRun(ctx, "abc", {})).rejects.toThrow(/Not a run id/)
	})

	it("shows how each PDF in a folder would be posted, and posts them all at once", async () => {
		const folder = join(dir, "reports")
		await mkdir(folder)
		await writeFile(join(folder, "2026-12-10 Teesheet.pdf"), "%PDF-1.4")
		await writeFile(join(folder, "2026-12-10 East Flights.pdf"), "%PDF-1.4")
		await writeFile(join(folder, "notes.txt"), "not a report")

		const preview = await documentsPost(ctx, "721", [folder], {})
		expect(preview).toEqual({
			dryRun: true,
			eventId: 721,
			wouldPost: [
				{ file: "2026-12-10 East Flights.pdf", documentType: "L", title: "East Flights" },
				{ file: "2026-12-10 Teesheet.pdf", documentType: "T", title: "Teesheet" },
			],
		})
		expect(fetchMock).not.toHaveBeenCalled()

		fetchMock.mockReturnValueOnce(respond(201, []))
		await documentsPost(ctx, "721", [folder], { apply: true })

		const [url, init] = fetchMock.mock.calls[0] as [string, { body: FormData }]
		expect(url).toBe("http://api.test/events/721/documents/files")
		expect(init.body.getAll("files")).toHaveLength(2)
	})
})
