import { notFound } from "next/navigation"

import { POLICY_TYPES, type Policy } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deletePolicy, updatePolicy } from "../actions"
import { PolicyForm } from "../components/policy-form"

export default async function PolicyPage({
	params,
	searchParams,
}: {
	params: Promise<{ policyId: string }>
	searchParams: Promise<SearchParams>
}) {
	const policyId = Number((await params).policyId)
	if (!Number.isInteger(policyId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/policies")
	const policy = await apiGet<Policy>(`/policies/${policyId}`)

	return (
		<DetailPage
			title={policy.title}
			description={`Appears under ${POLICY_TYPES[policy.policyType]}`}
			backHref={back}
			backLabel="Policies"
			actions={
				<DeleteButton
					title={`Delete ${policy.title}?`}
					description="It is removed from the public policies page."
					action={deletePolicy.bind(null, policyId, back)}
				/>
			}
		>
			<PolicyForm policy={policy} action={updatePolicy.bind(null, policyId)} />
		</DetailPage>
	)
}
