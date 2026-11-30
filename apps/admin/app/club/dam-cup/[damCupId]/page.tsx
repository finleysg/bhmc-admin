import { notFound } from "next/navigation"

import type { DamCupResult } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteDamCup, updateDamCup } from "../actions"
import { DamCupForm } from "../components/dam-cup-form"

export default async function DamCupResultPage({
	params,
	searchParams,
}: {
	params: Promise<{ damCupId: string }>
	searchParams: Promise<SearchParams>
}) {
	const damCupId = Number((await params).damCupId)
	if (!Number.isInteger(damCupId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/dam-cup")
	const result = await apiGet<DamCupResult>(`/dam-cup/${damCupId}`)

	return (
		<DetailPage
			title={`${result.season} Dam Cup`}
			description={`Good Guys ${result.goodGuys}, Bad Guys ${result.badGuys} at ${result.site}`}
			backHref={back}
			backLabel="Dam Cup"
			actions={
				<DeleteButton
					title={`Delete the ${result.season} result?`}
					description="It is removed from the public Dam Cup page."
					action={deleteDamCup.bind(null, damCupId, back)}
				/>
			}
		>
			<DamCupForm result={result} action={updateDamCup.bind(null, damCupId)} />
		</DetailPage>
	)
}
