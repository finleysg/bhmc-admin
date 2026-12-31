/**
 * @jest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render } from "@testing-library/react"
import React from "react"

import { useRegistration } from "../registration/registration-context"
import { RegistrationProvider } from "../registration/registration-provider"
import type { ClubEventDetail } from "../types"

jest.mock("next/navigation", () => ({
	useRouter: () => ({ replace: jest.fn() }),
	usePathname: () => "/event",
}))
jest.mock("../auth-context", () => ({ useAuth: () => ({ user: null }) }))
jest.mock("../hooks/use-registration-sse", () => ({
	useRegistrationSSE: () => ({ connected: false }),
}))

test("completing a sign-up refreshes the player's own registration", () => {
	global.fetch = jest.fn(() => Promise.resolve({ ok: true })) as unknown as typeof fetch
	const queryClient = new QueryClient()
	const key = ["player-registration", 1, 7]
	queryClient.setQueryData(key, null)

	let complete = () => {}
	function Capture() {
		complete = useRegistration().completeRegistration
		return null
	}
	render(
		<QueryClientProvider client={queryClient}>
			<RegistrationProvider
				clubEvent={{ id: 1, fees: [], sessions: [] } as unknown as ClubEventDetail}
			>
				<Capture />
			</RegistrationProvider>
		</QueryClientProvider>,
	)
	expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false)

	act(() => complete())

	expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
})
