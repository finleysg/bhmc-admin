import { and, desc, eq, isNotNull, sql } from "drizzle-orm"

import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common"
import { toLocalDatetime } from "../common/datetime"
import { getAge, getFullName, getPlayerStartName, getPlayerTeamName } from "@repo/domain/functions"
import {
	ChangeLogReportRow,
	EventReportRow,
	EventResultsReport,
	EventResultsReportRow,
	EventResultsSection,
	EventTypeChoices,
	FinanceReport,
	Hole,
	MembershipReportRow,
	NotesReportRow,
	PaymentReportDetail,
	PaymentReportRefund,
	PaymentReportRow,
	PointsReportRow,
	SkinsReportRow,
	TournamentFormatChoices,
	TournamentFormatValue,
	RegisteredPlayer,
} from "@repo/domain/types"

import { DirectPaymentsRepository } from "../direct-payments"
import { CoursesService, toHole } from "../courses"
import {
	authUser,
	DrizzleService,
	event,
	eventFee,
	eventScorecard,
	feeType,
	payment,
	player,
	refund,
	registration,
	registrationChangeLog,
	registrationFee,
	registrationSlot,
	tournament,
	tournamentPoints,
	tournamentResult,
} from "../database"
import { EventsService } from "../events"
import { EventRosterService } from "../registration"
import { isStripeRefundId } from "../registration/inspector/stripe-check"
import {
	addDataRows,
	addFixedColumns,
	createWorkbook,
	deriveDynamicColumns,
	generateBuffer,
	styleHeaderRow,
} from "./excel.utils"
import { buildFinanceReport } from "./finance-report"
import { buildSeasonPayments, type SeasonPayments } from "./season-payments"

const CURRENCY_FORMAT = "$#,##0.00"

interface MembershipReport {
	season: number
	members: Array<{ id: number; name: string; status: "active" | "inactive" }>
}

interface ResultsReport {
	eventId: number
	results: Array<{ playerId: number; position: number; score: number }>
}

interface EventPlayerFee {
	name: string
	amount: string
}

interface EventPlayerSlot {
	playerId: number
	team: string
	session: string
	course: string
	start: string
	ghin?: string | null
	age: number
	tee?: string | null
	lastName: string
	firstName: string
	fullName: string
	email?: string | null
	signedUpBy?: string | null
	signupDate?: string | null
	notes?: string | null
	fees: EventPlayerFee[]
}

@Injectable()
export class ReportsService {
	constructor(
		@Inject(CoursesService) private readonly courses: CoursesService,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(EventRosterService) private readonly roster: EventRosterService,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(DirectPaymentsRepository) private readonly directPayments: DirectPaymentsRepository,
	) {}

	private async validateEvent(eventId: number): Promise<void> {
		const exists = await this.events.exists(eventId)
		if (!exists) {
			throw new NotFoundException(`Event with id ${eventId} does not exist.`)
		}
	}

	async getPaymentReport(eventId: number): Promise<PaymentReportRow[]> {
		await this.validateEvent(eventId)

		const confirmed = and(eq(payment.eventId, eventId), eq(payment.confirmed, 1))

		// Get confirmed payments for the event with user name
		const payments = await this.drizzle.db
			.select({
				id: payment.id,
				paymentCode: payment.paymentCode,
				paymentDate: payment.paymentDate,
				confirmDate: payment.confirmDate,
				paymentAmount: payment.paymentAmount,
				transactionFee: payment.transactionFee,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
			})
			.from(payment)
			.innerJoin(authUser, eq(payment.userId, authUser.id))
			.where(confirmed)
			.orderBy(payment.id)

		// Fetch registration fee details with player and fee type
		const feeRows = await this.drizzle.db
			.select({
				paymentId: registrationFee.paymentId,
				firstName: player.firstName,
				lastName: player.lastName,
				feeTypeName: feeType.name,
				amount: registrationFee.amount,
				isPaid: registrationFee.isPaid,
			})
			.from(registrationFee)
			.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
			.innerJoin(eventFee, eq(registrationFee.eventFeeId, eventFee.id))
			.innerJoin(feeType, eq(eventFee.feeTypeId, feeType.id))
			.leftJoin(registrationSlot, eq(registrationFee.registrationSlotId, registrationSlot.id))
			.leftJoin(player, eq(registrationSlot.playerId, player.id))
			.where(confirmed)
			.orderBy(registrationFee.id)

		// Fetch refunds (confirmed and unconfirmed)
		const refundRows = await this.drizzle.db
			.select({
				paymentId: refund.paymentId,
				refundCode: refund.refundCode,
				refundAmount: refund.refundAmount,
				refundDate: refund.refundDate,
				confirmed: refund.confirmed,
				issuerFirstName: authUser.firstName,
				issuerLastName: authUser.lastName,
			})
			.from(refund)
			.innerJoin(payment, eq(refund.paymentId, payment.id))
			.innerJoin(authUser, eq(refund.issuerId, authUser.id))
			.where(confirmed)
			.orderBy(refund.id)

		const feesByPayment = groupByPayment(feeRows)
		const refundsByPayment = groupByPayment(refundRows)

		return payments.map((p): PaymentReportRow => {
			const details: PaymentReportDetail[] = (feesByPayment.get(p.id) ?? []).map((f) => ({
				player: f.firstName && f.lastName ? `${f.firstName} ${f.lastName}` : "",
				eventFee: f.feeTypeName,
				amount: parseFloat(f.amount.toString()),
				isPaid: f.isPaid === 1,
			}))

			const refunds: PaymentReportRefund[] = (refundsByPayment.get(p.id) ?? []).map((r) => ({
				refundCode: r.refundCode,
				refundAmount: parseFloat(r.refundAmount.toString()),
				refundDate: r.refundDate ? toLocalDatetime(r.refundDate) : "",
				confirmed: r.confirmed === 1,
				issuedBy: `${r.issuerFirstName} ${r.issuerLastName}`,
			}))

			// A refund without a Stripe refund ID was never sent, or its outcome is unknown.
			const amountRefunded = refunds
				.filter((r) => isStripeRefundId(r.refundCode))
				.reduce((sum, r) => sum + r.refundAmount, 0)

			return {
				userName: `${p.firstName} ${p.lastName}`,
				paymentId: p.id,
				paymentCode: p.paymentCode,
				paymentDate: p.paymentDate ? toLocalDatetime(p.paymentDate) : "",
				confirmDate: p.confirmDate ? toLocalDatetime(p.confirmDate) : "",
				amountPaid: parseFloat(p.paymentAmount.toString()),
				transactionFee: parseFloat(p.transactionFee.toString()),
				amountRefunded,
				details,
				refunds,
			}
		})
	}

