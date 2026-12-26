import Link from "next/link"

import type { Choice, Page, Photo } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { seasonOptions } from "../aces/components/ace-format"

const BASE = "/club/photos"

/** Club photos in the public gallery (members' profile pictures are not listed). */
export default async function PhotosPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, ["year", "tag"])
	const [page, tags] = await Promise.all([
		apiGet<Page<Photo>>(`/photos${apiListQuery(params)}`),
		apiGet<Choice[]>("/tags/choices"),
	])
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Photos"
			description={
				<>
					Photos in the public gallery.{" "}
					<Link href="/club/photos/tags" className="text-primary hover:underline">
						Manage tags
					</Link>
				</>
			}
			newHref={`${BASE}/new`}
			newLabel="Upload a photo"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search photos"
					searchPlaceholder="Caption"
					selects={[
						{ name: "year", label: "Season", allLabel: "All seasons", options: seasonOptions() },
						{
							name: "tag",
							label: "Tag",
							allLabel: "Any tag",
							options: tags.map((t) => ({ value: t.name, label: t.name })),
						},
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No photos match."
		>
			<DataTable
				rows={page.items}
				rowKey={(photo) => photo.id}
				rowHref={(photo) => detailHref(`${BASE}/${photo.id}`, here)}
				columns={[
					{ header: "Caption", cell: (photo) => photo.caption || "Untitled" },
					{
						header: "Photo",
						cell: (photo) => (
							// eslint-disable-next-line @next/no-img-element -- media bucket images, already sized by the API
							<img src={photo.imageUrl} alt="" className="h-12 w-16 rounded object-cover" />
						),
						hideBelow: "sm",
					},
					{ header: "Season", cell: (photo) => photo.year },
					{
						header: "Tags",
						cell: (photo) => photo.tags.map((t) => t.tag).join(", ") || "—",
						hideBelow: "md",
					},
				]}
			/>
		</ListPage>
	)
}
