import { useQuery } from "@tanstack/react-query"

import type { ServerRegistration } from "../registration/types"

export interface PlayerRegistrationResponse {
	registration: ServerRegistration
}

/** The signed-in player's registration for an event. */
export function usePlayerRegistration(eventId: number | undefined, playerId: number | undefined) {
	return useQuery({
		queryKey: ["player-registration", eventId, playerId],
		queryFn: async () => {
			const response = await fetch(`/api/registration?event_id=${eventId}`)
			if (!response.ok) throw new Error("Failed to fetch registration")
			const { registration } = (await response.json()) as {
				registration: ServerRegistration | null
			}
			return registration && { registration }
		},
		enabled: !!eventId && !!playerId,
	})
}
