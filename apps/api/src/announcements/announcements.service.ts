import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common"
import {
	ANNOUNCEMENT_VISIBILITY,
	type Announcement,
	type AnnouncementVisibility,
	type Page,
} from "@repo/domain/types"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import {
	fromMysqlDatetime,
	keepLineEndings,
	parseBody,
	toMysqlDatetime,
	toPage,
	type Paging,
} from "../common"
import { DrizzleService, type AnnouncementRow } from "../database"
import { PublicSiteService } from "../public-site"

import {
	AnnouncementsRepository,
	type AnnouncementFilter,
	type AnnouncementValues,
} from "./announcements.repository"
import { toAnnouncement } from "./mappers"

type Tx = Parameters<Parameters<DrizzleService["db"]["transaction"]>[0]>[0]

const title = z.string().trim().min(1).max(200)
const text = z.string().trim().min(1)
const when = z
	.string()
	.refine((v) => !Number.isNaN(Date.parse(v)), "Not a date and time")
	.transform(toMysqlDatetime)
const visibility = z.enum(
	Object.keys(ANNOUNCEMENT_VISIBILITY) as [AnnouncementVisibility, ...AnnouncementVisibility[]],
)
const eventId = z.number().int().positive().nullable()
const documentIds = z
	.array(z.number().int().positive())
	.max(20)
	.transform((ids) => [...new Set(ids)].sort((a, b) => a - b))

const announcementFields = z.object({
	title,
	text,
	starts: when,
	expires: when,
	visibility: visibility.default("A"),
	eventId: eventId.default(null),
	documentIds: documentIds.default([]),
})

/** Only the fields given change. */
const announcementUpdate = z.object({
	title: title.optional(),
	text: text.optional(),
	starts: when.optional(),
	expires: when.optional(),
	visibility: visibility.optional(),
	eventId: eventId.optional(),
	documentIds: documentIds.optional(),
})

/** The fields an audit entry compares, with readable dates. */
function audited(values: AnnouncementValues, documentIds: number[]) {
	return {
		title: values.title,
		text: values.text,
		starts: fromMysqlDatetime(values.starts),
		expires: fromMysqlDatetime(values.expires),
		visibility: values.visibility,
		eventId: values.eventId,
		documentIds,
	}
}

const valuesOf = (row: AnnouncementRow): AnnouncementValues => ({
	title: row.title,
	text: row.text,
	starts: row.starts,
	expires: row.expires,
	visibility: row.visibility,
	eventId: row.eventId,
})

const PUBLIC_TAGS = ["announcements"]

/**
 * The news items on the public home page (Club Admin). Each write is audited and clears the
 * public site's cache. Django keeps serving them to the public site.
 */
@Injectable()
export class AnnouncementsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AnnouncementsRepository) private readonly repository: AnnouncementsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	async list(filter: AnnouncementFilter, paging: Paging): Promise<Page<Announcement>> {
		const { rows, total } = await this.repository.list(filter, paging)
		const documents = await this.repository.documentsFor(rows.map((r) => r.announcement.id))
		return toPage(
			rows.map((r) =>
				toAnnouncement(
					r.announcement,
					r.event,
					documents.filter((d) => d.announcementId === r.announcement.id),
				),
			),
			total,
			paging,
		)
	}

	async get(id: number): Promise<Announcement> {
		const row = await this.repository.find(id)
		if (!row) throw new NotFoundException(`Announcement ${id} not found`)
		const documents = await this.repository.documentsFor([id])
		return toAnnouncement(row.announcement, row.event, documents)
	}

	async create(body: unknown, context: AuditContext): Promise<Announcement> {
		const { documentIds, ...values } = parseBody(announcementFields, body)
		const id = await this.drizzle.db.transaction(async (tx) => {
			await this.check(tx, values, documentIds)
			const id = await this.repository.insert(tx, values)
			await this.repository.setDocuments(tx, id, documentIds)
			await this.audit.record(tx, context, {
				operation: "announcement.create",
				entityType: "announcement",
				entityId: id,
				before: {},
				after: audited(values, documentIds),
			})
			return id
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	async update(id: number, body: unknown, context: AuditContext): Promise<Announcement> {
		const { documentIds: newDocumentIds, ...changes } = parseBody(announcementUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lock(tx, id)
			if (!row) throw new NotFoundException(`Announcement ${id} not found`)
			const before = valuesOf(row)
			const beforeDocuments = await this.repository.documentIds(tx, id)
			const after = { ...before, ...changes }
			after.text = keepLineEndings(before.text, after.text)
			const afterDocuments = newDocumentIds ?? beforeDocuments
			await this.check(tx, after, newDocumentIds ?? [])
			const wrote = await this.audit.record(tx, context, {
				operation: "announcement.update",
				entityType: "announcement",
				entityId: id,
				before: audited(before, beforeDocuments),
				after: audited(after, afterDocuments),
			})
			if (wrote) {
				await this.repository.update(tx, id, after)
				if (newDocumentIds) await this.repository.setDocuments(tx, id, newDocumentIds)
			}
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	async delete(id: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lock(tx, id)
			if (!row) throw new NotFoundException(`Announcement ${id} not found`)
			const before = audited(valuesOf(row), await this.repository.documentIds(tx, id))
			await this.repository.delete(tx, id)
			await this.audit.record(tx, context, {
				operation: "announcement.delete",
				entityType: "announcement",
				entityId: id,
				before,
				after: cleared(before),
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}

	/** It ends after it starts, and its event and documents exist. */
	private async check(tx: Tx, values: AnnouncementValues, documentIds: number[]): Promise<void> {
		if (values.expires <= values.starts) {
			throw new BadRequestException("expires: Must be after it starts")
		}
		if (values.eventId !== null && !(await this.repository.eventExists(tx, values.eventId))) {
			throw new BadRequestException(`Event ${values.eventId} does not exist`)
		}
		const missing = await this.repository.missingDocuments(tx, documentIds)
		if (missing.length > 0) {
			throw new BadRequestException(`No such document: ${missing.join(", ")}`)
		}
	}
}
