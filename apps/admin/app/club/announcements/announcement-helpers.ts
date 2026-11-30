import {
	ANNOUNCEMENT_STATUSES,
	type Announcement,
	type AnnouncementStatus,
	type ClubEvent,
} from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import type { EventChoice } from "./components/announcement-form"

/** Where an announcement is in its display window right now. */
export function announcementStatus(a: Pick<Announcement, "starts" | "expires">): string {
	const now = Date.now()
	const status: AnnouncementStatus =
		now < Date.parse(a.starts) ? "upcoming" : now > Date.parse(a.expires) ? "expired" : "current"
	return ANNOUNCEMENT_STATUSES[status]
}

/** This season's events to link an announcement to, plus the event it already links. */
export async function eventChoices(current: Announcement["event"] = null): Promise<EventChoice[]> {
	const season = new Date().getFullYear()
	const events = (await apiGet<ClubEvent[]>(`/events?season=${season}`)).map((e) => ({
		id: e.id,
		name: e.name,
		startDate: e.startDate,
	}))
	return current && !events.some((e) => e.id === current.id) ? [current, ...events] : events
}
