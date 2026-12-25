import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { useAuth } from "../auth-context"
import type { PlayerUpdateData } from "../schemas/account"
import type { PlayerDetail } from "../types"

export function useMyPlayer() {
	const { user } = useAuth()
	const email = user?.email

	return useQuery({
		queryKey: ["my-player", email],
		queryFn: async () => {
			const response = await fetch("/api/players/me")
			if (!response.ok) throw new Error("Failed to fetch player")
			return response.json() as Promise<PlayerDetail>
		},
		enabled: !!email,
	})
}

export function useUpdateMyPlayer() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: async (data: PlayerUpdateData) => {
			const response = await fetch("/api/players/me", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(data),
			})
			if (!response.ok) {
				const err = (await response.json()) as Record<string, unknown>
				throw new Error(JSON.stringify(err))
			}
			return response.json() as Promise<PlayerDetail>
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["my-player"] })
		},
	})
}
