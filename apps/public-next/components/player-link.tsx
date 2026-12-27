"use client"

import Link from "next/link"

import { useAuth } from "@/lib/auth-context"
import type { PlayerName } from "@/lib/types"

interface PlayerLinkProps {
	player: PlayerName
	children?: React.ReactNode
}

export function PlayerLink({ player, children }: PlayerLinkProps) {
	const { isAuthenticated } = useAuth()
	const name = `${player.first_name} ${player.last_name}`

	if (isAuthenticated) {
		return (
			<Link href={`/member/directory/${player.id}`} className="text-primary hover:underline">
				{children ?? name}
			</Link>
		)
	}

	return <span>{children ?? name}</span>
}