	/** Every event of a season with its confirmed payments added up, in date order. */
	async getSeasonPayments(season: number): Promise<SeasonPayments> {
		const db = this.drizzle.db
		const events = await db
			.select({
				eventId: event.id,
				name: event.name,
				eventType: event.eventType,
				startDate: event.startDate,
			})
			.from(event)
			.where(eq(event.season, season))
			.orderBy(event.startDate, event.id)

		const confirmed = and(eq(event.season, season), eq(payment.confirmed, 1))
		const payments = await db
			.select({
				eventId: payment.eventId,
				code: payment.paymentCode,
				amount: payment.paymentAmount,
				transactionFee: payment.transactionFee,
			})
			.from(payment)
			.innerJoin(event, eq(payment.eventId, event.id))
			.where(confirmed)

		const refunds = await db
			.select({
				eventId: payment.eventId,
				code: refund.refundCode,
				amount: refund.refundAmount,
			})
			.from(refund)
			.innerJoin(payment, eq(refund.paymentId, payment.id))
			.innerJoin(event, eq(payment.eventId, event.id))
			.where(confirmed)

		return buildSeasonPayments(season, events, payments, refunds)
	}

	async getMembershipReport(season: number): Promise<MembershipReport> {
		// Stub: Return mock data
		return await Promise.resolve({
			season,
			members: [
				{ id: 1, name: "John Doe", status: "active" },
				{ id: 2, name: "Jane Smith", status: "active" },
			],
		})
	}

	async getPlayers(eventId: number): Promise<EventPlayerSlot[]> {
		const event = await this.events.getCompleteClubEventById(eventId, false)
		if (!event) {
			throw new Error("Event not found")
		}
		const registeredPlayers = await this.roster.getRegisteredPlayers(eventId)

		if (!registeredPlayers || registeredPlayers.length === 0) return []

		// Build registration groups (registrationId => SlotWithRelations[])
		const regGroups = new Map<number, RegisteredPlayer[]>()
		for (const s of registeredPlayers) {
			const regId = s.registration?.id ?? null
			if (regId === null) continue
			const arr = regGroups.get(regId) ?? []
			arr.push(s)
			regGroups.set(regId, arr)
		}

		// Collect unique courseIds to fetch holes
		const courseIdSet = new Set<number>()
		for (const s of registeredPlayers) {
			if (!s) continue
			const cid = s.course?.id ?? s.registration?.courseId
			if (cid !== null && cid !== undefined) courseIdSet.add(cid)
		}

		const courseIds = Array.from(courseIdSet)
		const holesMap = new Map<number, Hole[]>()
		await Promise.all(
			courseIds.map(async (cid) => {
				const holes = await this.courses.findHolesByCourseId(cid)
				holesMap.set(
					cid,
					holes.map((h) => toHole(h)),
				)
			}),
		)

		// Build session name lookup
		const sessionNameMap = new Map<number, string>()
		for (const session of event.sessions ?? []) {
			sessionNameMap.set(session.id, session.name)
		}

		const transformed = registeredPlayers.map((registeredPlayer): EventPlayerSlot => {
			const player = registeredPlayer.player
			const registration = registeredPlayer.registration

			// Get derived column values
			const playerGroup = (regGroups.get(registration.id) ?? []).map(
				(x: RegisteredPlayer) => x.slot,
			)
			const startValue = getPlayerStartName(event, registeredPlayer)
			const team = getPlayerTeamName(event, registeredPlayer, playerGroup)
			const ageRes = getAge(player, new Date())
			const age = typeof ageRes.age === "number" ? ageRes.age : 0
			const fullName = getFullName(player)
			const courseName = registeredPlayer.course?.name ?? "N/A"

			// Build fees array from the fee definitions
			const fees: EventPlayerFee[] = event.eventFees.map((fd) => {
				const fee = (registeredPlayer.fees ?? []).find((f) => f.eventFee?.id === fd.id)
				const paid = fee?.isPaid
				const amount = paid ? fee?.amount : "0"
				return {
					name: fd.feeType.name,
					amount: amount.toString(),
				}
			})

			const sessionId = registeredPlayer.slot.sessionId
			const sessionName = sessionId ? (sessionNameMap.get(sessionId) ?? "") : ""

			return {
				playerId: player.id,
				team,
				session: sessionName,
				course: courseName,
				start: startValue,
				ghin: player.ghin,
				age,
				tee: player.tee,
				lastName: player.lastName,
				firstName: player.firstName,
				fullName,
				email: player.email,
				signedUpBy: registration.signedUpBy,
				signupDate: registration.createdDate,
				notes: registration.notes,
				fees,
			}
		})

		return transformed
	}

