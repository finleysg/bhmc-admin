import { notFound } from "next/navigation"

import type { TagUsage } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteTag, renameTag } from "../actions"
import { TagForm } from "../tag-form"
import { tagUses } from "../tag-uses"

export default async function TagPage({
	params,
	searchParams,
}: {
	params: Promise<{ tagId: string }>
	searchParams: Promise<SearchParams>
}) {
	const tagId = Number((await params).tagId)
	if (!Number.isInteger(tagId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/photos/tags")
	const tag = await apiGet<TagUsage>(`/tags/${tagId}`)
	const unused = tag.photos + tag.documents + tag.events === 0

	return (
		<DetailPage
			title={tag.name}
			description={`Used by: ${tagUses(tag)}. Only unused tags can be deleted.`}
			backHref={back}
			backLabel="Photo tags"
			actions={
				<DeleteButton
					title={`Delete ${tag.name}?`}
					description="No photo, document, or event uses this tag."
					disabled={!unused}
					action={deleteTag.bind(null, tagId, back)}
				/>
			}
		>
			<TagForm tag={tag} action={renameTag.bind(null, tagId)} />
		</DetailPage>
	)
}
