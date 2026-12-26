import { and, asc, eq, inArray, ne, or } from "drizzle-orm"
import { z } from "zod"

import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common"
import type { DjangoUser } from "@repo/domain/types"

import type { AuditContext } from "../audit"
import { AuthUserRepository } from "../auth"
import { fromMysqlDatetime, parseBody } from "../common"
import {
	course,
	DrizzleService,
	event,
	eventScore,
	eventScorecard,
	hole,
	photo,
	player,
	playerFavorites,
	tee,
	tournament,
	tournamentPoints,
	tournamentResult,
} from "../database"
import { MediaStorageService } from "../media"
import { toPublicPhoto } from "../photos"
import { PlayerService } from "../registration"

/** A blank form field means none. */
const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.nullish()
		.transform((v) => v || null)

const profileSchema = z.object({
	first_name: z.string().trim().min(1).max(30),
	last_name: z.string().trim().min(1).max(30),
	email: z.string().trim().max(150).pipe(z.email("Enter a valid email address.")),
	ghin: optionalText(8),
	birth_date: z.preprocess((v) => v || null, z.iso.date().nullable()),
	phone_number: optionalText(20),
})

const tournamentColumns = {
	id: tournament.id,
	event: tournament.eventId,
	round: tournament.roundId,
	name: tournament.name,
	format: tournament.format,
	is_net: tournament.isNet,
	gg_id: tournament.ggId,
	gg_spec_id: tournament.ggSpecId,
}

