import { notFound } from "next/navigation"

import type { Announcement } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteAnnouncement, updateAnnouncement } from "../actions"
import { announcementStatus, eventChoices } from "../announcement-helpers"
import { AnnouncementForm } from "../components/announcement-form"

export default async function AnnouncementPage({
	params,
	searchParams,
}: {
	params: Promise<{ announcementId: string }>
	searchParams: Promise<SearchParams>
}) {
	const announcementId = Number((await params).announcementId)
	if (!Number.isInteger(announcementId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/announcements")
	const announcement = await apiGet<Announcement>(`/announcements/${announcementId}`)
	const events = await eventChoices(announcement.event)

	return (
		<DetailPage
			title={announcement.title}
			description={announcementStatus(announcement)}
			backHref={back}
			backLabel="Announcements"
			actions={
				<DeleteButton
					title={`Delete ${announcement.title}?`}
					description="It is removed from the public home page. Its documents are kept."
					action={deleteAnnouncement.bind(null, announcementId, back)}
				/>
			}
		>
			<AnnouncementForm
				announcement={announcement}
				events={events}
				action={updateAnnouncement.bind(null, announcementId)}
			/>
		</DetailPage>
	)
}
