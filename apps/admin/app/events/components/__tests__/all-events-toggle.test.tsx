import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { AllEventsToggle } from "../all-events-toggle"

const push = jest.fn()
let search = "season=2027"

jest.mock("next/navigation", () => ({
	useRouter: () => ({ push }),
	usePathname: () => "/events",
	useSearchParams: () => new URLSearchParams(search),
}))

describe("AllEventsToggle", () => {
	beforeEach(() => push.mockClear())

	it("adds all=1 to the URL, keeping the season", async () => {
		search = "season=2027"
		render(<AllEventsToggle all={false} />)

		await userEvent.click(screen.getByLabelText("All events"))

		expect(push).toHaveBeenCalledWith("/events?season=2027&all=1")
	})

	it("removes all from the URL when unchecked", async () => {
		search = "season=2027&all=1"
		render(<AllEventsToggle all />)

		await userEvent.click(screen.getByLabelText("All events"))

		expect(push).toHaveBeenCalledWith("/events?season=2027")
	})
})
