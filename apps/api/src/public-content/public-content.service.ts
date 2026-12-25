import { and, asc, desc, eq, gte, inArray, like, lte, ne, sql, type SQL } from "drizzle-orm"

import { Inject, Injectable } from "@nestjs/common"

import { containing, fromMysqlDatetime } from "../common"
import {
	ace,
	announcement,
	announcementDocuments,
	boardMember,
	champion,
	contentTag,
	damCup,
	document,
	type DocumentRow,
	DrizzleService,
	event,
	lowScore,
	pageContent,
	photo,
	photoTag,
	player,
	policy,
	staticDocument,
	toDbString,
	tournament,
	tournamentPoints,
} from "../database"
import { MediaStorageService } from "../media"
import { toPublicPhoto } from "../photos"

const GALLERY_PAGE_SIZE = 15
const MAX_TOP = 100
const MAX_RANDOM_PHOTOS = 10

/** All that anyone may see of a player: contact details and birth dates need a sign-in. */
const playerName = { id: player.id, first_name: player.firstName, last_name: player.lastName }

/** Read-only queries for the public site, answering in the snake_case bodies Django used. */
@Injectable()
export class PublicContentService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(MediaStorageService) private readonly media: MediaStorageService,
	) {}

	/** The announcements on display now, newest first. The site applies `visibility`. */
	async news() {
		const now = toDbString(new Date())
		const rows = await this.drizzle.db
			.select()
			.from(announcement)
			.where(and(lte(announcement.starts, now), gte(announcement.expires, now)))
			.orderBy(desc(announcement.id))
		if (rows.length === 0) return []

		const attached = await this.drizzle.db
			.select({
				announcementId: announcementDocuments.announcementId,
				document,
				eventType: event.eventType,
			})
			.from(announcementDocuments)
			.innerJoin(document, eq(document.id, announcementDocuments.documentId))
			.leftJoin(event, eq(event.id, document.eventId))
			.where(
				inArray(
					announcementDocuments.announcementId,
					rows.map((row) => row.id),
				),
			)
			.orderBy(asc(document.id))
		return rows.map((row) => ({
			id: row.id,
			title: row.title,
			text: row.text,
			visibility: row.visibility,
			starts: fromMysqlDatetime(row.starts),
			expires: fromMysqlDatetime(row.expires),
			event: row.eventId,
			documents: attached
				.filter((a) => a.announcementId === row.id)
				.map((a) => this.toDocument(a.document, a.eventType)),
		}))
	}

	pageContent(key?: string) {
		return this.drizzle.db
			.select()
			.from(pageContent)
			.where(key === undefined ? undefined : eq(pageContent.key, key))
			.orderBy(asc(pageContent.id))
	}

	policies(policyType?: string) {
		return this.drizzle.db
			.select({
				id: policy.id,
				policy_type: policy.policyType,
				title: policy.title,
				description: policy.description,
			})
			.from(policy)
			.where(policyType === undefined ? undefined : eq(policy.policyType, policyType))
			.orderBy(asc(policy.id))
	}

	/** Documents, latest year first. */
	async documents(filter: { year?: number; eventId?: number; documentType?: string }) {
		const where: SQL[] = []
		if (filter.year !== undefined) where.push(eq(document.year, filter.year))
		if (filter.eventId !== undefined) where.push(eq(document.eventId, filter.eventId))
		if (filter.documentType !== undefined) {
			where.push(eq(document.documentType, filter.documentType))
		}
		const rows = await this.drizzle.db
			.select({ document, eventType: event.eventType })
			.from(document)
			.leftJoin(event, eq(event.id, document.eventId))
			.where(and(...where))
			.orderBy(desc(document.year), asc(document.id))
		return rows.map((row) => this.toDocument(row.document, row.eventType))
	}

	async staticDocuments(code?: string) {
		const rows = await this.drizzle.db
			.select({ staticDocument, document, eventType: event.eventType })
			.from(staticDocument)
			.innerJoin(document, eq(document.id, staticDocument.documentId))
			.leftJoin(event, eq(event.id, document.eventId))
			.where(code === undefined ? undefined : eq(staticDocument.code, code))
			.orderBy(asc(staticDocument.id))
		return rows.map((row) => ({
			id: row.staticDocument.id,
			code: row.staticDocument.code,
			document: this.toDocument(row.document, row.eventType),
		}))
	}

	board() {
		return this.drizzle.db
			.select({
				id: boardMember.id,
				player: playerName,
				role: boardMember.role,
				term_expires: boardMember.termExpires,
			})
			.from(boardMember)
			.innerJoin(player, eq(player.id, boardMember.playerId))
			.orderBy(asc(boardMember.id))
	}

	/** Holes in one: a season's in the order entered, a player's latest season first. */
	aces(filter: { season?: number; playerId?: number }) {
		const where: SQL[] = []
		if (filter.season !== undefined) where.push(eq(ace.season, filter.season))
		if (filter.playerId !== undefined) where.push(eq(ace.playerId, filter.playerId))
		return this.drizzle.db
			.select({
				id: ace.id,
				season: ace.season,
				hole_name: ace.holeName,
				player: playerName,
				shot_date: ace.shotDate,
			})
			.from(ace)
			.innerJoin(player, eq(player.id, ace.playerId))
			.where(and(...where))
			.orderBy(...(filter.playerId === undefined ? [] : [desc(ace.season)]), asc(ace.id))
	}

	async champions(filter: { season?: number; playerId?: number }) {
		const where: SQL[] = []
		if (filter.season !== undefined) where.push(eq(champion.season, filter.season))
		if (filter.playerId !== undefined) where.push(eq(champion.playerId, filter.playerId))
		const rows = await this.drizzle.db
			.select({
				id: champion.id,
				season: champion.season,
				event: champion.eventId,
				event_name: champion.eventName,
				event_display_name: event.name,
				event_start_date: event.startDate,
				flight: champion.flight,
				player: playerName,
				team_id: champion.teamId,
				score: champion.score,
				is_net: champion.isNet,
			})
			.from(champion)
			.innerJoin(player, eq(player.id, champion.playerId))
			.leftJoin(event, eq(event.id, champion.eventId))
			.where(and(...where))
			.orderBy(asc(event.startDate), asc(champion.flight), asc(champion.isNet), asc(champion.id))
		return rows.map((row) => ({ ...row, is_net: Boolean(row.is_net) }))
	}

	async lowScores(season?: number) {
		const rows = await this.drizzle.db
			.select({
				id: lowScore.id,
				season: lowScore.season,
				course_name: lowScore.courseName,
				player: playerName,
				score: lowScore.score,
				is_net: lowScore.isNet,
			})
			.from(lowScore)
			.innerJoin(player, eq(player.id, lowScore.playerId))
			.where(season === undefined ? undefined : eq(lowScore.season, season))
			.orderBy(asc(lowScore.id))
		return rows.map((row) => ({ ...row, is_net: Boolean(row.is_net) }))
	}

	/** Dam Cup results, latest season first. */
	damCup() {
		return this.drizzle.db
			.select({
				id: damCup.id,
				season: damCup.season,
				good_guys: damCup.goodGuys,
				bad_guys: damCup.badGuys,
				site: damCup.site,
			})
			.from(damCup)
			.orderBy(desc(damCup.season))
	}

	topPoints(filter: { season: number; isNet: boolean; top: number }) {
		const total = sql<number>`SUM(${tournamentPoints.points})`.mapWith(Number)
		return this.drizzle.db
			.select({ ...playerName, total_points: total })
			.from(tournamentPoints)
			.innerJoin(tournament, eq(tournament.id, tournamentPoints.tournamentId))
			.innerJoin(event, eq(event.id, tournament.eventId))
			.innerJoin(player, eq(player.id, tournamentPoints.playerId))
			.where(and(eq(event.season, filter.season), eq(tournament.isNet, filter.isNet ? 1 : 0)))
			.groupBy(player.id, player.firstName, player.lastName)
			.orderBy(desc(total), asc(player.lastName), asc(player.id))
			.limit(clamp(filter.top, MAX_TOP))
	}

	/** Club photos, latest year first; `next` is the next page's number, or null on the last. */
	async photos(filter: { page: number; tags: string[] }) {
		const page = Math.max(filter.page, 1)
		const rows = await this.drizzle.db
			.select()
			.from(photo)
			.where(this.clubPhotos(filter.tags))
			.orderBy(desc(photo.year), asc(photo.caption), asc(photo.id))
			.limit(GALLERY_PAGE_SIZE + 1)
			.offset((page - 1) * GALLERY_PAGE_SIZE)
		return {
			next: rows.length > GALLERY_PAGE_SIZE ? page + 1 : null,
			results: rows.slice(0, GALLERY_PAGE_SIZE).map((row) => toPublicPhoto(row, this.media)),
		}
	}

	async randomPhotos(filter: { take: number; tags: string[] }) {
		const rows = await this.drizzle.db
			.select()
			.from(photo)
			.where(this.clubPhotos(filter.tags))
			.orderBy(sql`RAND()`)
			.limit(clamp(filter.take, MAX_RANDOM_PHOTOS))
		return rows.map((row) => toPublicPhoto(row, this.media))
	}

	/** Photos with a tag containing each name. Profile pictures have year 0 and are left out. */
	private clubPhotos(tags: string[]): SQL | undefined {
		return and(
			ne(photo.year, 0),
			...tags.map((tag) =>
				inArray(
					photo.id,
					this.drizzle.db
						.select({ id: photoTag.photoId })
						.from(photoTag)
						.innerJoin(contentTag, eq(contentTag.id, photoTag.tagId))
						.where(like(contentTag.name, containing(tag))),
				),
			),
		)
	}

	private toDocument(row: DocumentRow, eventType: string | null) {
		return {
			id: row.id,
			year: row.year,
			title: row.title,
			document_type: row.documentType,
			file: row.file ? this.media.url(row.file) : null,
			event: row.eventId,
			event_type: eventType,
			last_update: fromMysqlDatetime(row.lastUpdate),
		}
	}
}

const clamp = (n: number, max: number) => Math.min(Math.max(n, 1), max)
