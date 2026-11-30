import type { BoardMember } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { BoardList } from "./components/board-list"

/** Board members, shown on the public contact page and in the member directory. */
export default async function BoardPage() {
	const members = await apiGet<BoardMember[]>("/board-members")

	return (
		<div className="mx-auto max-w-4xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Board members</h2>
				<p className="text-muted-foreground">
					Shown on the public contact page. Board role access to the document library is set on each
					player.
				</p>
			</div>
			<BoardList members={members} />
		</div>
	)
}