	private async getLastSeasonMemberIds(currentSeason: number): Promise<Set<number>> {
		const lastSeason = currentSeason - 1
		const lastSeasonEvent = await this.drizzle.db
			.select({ id: event.id })
			.from(event)
			.where(and(eq(event.eventType, "R"), eq(event.season, lastSeason)))
			.limit(1)

		if (!lastSeasonEvent.length) return new Set()

		const slots = await this.drizzle.db
			.select({ playerId: registrationSlot.playerId })
			.from(registrationSlot)
			.where(
				and(
					eq(registrationSlot.eventId, lastSeasonEvent[0].id),
					eq(registrationSlot.status, "R"),
					isNotNull(registrationSlot.playerId),
				),
			)

		return new Set(slots.map((s) => s.playerId!))
	}

	async getEventReport(eventId: number): Promise<EventReportRow[]> {
		await this.validateEvent(eventId)

		const registeredPlayers = await this.getPlayers(eventId)
		const rows = registeredPlayers.map((slot) => {
			const row: EventReportRow = {
				teamId: slot.team,
				session: slot.session,
				course: slot.course,
				start: slot.start,
				ghin: slot.ghin || "",
				age: slot.age ? slot.age.toString() : "n/a",
				tee: slot.tee || "",
				lastName: slot.lastName,
				firstName: slot.firstName,
				fullName: slot.fullName,
				email: slot.email || "",
				signedUpBy: slot.signedUpBy || "",
				signupDate: slot.signupDate ? toLocalDatetime(slot.signupDate) : "",
			}
			for (const fee of slot.fees) {
				row[fee.name] = fee.amount
			}
			return row
		})

		return rows.sort((a, b) => a.teamId.localeCompare(b.teamId))
	}

	async getMembershipEventReport(eventId: number): Promise<MembershipReportRow[]> {
		await this.validateEvent(eventId)

		const eventData = await this.drizzle.db
			.select({ season: event.season, eventType: event.eventType })
			.from(event)
			.where(eq(event.id, eventId))
			.limit(1)

		if (eventData[0].eventType !== EventTypeChoices.SEASON_REGISTRATION) {
			throw new BadRequestException(
				`Event ${eventId} is not a season registration, so it has no membership report.`,
			)
		}

		const lastSeasonMemberIds = await this.getLastSeasonMemberIds(eventData[0].season)

		const registeredPlayers = await this.getPlayers(eventId)
		const rows = registeredPlayers.map((slot) => {
			const row: MembershipReportRow = {
				ghin: slot.ghin || "",
				age: slot.age ? slot.age.toString() : "n/a",
				tee: slot.tee || "",
				lastName: slot.lastName,
				firstName: slot.firstName,
				fullName: slot.fullName,
				email: slot.email || "",
				signedUpBy: slot.signedUpBy || "",
				signupDate: slot.signupDate ? toLocalDatetime(slot.signupDate) : "",
				type: lastSeasonMemberIds.has(slot.playerId) ? "Returning" : "New",
				notes: slot.notes || "",
			}
			for (const fee of slot.fees) {
				row[fee.name] = fee.amount
			}
			return row
		})

		return rows.sort((a, b) => a.lastName.localeCompare(b.lastName))
	}

	async generateEventReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getEventReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("ClubEvent Report")

		// Determine if course/start columns have meaningful data
		const hasCourseDummy =
			rows.length > 0 && rows.every((r) => r.course === "dummy" || r.course === "N/A")
		const hasStartNA = rows.length > 0 && rows.every((r) => r.start === "N/A")

		// Define fixed columns, excluding empty course/start when not applicable
		let fixedKeys = [
			"teamId",
			"course",
			"start",
			"ghin",
			"age",
			"tee",
			"lastName",
			"firstName",
			"fullName",
			"email",
			"signedUpBy",
			"signupDate",
		]
		let fixedColumns = [
			{ header: "Team", key: "teamId", width: 15 },
			{ header: "Course", key: "course", width: 20 },
			{ header: "Start", key: "start", width: 15 },
			{ header: "GHIN", key: "ghin", width: 10 },
			{ header: "Age", key: "age", width: 8 },
			{ header: "Tee", key: "tee", width: 10 },
			{ header: "Last Name", key: "lastName", width: 15 },
			{ header: "First Name", key: "firstName", width: 15 },
			{ header: "Full Name", key: "fullName", width: 20 },
			{ header: "Email", key: "email", width: 25 },
			{ header: "Signed Up By", key: "signedUpBy", width: 15 },
			{ header: "Signup Date", key: "signupDate", width: 12 },
		]

		if (hasCourseDummy) {
			fixedKeys = fixedKeys.filter((k) => k !== "course")
			fixedColumns = fixedColumns.filter((c) => c.key !== "course")
		}
		if (hasStartNA) {
			fixedKeys = fixedKeys.filter((k) => k !== "start")
			fixedColumns = fixedColumns.filter((c) => c.key !== "start")
		}

		// Add dynamic fee columns
		const dynamicColumns = deriveDynamicColumns(rows, fixedKeys)
		const allColumns = [...fixedColumns, ...dynamicColumns]

		addFixedColumns(worksheet, allColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows, allColumns)

