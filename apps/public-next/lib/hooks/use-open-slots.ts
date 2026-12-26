import { useQuery } from "@tanstack/react-query"

import { RegistrationStatus } from "../registration/types"
import type { RegistrationSlot } from "../types"

export function useOpenSlots(eventId: number, holeId: number, startingOrder: number) {
	return useQuery({
		queryKey: ["open-slots", eventId, holeId, startingOrder],
		queryFn: async () => {
			const response = await fetch(`/api/registration-slots?event_id=${eventId}`)
			if (!response.ok) throw new Error("Failed to fetch open slots")
			const slots = (await response.json()) as RegistrationSlot[]
			return slots.filter(
				(s) =>
					s.hole === holeId &&
					s.starting_order === startingOrder &&
					s.status === RegistrationStatus.Available,
			)
		},
		enabled: !!eventId && !!holeId && startingOrder != null,
		staleTime: Infinity,
		gcTime: 0,
	})
}
