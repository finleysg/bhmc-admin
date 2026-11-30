import { DetailPage } from "@/components/list"

import { createBoardMember } from "../actions"
import { BoardForm } from "../components/board-form"

export default function NewBoardMemberPage() {
	return (
		<DetailPage title="Add board member" backHref="/club/board" backLabel="Board members">
			<BoardForm action={createBoardMember} />
		</DetailPage>
	)
}
