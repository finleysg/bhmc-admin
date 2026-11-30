import { DetailPage } from "@/components/list"

import { createDamCup } from "../actions"
import { DamCupForm } from "../components/dam-cup-form"

export default function NewDamCupPage() {
	return (
		<DetailPage title="Add Dam Cup result" backHref="/club/dam-cup" backLabel="Dam Cup">
			<DamCupForm action={createDamCup} />
		</DetailPage>
	)
}