		return generateBuffer(workbook)
	}

	async generateMembershipReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getMembershipEventReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Membership Report")

		// Define fixed columns
		const fixedKeys = [
			"ghin",
			"age",
			"tee",
			"lastName",
			"firstName",
			"fullName",
			"email",
			"signedUpBy",
			"signupDate",
			"type",
			"notes",
		]
		const fixedColumns = [
			{ header: "GHIN", key: "ghin", width: 10 },
			{ header: "Age", key: "age", width: 8 },
			{ header: "Tee", key: "tee", width: 10 },
			{ header: "Last Name", key: "lastName", width: 15 },
			{ header: "First Name", key: "firstName", width: 15 },
			{ header: "Full Name", key: "fullName", width: 20 },
			{ header: "Email", key: "email", width: 25 },
			{ header: "Signed Up By", key: "signedUpBy", width: 15 },
			{ header: "Signup Date", key: "signupDate", width: 12 },
			{ header: "Type", key: "type", width: 10 },
			{ header: "Notes", key: "notes", width: 30 },
		]

		// Add dynamic fee columns
		const dynamicColumns = deriveDynamicColumns(rows, fixedKeys)
		const allColumns = [...fixedColumns, ...dynamicColumns]

		addFixedColumns(worksheet, allColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows, allColumns)

		return generateBuffer(workbook)
	}

	async getPointsReport(eventId: number): Promise<PointsReportRow[]> {
		await this.validateEvent(eventId)

		// Get tournament points with tournament and player data
		const results = await this.drizzle.db
			.select({
				tournamentName: tournament.name,
				position: tournamentPoints.position,
				score: tournamentPoints.score,
				points: tournamentPoints.points,
				details: tournamentPoints.details,
				isNet: tournament.isNet,
				firstName: player.firstName,
				lastName: player.lastName,
				ghin: player.ghin,
				handicapIndex: eventScorecard.handicapIndex,
			})
			.from(tournamentPoints)
			.innerJoin(tournament, eq(tournamentPoints.tournamentId, tournament.id))
			.innerJoin(player, eq(tournamentPoints.playerId, player.id))
			.leftJoin(
				eventScorecard,
				and(eq(eventScorecard.eventId, eventId), eq(eventScorecard.playerId, player.id)),
			)
			.where(eq(tournament.eventId, eventId))
			.orderBy(tournament.name, tournamentPoints.position)

		// Map to DTO
		const rows: PointsReportRow[] = results.map((result) => ({
			tournamentName: result.tournamentName,
			position: result.position,
			fullName: `${result.firstName} ${result.lastName}`,
			ghin: result.ghin || "",
			handicapIndex: result.handicapIndex ? parseFloat(result.handicapIndex) : null,
			score: result.score,
			points: result.points,
			type: result.isNet ? "Net" : "Gross",
			details: result.details,
		}))

		return rows
	}

	async generatePointsReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getPointsReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Points Report")

		const fixedColumns = [
			{ header: "Tournament Name", key: "tournamentName", width: 20 },
			{ header: "Position", key: "position", width: 10 },
			{ header: "Full Name", key: "fullName", width: 20 },
			{ header: "GHIN", key: "ghin", width: 10 },
			{ header: "Handicap Index", key: "handicapIndex", width: 12 },
			{ header: "Score", key: "score", width: 8 },
			{ header: "Points", key: "points", width: 8 },
			{ header: "Type", key: "type", width: 8 },
			{ header: "Details", key: "details", width: 20 },
		]

		addFixedColumns(worksheet, fixedColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows as unknown as Record<string, unknown>[], fixedColumns)

		return generateBuffer(workbook)
	}

	async getFinanceReport(eventId: number): Promise<FinanceReport> {
		await this.validateEvent(eventId)
		const confirmed = and(eq(payment.eventId, eventId), eq(payment.confirmed, 1))
		const db = this.drizzle.db

		const payments = await db
			.select({ payment, firstName: authUser.firstName, lastName: authUser.lastName })
			.from(payment)
			.innerJoin(authUser, eq(payment.userId, authUser.id))
			.where(confirmed)
			.orderBy(payment.id)

		const fees = await db
			.select({
				paymentId: registrationFee.paymentId,
				feeTypeName: feeType.name,
				amount: registrationFee.amount,
				isPaid: registrationFee.isPaid,
				firstName: player.firstName,
				lastName: player.lastName,
			})
			.from(registrationFee)
			.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
			.innerJoin(eventFee, eq(registrationFee.eventFeeId, eventFee.id))
			.innerJoin(feeType, eq(eventFee.feeTypeId, feeType.id))
			.leftJoin(registrationSlot, eq(registrationFee.registrationSlotId, registrationSlot.id))
			.leftJoin(player, eq(registrationSlot.playerId, player.id))
			.where(confirmed)
			.orderBy(eventFee.displayOrder, registrationFee.id)

		const refunds = await db
			.select({ refund })
			.from(refund)
			.innerJoin(payment, eq(refund.paymentId, payment.id))
			.where(confirmed)
			.orderBy(refund.id)

		const payouts = await db
			.select({
				result: tournamentResult,
				tournamentName: tournament.name,
				firstName: player.firstName,
				lastName: player.lastName,
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.innerJoin(player, eq(tournamentResult.playerId, player.id))
			.where(and(eq(tournament.eventId, eventId), sql`${tournamentResult.amount} > 0`))
			.orderBy(player.lastName, player.firstName, tournament.name)

		const direct = await this.directPayments.entries(eventId, true)

		const localDate = (value: string | null) => (value ? toLocalDatetime(value) : "")
		return buildFinanceReport(eventId, {
			payments: payments.map((p) => ({
				id: p.payment.id,
				code: p.payment.paymentCode,
				date: localDate(p.payment.confirmDate ?? p.payment.paymentDate),
				userName: `${p.firstName} ${p.lastName}`,
				amount: Number(p.payment.paymentAmount),
				transactionFee: Number(p.payment.transactionFee),
			})),
			fees: fees.map((f) => ({
				paymentId: f.paymentId,
				feeTypeName: f.feeTypeName,
				playerName: f.firstName && f.lastName ? `${f.firstName} ${f.lastName}` : "",
				amount: Number(f.amount),
				isPaid: f.isPaid === 1,
			})),
			refunds: refunds.map(({ refund: r }) => ({
				paymentId: r.paymentId,
				code: r.refundCode,
				date: localDate(r.refundDate),
				notes: r.notes ?? "",
				amount: Number(r.refundAmount),
			})),
			direct: direct.map((c) => ({
				date: localDate(c.entry.recordedAt),
				name: c.entry.paidBy,
				method: c.entry.method,
				note: `${c.entry.note} (recorded by ${c.recorderFirst} ${c.recorderLast})`,
				amount: Number(c.entry.amount),
			})),
			payouts: payouts.map((p) => ({
				playerName: `${p.firstName} ${p.lastName}`,
				tournamentName: p.tournamentName,
				date: localDate(p.result.payoutDate),
				type: p.result.payoutType,
				status: p.result.payoutStatus ?? "",
				amount: Number(p.result.amount),
			})),
		})
	}

	async generatePaymentReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getPaymentReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Payment Report")

		const fixedColumns = [
			{ header: "User Name", key: "userName", width: 20 },
			{ header: "Payment ID", key: "paymentId", width: 12 },
			{ header: "Payment Code", key: "paymentCode", width: 15 },
			{ header: "Payment Date", key: "paymentDate", width: 15 },
			{ header: "Confirm Date", key: "confirmDate", width: 15 },
			{ header: "Amount Paid", key: "amountPaid", width: 12 },
			{ header: "Transaction Fee", key: "transactionFee", width: 15 },
			{ header: "Amount Refunded", key: "amountRefunded", width: 15 },
		]

		addFixedColumns(worksheet, fixedColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows as unknown as Record<string, unknown>[], fixedColumns)
		for (const key of ["amountPaid", "transactionFee", "amountRefunded"]) {
			worksheet.getColumn(key).numFmt = CURRENCY_FORMAT
		}

		const paymentColumns = [
			{ header: "Payment ID", key: "paymentId", width: 12 },
			{ header: "User Name", key: "userName", width: 20 },
		]
		const feeColumns = [
			...paymentColumns,
			{ header: "Player", key: "player", width: 20 },
			{ header: "Event Fee", key: "eventFee", width: 20 },
			{ header: "Amount", key: "amount", width: 12 },
			{ header: "Is Paid", key: "paid", width: 10 },
		]
		const feeSheet = workbook.addWorksheet("Fees")
		addFixedColumns(feeSheet, feeColumns)
		styleHeaderRow(feeSheet, 1)
		const feeRows = rows.flatMap((r) =>
			r.details.map((d) => ({
				paymentId: r.paymentId,
				userName: r.userName,
				...d,
				paid: d.isPaid ? "Yes" : "No",
			})),
		)
		addDataRows(feeSheet, 2, feeRows, feeColumns)
		feeSheet.getColumn("amount").numFmt = CURRENCY_FORMAT

		const refundColumns = [
			...paymentColumns,
			{ header: "Refund Code", key: "refundCode", width: 32 },
			{ header: "Refund Amount", key: "refundAmount", width: 15 },
			{ header: "Refund Date", key: "refundDate", width: 20 },
			{ header: "Status", key: "status", width: 12 },
			{ header: "Issued By", key: "issuedBy", width: 20 },
		]
		const refundSheet = workbook.addWorksheet("Refunds")
		addFixedColumns(refundSheet, refundColumns)
		styleHeaderRow(refundSheet, 1)
		const refundRows = rows.flatMap((r) =>
			r.refunds.map((f) => ({
				paymentId: r.paymentId,
				userName: r.userName,
				...f,
				status: f.confirmed ? "Confirmed" : "Pending",
			})),
		)
		addDataRows(refundSheet, 2, refundRows, refundColumns)
		refundSheet.getColumn("refundAmount").numFmt = CURRENCY_FORMAT

		return generateBuffer(workbook)
	}

	async generateFinanceReportExcel(eventId: number): Promise<Buffer> {
		const report = await this.getFinanceReport(eventId)
		const workbook = createWorkbook()

		const summary = workbook.addWorksheet("Finance Report")
		summary.columns = [{ width: 40 }, { width: 15, style: { numFmt: CURRENCY_FORMAT } }]
		for (const { title, lines } of report.sections) {
			summary.addRow([title]).font = { bold: true, underline: true }
			for (const line of lines) {
				summary.addRow([line.label, line.amount]).font = { bold: line.isTotal === true }
			}
			summary.addRow([])
		}
		for (const warning of report.warnings) summary.addRow([`Check: ${warning}`])

		const detail = workbook.addWorksheet("Detail")
		const columns = [
			{ header: "Section", key: "section", width: 32 },
			{ header: "Line", key: "line", width: 30 },
			{ header: "Date", key: "date", width: 20 },
			{ header: "Name", key: "name", width: 24 },
			{ header: "Description", key: "description", width: 40 },
			{ header: "Reference", key: "reference", width: 32 },
			{ header: "Amount", key: "amount", width: 12 },
		]
		addFixedColumns(detail, columns)
		styleHeaderRow(detail, 1)
		const rows = report.sections.flatMap(({ title, lines }) =>
			lines.flatMap((line) =>
				(line.entries ?? []).map((entry) => ({ section: title, line: line.label, ...entry })),
			),
		)
		addDataRows(detail, 2, rows, columns)
		detail.getColumn("amount").numFmt = CURRENCY_FORMAT

		return generateBuffer(workbook)
	}

	async getResultsReport(eventId: number): Promise<ResultsReport> {
		// Stub: Mock results
		return await Promise.resolve({
			eventId,
			results: [
				{ playerId: 1, position: 1, score: 72 },
				{ playerId: 2, position: 2, score: 75 },
			],
		})
	}

	async getEventResultsReport(eventId: number): Promise<EventResultsReport> {
		const event = await this.events.getCompleteClubEventById(eventId)
		if (!event) throw new Error(`ClubEvent ${eventId} not found`) // Should not happen after validateEvent

		// Get all tournaments for the event
		const tournaments = event.tournaments

		const sections: EventResultsSection[] = []

		// Section 1: Scoring tournament results (stroke, stableford, quota, team)
		const scoringFormats: TournamentFormatValue[] = [
			TournamentFormatChoices.STROKE,
			TournamentFormatChoices.STABLEFORD,
			TournamentFormatChoices.QUOTA,
			TournamentFormatChoices.TEAM,
		]
		const scoringTournaments = tournaments.filter(
			(t) => scoringFormats.includes(t.format) && t.name.toLowerCase() !== "overall",
		)
		if (scoringTournaments.length > 0) {
			const subSections = await Promise.all(
				scoringTournaments.map(async (tournament) => {
					const results = await this.drizzle.db
						.select({
							flight: tournamentResult.flight,
							position: tournamentResult.position,
							score: tournamentResult.score,
							amount: tournamentResult.amount,
							details: tournamentResult.details,
							firstName: player.firstName,
							lastName: player.lastName,
						})
						.from(tournamentResult)
						.innerJoin(player, eq(tournamentResult.playerId, player.id))
						.where(eq(tournamentResult.tournamentId, tournament.id))
						.orderBy(tournamentResult.flight, tournamentResult.position)

					const rows: EventResultsReportRow[] = results.map((result) => ({
						flight: result.flight || undefined,
						position: result.position,
						fullName: `${result.firstName} ${result.lastName}`,
						score: result.score || undefined,
						amount: parseFloat(result.amount),
						team: result.details || undefined,
					}))

					return {
						header: tournament.name,
						rows,
					}
				}),
			)

			sections.push({
				type: "stroke",
				header: `${event.name} Results`,
				subSections,
			})
		}

		// Section 2: Skins results
		const skinsTournaments = tournaments.filter((t) => t.format === TournamentFormatChoices.SKINS)
		if (skinsTournaments.length > 0) {
			const subSections = await Promise.all(
				skinsTournaments.map(async (tournament) => {
					const results = await this.drizzle.db
						.select({
							position: tournamentResult.position,
							amount: tournamentResult.amount,
							summary: tournamentResult.summary,
							firstName: player.firstName,
							lastName: player.lastName,
						})
						.from(tournamentResult)
						.innerJoin(player, eq(tournamentResult.playerId, player.id))
						.where(eq(tournamentResult.tournamentId, tournament.id))
						.orderBy(tournamentResult.summary)

					const rows: EventResultsReportRow[] = results.map((result) => ({
						details: result.summary || undefined,
						skinsWon: result.position,
						fullName: `${result.firstName} ${result.lastName}`,
						amount: parseFloat(result.amount),
					}))

					return {
						header: tournament.name,
						rows,
					}
				}),
			)

			sections.push({
				type: "skins",
				header: `${event.name} Skins`,
				subSections,
			})
		}

		// Section 3: User scored results
		const proxyTournaments = tournaments.filter(
			(t) => t.format === TournamentFormatChoices.USER_SCORED,
		)
		if (proxyTournaments.length > 0) {
			const rows: EventResultsReportRow[] = await Promise.all(
				proxyTournaments.map(async (tournament) => {
					const result = await this.drizzle.db
						.select({
							amount: tournamentResult.amount,
							firstName: player.firstName,
							lastName: player.lastName,
						})
						.from(tournamentResult)
						.innerJoin(player, eq(tournamentResult.playerId, player.id))
						.where(eq(tournamentResult.tournamentId, tournament.id))
						.orderBy(tournamentResult.position)
						.limit(1)
						.then((results) => results[0])

					return {
						tournamentName: tournament.name,
						fullName: result ? `${result.firstName} ${result.lastName}` : "",
						amount: result ? parseFloat(result.amount) : 0,
					}
				}),
			)

			sections.push({
				type: "proxies",
				header: `${event.name} Proxies`,
				rows,
			})
		}

		return {
			eventName: event.name,
			sections,
			emptyRow: {},
		}
	}

	async generateEventResultsReportExcel(eventId: number): Promise<Buffer> {
		const report = await this.getEventResultsReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("ClubEvent Results")

		let currentRow = 1

		for (const section of report.sections) {
			// Add section header
			const headerRow = worksheet.getRow(currentRow)
			headerRow.getCell(1).value = section.header
			headerRow.font = { bold: true, size: 14 }
			currentRow++

			if (section.type === "stroke" || section.type === "skins") {
				// Handle sections with sub-sections
				for (const subSection of section.subSections) {
					// Add sub-section header
					const subHeaderRow = worksheet.getRow(currentRow)
					subHeaderRow.getCell(1).value = subSection.header
					subHeaderRow.font = { bold: true, size: 12 }
					currentRow++

					// Add column headers based on section type
					let columns: Array<{ header: string; key: keyof EventResultsReportRow; width: number }>
					if (section.type === "stroke") {
						columns = [
							{ header: "Flight", key: "flight", width: 10 },
							{ header: "Pos", key: "position", width: 10 },
							{ header: "Player", key: "fullName", width: 20 },
							{ header: "Score", key: "score", width: 8 },
							{ header: "Amount", key: "amount", width: 10 },
							{ header: "Team", key: "team", width: 15 },
						]
					} else {
						// skins
						columns = [
							{ header: "Details", key: "details", width: 15 },
							{ header: "Skins", key: "skinsWon", width: 10 },
							{ header: "Player", key: "fullName", width: 20 },
							{ header: "", key: "flight", width: 5 }, // empty
							{ header: "Amount", key: "amount", width: 10 },
							{ header: "", key: "position", width: 5 }, // empty
						]
					}

					// Set column headers
					for (let i = 0; i < columns.length; i++) {
						worksheet.getRow(currentRow).getCell(i + 1).value = columns[i].header
					}
					worksheet.getRow(currentRow).font = { bold: true }
					currentRow++

					// Add data rows
					for (const row of subSection.rows) {
						for (let i = 0; i < columns.length; i++) {
							const value = row[columns[i].key]
							worksheet.getRow(currentRow).getCell(i + 1).value = value || ""
						}
						currentRow++
					}

					// Add empty row after sub-section
					currentRow++
				}
			} else if (section.type === "proxies") {
				// Handle proxies section
				const columns = [
					{ header: "Tournament Name", key: "tournamentName", width: 20 },
					{ header: "", key: "flight", width: 5 }, // empty
					{ header: "Player", key: "fullName", width: 20 },
					{ header: "", key: "position", width: 5 }, // empty
					{ header: "Amount", key: "amount", width: 10 },
					{ header: "", key: "score", width: 5 }, // empty
				]

				// Set column headers
				for (let i = 0; i < columns.length; i++) {
					worksheet.getRow(currentRow).getCell(i + 1).value = columns[i].header
				}
				worksheet.getRow(currentRow).font = { bold: true }
				currentRow++

				// Add data rows
				for (const row of section.rows) {
					worksheet.getRow(currentRow).getCell(1).value = row.tournamentName || "" // Tournament name
					worksheet.getRow(currentRow).getCell(2).value = "" // empty
					worksheet.getRow(currentRow).getCell(3).value = row.fullName || ""
					worksheet.getRow(currentRow).getCell(4).value = "" // empty
					worksheet.getRow(currentRow).getCell(5).value = row.amount || ""
					worksheet.getRow(currentRow).getCell(6).value = "" // empty
					currentRow++
				}

				// Add empty row after section
				currentRow++
			}

			// Add empty row between sections
			currentRow++
		}

		// Set column widths
		worksheet.columns = [
			{ width: 20 }, // Column 1
			{ width: 5 }, // Column 2
			{ width: 20 }, // Column 3
			{ width: 5 }, // Column 4
			{ width: 10 }, // Column 5
			{ width: 15 }, // Column 6
		]

		return generateBuffer(workbook)
	}

	async getNotesReport(eventId: number): Promise<NotesReportRow[]> {
		await this.validateEvent(eventId)

		const rows = await this.drizzle.db
			.select({
				createdDate: registration.createdDate,
				signedUpBy: registration.signedUpBy,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
				notes: registration.notes,
			})
			.from(registration)
			.leftJoin(authUser, eq(registration.userId, authUser.id))
			.where(
				and(
					eq(registration.eventId, eventId),
					isNotNull(registration.notes),
					sql`${registration.notes} <> ''`,
				),
			)
			.orderBy(desc(registration.createdDate))

		return rows.map((r) => {
			const authName = r.firstName && r.lastName ? `${r.firstName} ${r.lastName}`.trim() : ""
			return {
				createdDate: r.createdDate ? toLocalDatetime(r.createdDate) : "",
				userName: authName || r.signedUpBy || "",
				notes: r.notes ?? "",
			}
		})
	}

	async generateNotesReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getNotesReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Notes")

		const fixedColumns = [
			{ header: "Signup Date", key: "createdDate", width: 20 },
			{ header: "User", key: "userName", width: 25 },
			{ header: "Notes", key: "notes", width: 80 },
		]

		addFixedColumns(worksheet, fixedColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows as unknown as Record<string, unknown>[], fixedColumns)

		return generateBuffer(workbook)
	}

	async getChangeLogReport(eventId: number): Promise<ChangeLogReportRow[]> {
		await this.validateEvent(eventId)

		const rows = await this.drizzle.db
			.select({
				action: registrationChangeLog.action,
				isAdmin: registrationChangeLog.isAdmin,
				details: registrationChangeLog.details,
				createdDate: registrationChangeLog.createdDate,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
			})
			.from(registrationChangeLog)
			.innerJoin(authUser, eq(registrationChangeLog.actorId, authUser.id))
			.where(eq(registrationChangeLog.eventId, eventId))
			.orderBy(desc(registrationChangeLog.createdDate))

		return rows.map((r) => ({
			createdDate: r.createdDate,
			action: r.action,
			actor: `${r.firstName} ${r.lastName}`,
			isAdmin: r.isAdmin === 1,
			details: formatChangeLogDetails(r.action, r.details as Record<string, unknown>),
		}))
	}

	async getSkinsReport(eventId: number): Promise<SkinsReportRow[]> {
		await this.validateEvent(eventId)

		const results = await this.drizzle.db
			.select({
				tournamentName: tournament.name,
				amount: tournamentResult.amount,
				summary: tournamentResult.summary,
				position: tournamentResult.position,
				firstName: player.firstName,
				lastName: player.lastName,
				playerId: player.id,
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.innerJoin(player, eq(tournamentResult.playerId, player.id))
			.where(
				and(eq(tournament.eventId, eventId), eq(tournament.format, TournamentFormatChoices.SKINS)),
			)
			.orderBy(player.lastName, player.firstName, tournament.name)

		const playerMap = new Map<
			number,
			{ firstName: string; lastName: string; entries: string[]; total: number }
		>()

		for (const result of results) {
			let entry = playerMap.get(result.playerId)
			if (!entry) {
				entry = {
					firstName: result.firstName,
					lastName: result.lastName,
					entries: [],
					total: 0,
				}
				playerMap.set(result.playerId, entry)
			}

			const detail = result.summary || `${result.position} skin${result.position === 1 ? "" : "s"}`
			entry.entries.push(`${result.tournamentName}: ${detail}`)
			entry.total += parseFloat(result.amount)
		}

		const rows: SkinsReportRow[] = Array.from(playerMap.values()).map((entry) => ({
			playerName: `${entry.lastName}, ${entry.firstName}`,
			skinsSummary: entry.entries.join(" | "),
			totalAmount: Math.round(entry.total * 100) / 100,
		}))

		rows.sort((a, b) => a.playerName.localeCompare(b.playerName))

		return rows
	}

	async generateSkinsReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getSkinsReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Skins Report")

		const fixedColumns = [
			{ header: "Player Name", key: "playerName", width: 25 },
			{ header: "Skins Summary", key: "skinsSummary", width: 60 },
			{ header: "Total Amount", key: "totalAmount", width: 15 },
		]

		addFixedColumns(worksheet, fixedColumns)
		styleHeaderRow(worksheet, 1)
		addDataRows(worksheet, 2, rows as unknown as Record<string, unknown>[], fixedColumns)

		// Apply currency format to Total Amount column
		const amountColIndex = 3
		for (let i = 2; i <= rows.length + 1; i++) {
			worksheet.getRow(i).getCell(amountColIndex).numFmt = "$#,##0.00"
		}

		return generateBuffer(workbook)
	}

	async generateChangeLogReportExcel(eventId: number): Promise<Buffer> {
		const rows = await this.getChangeLogReport(eventId)

		const workbook = createWorkbook()
		const worksheet = workbook.addWorksheet("Change Log")

		const fixedColumns = [
			{ header: "Time", key: "createdDate", width: 20 },
			{ header: "Action", key: "action", width: 15 },
			{ header: "Actor", key: "actor", width: 20 },
			{ header: "Admin", key: "isAdmin", width: 8 },
			{ header: "Details", key: "details", width: 50 },
		]

		addFixedColumns(worksheet, fixedColumns)
		styleHeaderRow(worksheet, 1)

		const excelRows = rows.map((r) => ({
			...r,
			isAdmin: r.isAdmin ? "Yes" : "No",
		}))
		addDataRows(worksheet, 2, excelRows, fixedColumns)

		return generateBuffer(workbook)
	}
}

