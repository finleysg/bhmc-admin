import { notFound } from "next/navigation"

import type { Ace } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteAce, updateAce } from "../actions"
import { AceForm } from "../components/ace-form"

export default async function AcePage({
	params,
	searchParams,
}: {
	params: Promise<{ aceId: string }>
	searchParams: Promise<SearchParams>
}) {
	const aceId = Number((await params).aceId)
	if (!Number.isInteger(aceId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/aces")
	const ace = await apiGet<Ace>(`/aces/${aceId}`)
	const name = `${ace.player.firstName} ${ace.player.lastName}`

	return (
		<DetailPage
			title={`${name}, ${ace.holeName}`}
			description={`${ace.season} season`}
			backHref={back}
			backLabel="Aces"
			actions={
				<DeleteButton
					title={`Delete ${name}'s ace?`}
					description="The ace is removed from the public site."
					action={deleteAce.bind(null, aceId, back)}
				/>
			}
		>
			<AceForm ace={ace} action={updateAce.bind(null, aceId)} />
		</DetailPage>
	)
}
