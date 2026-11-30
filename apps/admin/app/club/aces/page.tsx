import type { Ace } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { AceList } from "./components/ace-list"

/** Holes in one, shown on the public home page and in the member directory. */
export default async function AcesPage() {
	const aces = await apiGet<Ace[]>("/aces")

	return (
		<div className="mx-auto max-w-4xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Aces</h2>
				<p className="text-muted-foreground">Holes in one, newest first.</p>
			</div>
			<AceList aces={aces} />
		</div>
	)
}