function groupByPayment<T extends { paymentId: number }>(rows: T[]): Map<number, T[]> {
	const groups = new Map<number, T[]>()
	for (const row of rows) {
		const group = groups.get(row.paymentId)
		if (group) group.push(row)
		else groups.set(row.paymentId, [row])
	}
	return groups
}

function formatLocation(details: Record<string, unknown>): string {
	const course = details.course as string | undefined
	const start = details.start as string | undefined
	return [course, start].filter(Boolean).join(" — ")
}

function withLocation(details: Record<string, unknown>, text: string): string {
	const location = formatLocation(details)
	return location ? `${location}: ${text}` : text
}

function formatChangeLogDetails(action: string, details: Record<string, unknown>): string {
	switch (action) {
		case "add_players": {
			const players = details.players as string[] | undefined
			const base = players?.length ? `Added ${players.join(", ")}` : "Added players"
			return withLocation(details, base)
		}
		case "drop": {
			const players = details.players as string[] | undefined
			const base = players?.length ? `Dropped ${players.join(", ")}` : "Dropped players"
			return details.refunded ? `${base} (refund initiated)` : base
		}
		case "replace": {
			const dropped = (details.droppedPlayer as string) ?? "unknown"
			const added = (details.addedPlayer as string) ?? "unknown"
			let base = `Replaced ${dropped} with ${added}`
			if (details.feeDifference && Number(details.feeDifference) !== 0) {
				const diff = Number(details.feeDifference)
				base = `${base} (${diff > 0 ? "+" : ""}$${diff.toFixed(2)})`
			}
			return withLocation(details, base)
		}
		case "move": {
			const fromCourse = details.fromCourse as string | undefined
			const from = details.from as string | undefined
			const toCourse = details.toCourse as string | undefined
			const to = details.to as string | undefined
			const source = fromCourse && from ? `${fromCourse} ${from}` : (from ?? fromCourse)
			const dest = toCourse && to ? `${toCourse} ${to}` : (to ?? toCourse)
			if (source && dest) return `Moved from ${source} to ${dest}`
			if (dest) return `Moved to ${dest}`
			return "Moved"
		}
		case "swap": {
			const p1 = (details.player1 as string) ?? "unknown"
			const p2 = (details.player2 as string) ?? "unknown"
			return `Swapped ${p1} and ${p2}`
		}
		case "admin_create": {
			const players = details.players as string[] | undefined
			const names = players?.length ? players.join(", ") : "players"
			const signedUpBy = (details.signedUpBy as string) ?? "admin"
			return `Created registration for ${names} (by ${signedUpBy})`
		}
		case "refund": {
			const amount = details.amount != null ? `$${Number(details.amount).toFixed(2)}` : ""
			return amount ? `Refunded ${amount}` : "Refund processed"
		}
		case "cancel": {
			const players = details.players as string[] | undefined
			return players?.length ? `Cancelled: ${players.join(", ")}` : "Registration cancelled"
		}
		case "expired": {
			const players = details.players as string[] | undefined
			return players?.length ? `Expired: ${players.join(", ")}` : "Registration expired"
		}
		case "add_notes":
		case "update_notes": {
			const notes = details.notes as string | undefined
			return notes ? `Notes: ${notes}` : "Notes updated"
		}
		case "update_fees": {
			const players = details.players as
				{ name: string; fees: { name: string; amount: number }[] }[] | undefined
			if (!players?.length) return "Fees updated"
			const playerSummary = players
				.map((p) => {
					const fees = p.fees.map((f) => `${f.name}: $${Number(f.amount).toFixed(2)}`).join(", ")
					return `${p.name} — ${fees}`
				})
				.join("; ")
			return withLocation(details, playerSummary)
		}
		default:
			return JSON.stringify(details)
	}
}
