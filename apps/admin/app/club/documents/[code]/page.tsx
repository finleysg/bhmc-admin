import type { ClubDocumentSlot } from "@repo/domain/types"

import { DetailItem, DetailList } from "@/components/detail-list"
import { documentFileName } from "@/lib/documents"
import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { removeClubDocument, updateClubDocumentCode } from "../actions"
import { ClubDocumentCodeForm } from "../components/club-document-code-form"
import { ClubDocumentUpload } from "../components/club-document-upload"

export default async function ClubDocumentPage({
	params,
	searchParams,
}: {
	params: Promise<{ code: string }>
	searchParams: Promise<SearchParams>
}) {
	const { code } = await params
	const back = returnPath((await searchParams).returnTo, "/club/documents")
	const slot = await apiGet<ClubDocumentSlot>(`/club-document-codes/${encodeURIComponent(code)}`)

	return (
		<DetailPage
			title={slot.displayName}
			description={`${slot.code}${slot.location ? ` · ${slot.location}` : ""}`}
			backHref={back}
			backLabel="Club documents"
			actions={
				slot.staticDocumentId !== null && (
					<DeleteButton
						label="Remove"
						title={`Remove ${slot.displayName}?`}
						description="The public site stops linking this document. The document itself is kept."
						action={removeClubDocument.bind(null, slot.staticDocumentId)}
					/>
				)
			}
		>
			{slot.document ? (
				<DetailList>
					<DetailItem
						label="Current file"
						value={
							<a
								href={slot.document.file}
								target="_blank"
								rel="noopener noreferrer"
								className="text-primary hover:underline"
							>
								{documentFileName(slot.document)}
							</a>
						}
					/>
					<DetailItem label="Title" value={slot.document.title} />
					<DetailItem label="Season" value={slot.document.year} />
				</DetailList>
			) : (
				<p className="text-muted-foreground">No document fills this spot yet.</p>
			)}
			<h3 className="font-heading text-lg font-semibold">
				{slot.document ? "Replace the document" : "Upload a document"}
			</h3>
			<ClubDocumentUpload slot={slot} />
			<h3 className="font-heading text-lg font-semibold">Name and location</h3>
			<ClubDocumentCodeForm code={slot} action={updateClubDocumentCode.bind(null, slot.code)} />
		</DetailPage>
	)
}
