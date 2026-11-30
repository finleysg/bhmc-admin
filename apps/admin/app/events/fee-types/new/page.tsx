import { DetailPage } from "@/components/list"

import { createFeeType } from "../actions"
import { FeeTypeForm } from "../components/fee-type-form"

export default function NewFeeTypePage() {
	return (
		<DetailPage title="Add fee type" backHref="/events/fee-types" backLabel="Fee types">
			<FeeTypeForm action={createFeeType} />
		</DetailPage>
	)
}
