/**
 * @jest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import React from "react"

import { useOpenSlots } from "../hooks/use-open-slots"

it("keeps only the open slots at the group's start", async () => {
	const slot = { id: 1, hole: 7, starting_order: 2, status: "A" }
	global.fetch = jest.fn().mockResolvedValue({
		ok: true,
		json: () =>
			Promise.resolve([
				slot,
				{ ...slot, id: 2, status: "R" },
				{ ...slot, id: 3, hole: 8 },
				{ ...slot, id: 4, starting_order: 3 },
			]),
	})
	const wrapper = ({ children }: { children: React.ReactNode }) => (
		<QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
	)

	const { result } = renderHook(() => useOpenSlots(5, 7, 2), { wrapper })

	await waitFor(() => expect(result.current.data).toEqual([slot]))
	expect(global.fetch).toHaveBeenCalledWith("/api/registration-slots?event_id=5")
})
