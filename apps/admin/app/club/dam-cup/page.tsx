import type { DamCupResult } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { DamCupList } from "./components/dam-cup-list"

/** Dam Cup results, one per season, shown on the public Dam Cup page. */
export default async function DamCupPage() {
	const results = await apiGet<DamCupResult[]>("/dam-cup")

	return (
		<div className="mx-auto max-w-4xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Dam Cup</h2>
				<p className="text-muted-foreground">
					One result per season. The standings document is a club document.
				</p>
			</div>
			<DamCupList results={results} />
		</div>
	)
}
