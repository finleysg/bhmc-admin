import { ConflictException } from "@nestjs/common"
import type { DjangoUser } from "@repo/domain/types"

import type { EventSetupService } from "../../events/setup/event-setup.service"
import type { SeasonFeeChangeService } from "../../events/setup/season-fee-change.service"
import type { SeasonRollForwardService } from "../../events/setup/season-roll-forward.service"
import type { PublicSiteService } from "../../public-site"
import type { ReadinessService } from "../../readiness"
import type { InspectorService } from "../../registration/inspector/inspector.service"
import { McpTools, type ToolContext } from "../mcp-tools"

const user = (groups: string[], isSuperuser = false): DjangoUser => ({
	id: 7,
	email: "op@example.com",
	firstName: "Op",
	lastName: "Erator",
	isActive: true,
	isStaff: false,
	isSuperuser,
	ghin: null,
	birthDate: null,
	playerId: 70,
	groups,
})

describe("McpTools", () => {
	const feeChange = { preview: jest.fn(), apply: jest.fn() }
	const readiness = {
		forEvent: jest.fn(),
		forSeason: jest.fn(),
		dismiss: jest.fn(),
		restore: jest.fn(),
	}
	const publicSite = { revalidate: jest.fn().mockResolvedValue(undefined) }
	const eventSetup = { listFeeTypes: jest.fn().mockResolvedValue([{ id: 3, name: "Cart Fee" }]) }
	const tools = new McpTools(
		readiness as unknown as ReadinessService,
		{} as InspectorService,
		{} as SeasonRollForwardService,
		feeChange as unknown as SeasonFeeChangeService,
		eventSetup as unknown as EventSetupService,
		publicSite as unknown as PublicSiteService,
	)
	const ctx: ToolContext = { user: user(["Event Admin"]), audit: { actorId: 7, client: "mcp" } }
	const byName = (name: string) => tools.all.find((t) => t.name === name)!
	const run = (name: string, args: unknown) => {
		const t = byName(name)
		return tools.call(t, t.inputSchema ? t.inputSchema.parse(args) : args, ctx)
	}

	beforeEach(() => jest.clearAllMocks())

	it("offers each user only the tools their roles allow", () => {
		const names = (u: DjangoUser) => tools.forUser(u).map((t) => t.name)
		expect(names(user(["Club Admin"]))).toEqual(["whoami"])
		expect(names(user(["Event Admin"]))).toContain("change_season_fee")
		expect(names(user([], true))).toHaveLength(tools.all.length)
	})

	it("previews a fee change without apply, resolving the fee type by name", async () => {
		feeChange.preview.mockResolvedValue({ items: [] })
		const result = await run("change_season_fee", {
			season: 2027,
			feeType: "cart fee",
			fromAmount: 14,
			toAmount: 15,
		})
		expect(feeChange.preview).toHaveBeenCalledWith({
			season: 2027,
			feeTypeId: 3,
			fromAmount: 14,
			toAmount: 15,
			eventType: null,
		})
		expect(feeChange.apply).not.toHaveBeenCalled()
		expect(JSON.parse(result.content[0].text)).toEqual({ dryRun: true, items: [] })
	})

	it("applies a fee change as the operator from MCP and clears the public site's events", async () => {
		feeChange.apply.mockResolvedValue({ items: [] })
		await run("change_season_fee", {
			season: 2027,
			feeType: "3",
			fromAmount: 14,
			toAmount: 15,
			apply: true,
		})
		expect(feeChange.apply).toHaveBeenCalledWith(expect.objectContaining({ feeTypeId: 3 }), {
			actorId: 7,
			client: "mcp",
		})
		expect(publicSite.revalidate).toHaveBeenCalledWith(["events"])
	})

	it("returns a refusal from the API as a tool error", async () => {
		readiness.forEvent.mockRejectedValue(new ConflictException("Event changed"))
		const result = await run("get_event_readiness", { eventId: 1 })
		expect(result).toMatchObject({ isError: true })
		expect(result.content[0].text).toContain("Event changed")
	})

	it("names an event's warnings when asked to dismiss one it doesn't have", async () => {
		readiness.forEvent.mockResolvedValue({
			findings: [{ severity: "warning", code: "fee-differs", subject: "3", dismissed: false }],
		})
		const result = await run("dismiss_readiness_warning", { eventId: 1, code: "nope" })
		expect(result).toMatchObject({ isError: true })
		expect(result.content[0].text).toContain("fee-differs 3")
		expect(readiness.dismiss).not.toHaveBeenCalled()
	})
})
