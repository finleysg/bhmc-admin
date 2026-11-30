import { notFound } from "next/navigation"

import type { BoardMember } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteBoardMember, updateBoardMember } from "../actions"
import { BoardForm } from "../components/board-form"

export default async function BoardMemberPage({
	params,
	searchParams,
}: {
	params: Promise<{ memberId: string }>
	searchParams: Promise<SearchParams>
}) {
	const memberId = Number((await params).memberId)
	if (!Number.isInteger(memberId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/board")
	const member = await apiGet<BoardMember>(`/board-members/${memberId}`)
	const name = `${member.player.firstName} ${member.player.lastName}`

	return (
		<DetailPage
			title={name}
			description={`${member.role}, through ${member.termExpires}`}
			backHref={back}
			backLabel="Board members"
			actions={
				<DeleteButton
					label="Remove"
					title={`Remove ${name}?`}
					description="They no longer appear as a board member on the public site. Their player record stays."
					action={deleteBoardMember.bind(null, memberId, back)}
				/>
			}
		>
			<BoardForm member={member} action={updateBoardMember.bind(null, memberId)} />
		</DetailPage>
	)
}
