import { notFound } from "next/navigation"

import { DOCUMENT_TYPES, type Document, type Page } from "@repo/domain/types"

import { documentFileName } from "@/lib/documents"
import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

/** The event's documents: tee times, flights, results, and the like. */
export default async function EventDocumentsPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string }>
	searchParams: Promise<SearchParams>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const base = `/events/${eventId}/documents`
	const list = parseListParams(await searchParams, ["type"])
	const page = await apiGet<Page<Document>>(
		`/documents${apiListQuery({ ...list, filters: { ...list.filters, eventId: String(eventId) } })}`,
	)
	const here = listHref(base, list)

	return (
		<ListPage
			title="Documents"
			newHref={`${base}/new`}
			newLabel="Add document"
			filters={
				<ListFilters
					q={list.q}
					values={list.filters}
					searchLabel="Search documents"
					searchPlaceholder="Title"
					selects={[
						{
							name: "type",
							label: "Type",
							allLabel: "Every type",
							options: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
						},
					]}
				/>
			}
			page={page}
			basePath={base}
			params={list}
			emptyMessage="No documents match."
		>
			<DataTable
				rows={page.items}
				rowKey={(doc) => doc.id}
				rowHref={(doc) => detailHref(`${base}/${doc.id}`, here)}
				columns={[
					{ header: "Title", cell: (doc) => doc.title },
					{ header: "Type", cell: (doc) => DOCUMENT_TYPES[doc.documentType] ?? doc.documentType },
					{
						header: "File",
						cell: (doc) => documentFileName(doc),
						className: "max-w-56 truncate",
						hideBelow: "sm",
					},
				]}
			/>
		</ListPage>
	)
}
