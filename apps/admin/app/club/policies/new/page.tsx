import type { PolicyTypeCode } from "@repo/domain/types"

import { DetailPage } from "@/components/list"

import { createPolicy } from "../actions"
import { PolicyForm } from "../components/policy-form"

export default async function NewPolicyPage({
	searchParams,
}: {
	searchParams: Promise<{ type?: string }>
}) {
	const { type } = await searchParams

	return (
		<DetailPage title="New policy" backHref="/club/policies" backLabel="Policies">
			<PolicyForm defaultType={type as PolicyTypeCode | undefined} action={createPolicy} />
		</DetailPage>
	)
}
