import type { ClubDocumentCode, StaticDocument } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { ClubDocumentList } from "./components/club-document-list"

/** The fixed club documents (bylaws, Dam Cup, points...) that the public site links to. */
export default async function ClubDocumentsPage() {
	const [codes, staticDocuments] = await Promise.all([
		apiGet<ClubDocumentCode[]>("/club-document-codes"),
		apiGet<StaticDocument[]>("/static-documents"),
	])

	return (
		<div className="mx-auto max-w-5xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Club documents</h2>
				<p className="text-muted-foreground">
					Each code is a fixed spot on the public site. Upload a document to fill it, or replace the
					current one.
				</p>
			</div>
			<ClubDocumentList codes={codes} staticDocuments={staticDocuments} />
		</div>
	)
}
