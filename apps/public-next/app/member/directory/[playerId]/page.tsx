import { notFound } from "next/navigation"
import { fetchApi, fetchApiAuthenticated } from "@/lib/fetchers"
import type { Ace, BoardMember, MajorChampion, PlayerProfile } from "@/lib/types"
import { PlayerProfileCard } from "./components/player-profile-card"

interface PlayerProfilePageProps {
	params: Promise<{ playerId: string }>
}

export default async function PlayerProfilePage({ params }: PlayerProfilePageProps) {
	const { playerId } = await params

	let player: PlayerProfile
	try {
		player = await fetchApiAuthenticated<PlayerProfile>(`/member/players/${playerId}`)
	} catch {
		notFound()
	}

	const [boardMembers, championships, aces] = await Promise.all([
		fetchApi<BoardMember[]>("/public/board", { tags: ["board"] }).catch(() => []),
		fetchApi<MajorChampion[]>(`/public/champions?player=${playerId}`).catch(() => []),
		fetchApi<Ace[]>(`/public/aces?player_id=${playerId}`, { tags: ["aces"] }).catch(() => []),
	])

	const boardMember = boardMembers.find((m) => m.player.id === Number(playerId))

	return (
		<div className="max-w-4xl">
			<PlayerProfileCard
				player={player}
				boardMember={boardMember}
				championships={championships}
				aces={aces}
			/>
		</div>
	)
}
