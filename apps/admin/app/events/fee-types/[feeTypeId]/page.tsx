import { notFound } from "next/navigation"

import type { FeeTypeUsage } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteFeeType, updateFeeType } from "../actions"
import { FeeTypeForm } from "../components/fee-type-form"

export default async function FeeTypePage({
	params,
	searchParams,
}: {
	params: Promise<{ feeTypeId: string }>
	searchParams: Promise<SearchParams>
}) {
	const feeTypeId = Number((await params).feeTypeId)
	if (!Number.isInteger(feeTypeId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/events/fee-types")
	const feeType = await apiGet<FeeTypeUsage>(`/fee-types/${feeTypeId}`)
	const used = feeType.eventFees > 0

	return (
		<DetailPage
			title={feeType.name}
			description={
				used
					? `Used by ${feeType.eventFees} event fees. A new name shows on those events' public pages.`
					: "No event uses this fee type."
			}
			backHref={back}
			backLabel="Fee types"
			actions={
				<DeleteButton
					title={`Delete ${feeType.name}?`}
					description="No event uses this fee type."
					disabled={used}
					action={deleteFeeType.bind(null, feeTypeId, back)}
				/>
			}
		>
			<FeeTypeForm feeType={feeType} action={updateFeeType.bind(null, feeTypeId)} />
		</DetailPage>
	)
}
