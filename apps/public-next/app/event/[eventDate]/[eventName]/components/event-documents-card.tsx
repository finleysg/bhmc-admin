import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DocumentCard } from "@/components/document-card"
import { fetchApi, fetchDjango } from "@/lib/fetchers"
import type { Document } from "@/lib/types"

/** A document published from the club's document library (see /api/library/[id]). */
interface PublishedDocument {
	id: number
	title: string
	documentType: string
	updatedAt: string
}

interface EventDocumentsCardProps {
	eventId: number
}

export async function EventDocumentsCard({ eventId }: EventDocumentsCardProps) {
	const [legacy, published] = await Promise.all([
		fetchDjango<Document[]>(`/documents/?event_id=${eventId}`, { tags: ["documents"] }).catch(
			() => [] as Document[],
		),
		fetchApi<PublishedDocument[]>(`/public/events/${eventId}/documents`, {
			tags: ["documents"],
		}).catch(() => [] as PublishedDocument[]),
	])
	const documents = [
		...published.map((doc) => ({
			key: `library-${doc.id}`,
			title: doc.title,
			file: `/api/library/${doc.id}`,
			lastUpdate: doc.updatedAt,
		})),
		...legacy.map((doc) => ({
			key: `document-${doc.id}`,
			title: doc.title,
			file: doc.file,
			lastUpdate: doc.last_update,
		})),
	]

	if (documents.length === 0) {
		return null
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-md font-heading text-primary">Documents</CardTitle>
			</CardHeader>
			<CardContent>
				<div className="space-y-1">
					{documents.map((doc) => (
						<DocumentCard
							key={doc.key}
							title={doc.title}
							file={doc.file}
							lastUpdate={doc.lastUpdate}
						/>
					))}
				</div>
			</CardContent>
		</Card>
	)
}
