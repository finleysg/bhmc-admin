import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ApiClient } from "../api-client"
import type { CommandContext } from "../commands"
import type { CliConfig } from "../config"
import { CredentialStore } from "../credentials"
import { eventPlayersList, groupDrop, groupMove, groupNotes, swapPlayers } from "../event-players"

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

describe("event player commands", () => {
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

	const calls = () =>
		fetchMock.mock.calls.map(([url, init]) => {
			const { method, body } = init as RequestInit
			return [method, url, body === undefined ? undefined : JSON.parse(body as string)]
		})

	it("lists an event's players with the search and page", async () => {
		fetchMock.mockReturnValue(respond(200, { items: [], total: 0, page: 2, pageSize: 25 }))

		await eventPlayersList(ctx, "721", { search: "lee", page: "2" })

		expect(calls()[0]).toEqual([
			"GET",
			"http://api.test/events/721/players?q=lee&page=2",
			undefined,
		])
	})

	it("previews a drop unless --apply, and drops with --apply", async () => {
		fetchMock.mockReturnValue(respond(200, { players: ["Ann Lee"], refunds: [] }))

		expect(await groupDrop(ctx, "721", "9", { slots: "5,6", refund: "11" })).toMatchObject({
			dryRun: true,
			players: ["Ann Lee"],
		})
		await groupDrop(ctx, "721", "9", { slots: "5,6", apply: true })

		expect(calls()).toEqual([
			[
				"POST",
				"http://api.test/events/721/groups/9/drop/preview",
				{ slotIds: [5, 6], refundFeeIds: [11] },
			],
			["POST", "http://api.test/events/721/groups/9/drop", { slotIds: [5, 6], refundFeeIds: [] }],
		])
	})

	it("refuses a move without its start, calling nothing", async () => {
		await expect(groupMove(ctx, "721", "9", { slots: "5", hole: "3" })).rejects.toThrow(/--order/)
		await expect(groupMove(ctx, "721", "9", { slots: "", hole: "3", order: "1" })).rejects.toThrow(
			/--slots/,
		)
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("previews notes as before and after, and saves them with --apply", async () => {
		fetchMock.mockReturnValueOnce(respond(200, { id: 9, notes: "Cart" }))
		fetchMock.mockReturnValueOnce(respond(200, { registrationId: 9, notes: null }))

		expect(await groupNotes(ctx, "721", "9", { clear: true })).toEqual({
			dryRun: true,
			registrationId: 9,
			before: "Cart",
			after: null,
		})
		await groupNotes(ctx, "721", "9", { text: "Walk", apply: true })

		expect(calls()[1]).toEqual([
			"PUT",
			"http://api.test/events/721/groups/9/notes",
			{ notes: "Walk" },
		])
	})

	it("previews a swap", async () => {
		fetchMock.mockReturnValue(respond(200, { playerA: {}, playerB: {} }))

		await swapPlayers(ctx, "721", "1", "2", {})

		expect(calls()[0]).toEqual([
			"POST",
			"http://api.test/events/721/swap/preview",
			{ slotAId: 1, slotBId: 2 },
		])
	})
})
