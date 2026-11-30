import { notFound } from "next/navigation"

import type { PageContent } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { updatePageContent } from "../actions"
import { PageContentForm } from "../components/page-content-form"

export default async function PageContentPage({
	params,
	searchParams,
}: {
	params: Promise<{ pageContentId: string }>
	searchParams: Promise<SearchParams>
}) {
	const pageContentId = Number((await params).pageContentId)
	if (!Number.isInteger(pageContentId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/page-content")
	const pageContent = await apiGet<PageContent>(`/page-content/${pageContentId}`)

	return (
		<DetailPage
			title={pageContent.title ?? pageContent.key}
			description={`Key: ${pageContent.key}`}
			backHref={back}
			backLabel="Page content"
		>
			<PageContentForm
				pageContent={pageContent}
				action={updatePageContent.bind(null, pageContentId)}
			/>
		</DetailPage>
	)
}
