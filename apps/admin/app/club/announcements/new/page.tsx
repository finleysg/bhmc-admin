import { DetailPage } from "@/components/list"

import { createAnnouncement } from "../actions"
import { eventChoices } from "../announcement-helpers"
import { AnnouncementForm } from "../components/announcement-form"

export default async function NewAnnouncementPage() {
	const events = await eventChoices()

	return (
		<DetailPage title="New announcement" backHref="/club/announcements" backLabel="Announcements">
			<AnnouncementForm events={events} action={createAnnouncement} />
		</DetailPage>
	)
}
