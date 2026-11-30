import { DetailPage } from "@/components/list"

import { createAce } from "../actions"
import { AceForm } from "../components/ace-form"

export default function NewAcePage() {
	return (
		<DetailPage title="Add ace" backHref="/club/aces" backLabel="Aces">
			<AceForm action={createAce} />
		</DetailPage>
	)
}