/** What signed-in members read and save on the public site, in the snake_case bodies Django used. */
@Injectable()
export class MembersService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(MediaStorageService) private readonly media: MediaStorageService,
		@Inject(PlayerService) private readonly players: PlayerService,
		@Inject(AuthUserRepository) private readonly users: AuthUserRepository,
	) {}

	/** The member's own details. */
	async player(playerId: number) {
		const { player: row, picture } = await this.findPlayer(playerId)
		return {
			id: row.id,
			first_name: row.firstName,
			last_name: row.lastName,
			email: row.email,
			phone_number: row.phoneNumber,
			ghin: row.ghin,
			tee: row.tee,
			birth_date: row.birthDate,
			profile_picture: picture,
			is_member: Boolean(row.isMember),
			last_season: row.lastSeason,
		}
	}

	/** What members may see of each other: how to reach them, but no birth date or GHIN. */
	async profile(playerId: number) {
		const { player: row, picture } = await this.findPlayer(playerId)
		return {
			id: row.id,
			first_name: row.firstName,
			last_name: row.lastName,
			email: row.email,
			phone_number: row.phoneNumber,
			tee: row.tee,
			profile_picture: picture,
			is_member: Boolean(row.isMember),
		}
	}

	/** Saves a member's own details. Their sign-in email and name change with them. */
	async updatePlayer(user: DjangoUser, body: unknown, audit: AuditContext): Promise<void> {
		const input = parseBody(profileSchema, body)
		const taken = await this.drizzle.db
			.select({ email: player.email, ghin: player.ghin })
			.from(player)
			.where(
				and(
					ne(player.id, user.playerId),
					or(
						eq(player.email, input.email),
						input.ghin === null ? undefined : eq(player.ghin, input.ghin),
					),
				),
			)
		if (input.ghin !== null && taken.some((row) => row.ghin === input.ghin)) {
			throw new ConflictException("That GHIN belongs to another player")
		}
		const logins = await this.users.findLoginsByEmail(input.email)
		if (taken.length > 0 || logins.some((login) => login.id !== user.id)) {
			throw new ConflictException("That email belongs to another player")
		}
		await this.players.updatePlayer(
			user.playerId,
			{
				firstName: input.first_name,
				lastName: input.last_name,
				email: input.email,
				ghin: input.ghin,
				birthDate: input.birth_date,
				phoneNumber: input.phone_number,
			},
			audit,
		)
	}

	friends(playerId: number) {
		return this.drizzle.db
			.select({
				id: player.id,
				first_name: player.firstName,
				last_name: player.lastName,
				email: player.email,
				birth_date: player.birthDate,
				is_member: player.isMember,
				last_season: player.lastSeason,
			})
			.from(playerFavorites)
			.innerJoin(player, eq(player.id, playerFavorites.toPlayerId))
			.where(eq(playerFavorites.fromPlayerId, playerId))
			.orderBy(asc(player.id))
			.then((rows) => rows.map((row) => ({ ...row, is_member: Boolean(row.is_member) })))
	}

	/** Adding a friend again changes nothing. */
	async addFriend(playerId: number, friendId: number): Promise<void> {
		await this.findPlayer(friendId)
		await this.drizzle.db
			.insert(playerFavorites)
			.values({ fromPlayerId: playerId, toPlayerId: friendId })
			.onDuplicateKeyUpdate({ set: { toPlayerId: friendId } })
	}

	async removeFriend(playerId: number, friendId: number): Promise<void> {
		await this.drizzle.db
			.delete(playerFavorites)
			.where(
				and(eq(playerFavorites.fromPlayerId, playerId), eq(playerFavorites.toPlayerId, friendId)),
			)
	}

	async scores(playerId: number, season?: number) {
		const cards = await this.drizzle.db
			.select({ card: eventScorecard, course, tee })
			.from(eventScorecard)
			.innerJoin(event, eq(event.id, eventScorecard.eventId))
			.leftJoin(course, eq(course.id, eventScorecard.courseId))
			.leftJoin(tee, eq(tee.id, eventScorecard.teeId))
			.where(
				and(eq(eventScorecard.playerId, playerId), season ? eq(event.season, season) : undefined),
			)
			.orderBy(asc(event.startDate), asc(eventScorecard.id))
		if (cards.length === 0) return []

		const scores = await this.drizzle.db
			.select({ score: eventScore, hole })
			.from(eventScore)
			.innerJoin(hole, eq(hole.id, eventScore.holeId))
			.where(
				inArray(
					eventScore.scorecardId,
					cards.map((row) => row.card.id),
				),
			)
			.orderBy(asc(hole.holeNumber), asc(eventScore.id))
		return cards.map((row) => ({
			id: row.card.id,
			event: row.card.eventId,
			player: row.card.playerId,
			course: row.course && {
				id: row.course.id,
				name: row.course.name,
				number_of_holes: row.course.numberOfHoles,
				color: row.course.color,
			},
			tee: row.tee && {
				id: row.tee.id,
				course: row.tee.courseId,
				name: row.tee.name,
				gg_id: row.tee.ggId,
				color: row.tee.color,
			},
			handicap_index: row.card.handicapIndex,
			course_handicap: row.card.courseHandicap,
			scores: scores
				.filter(({ score }) => score.scorecardId === row.card.id)
				.map(({ score, hole: h }) => ({
					id: score.id,
					hole: { id: h.id, course: h.courseId, hole_number: h.holeNumber, par: h.par },
					score: score.score,
					is_net: Boolean(score.isNet),
				})),
		}))
	}

	/** Tournament results with their payouts. */
	async results(playerId: number, season?: number) {
		const rows = await this.drizzle.db
			.select({
				id: tournamentResult.id,
				tournament: tournamentColumns,
				player: tournamentResult.playerId,
				team_id: tournamentResult.teamId,
				position: tournamentResult.position,
				score: tournamentResult.score,
				amount: tournamentResult.amount,
				payout_type: tournamentResult.payoutType,
				payout_to: tournamentResult.payoutTo,
				payout_status: tournamentResult.payoutStatus,
				flight: tournamentResult.flight,
				summary: tournamentResult.summary,
				details: tournamentResult.details,
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournament.id, tournamentResult.tournamentId))
			.innerJoin(event, eq(event.id, tournament.eventId))
			.where(
				and(eq(tournamentResult.playerId, playerId), season ? eq(event.season, season) : undefined),
			)
			.orderBy(asc(tournament.id))
		return rows.map(withNetFlag)
	}

	async points(playerId: number, season?: number) {
		const rows = await this.drizzle.db
			.select({
				id: tournamentPoints.id,
				tournament: tournamentColumns,
				player: tournamentPoints.playerId,
				position: tournamentPoints.position,
				score: tournamentPoints.score,
				points: tournamentPoints.points,
				details: tournamentPoints.details,
				create_date: tournamentPoints.createDate,
			})
			.from(tournamentPoints)
			.innerJoin(tournament, eq(tournament.id, tournamentPoints.tournamentId))
			.innerJoin(event, eq(event.id, tournament.eventId))
			.where(
				and(eq(tournamentPoints.playerId, playerId), season ? eq(event.season, season) : undefined),
			)
			.orderBy(asc(tournamentPoints.id))
		return rows.map((row) => ({
			...withNetFlag(row),
			create_date: fromMysqlDatetime(row.create_date),
		}))
	}

	private async findPlayer(playerId: number) {
		const [row] = await this.drizzle.db
			.select({ player, photo })
			.from(player)
			.leftJoin(photo, eq(photo.id, player.profilePictureId))
			.where(eq(player.id, playerId))
		if (!row) throw new NotFoundException(`Player ${playerId} not found`)
		return { player: row.player, picture: row.photo && toPublicPhoto(row.photo, this.media) }
	}
}

function withNetFlag<T extends { tournament: { is_net: number } }>(row: T) {
	return { ...row, tournament: { ...row.tournament, is_net: Boolean(row.tournament.is_net) } }
}
