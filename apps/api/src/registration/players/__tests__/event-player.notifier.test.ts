import type { ClubEvent } from "@repo/domain/types"

import type { MailService } from "../../../mail/mail.service"
import type { PaymentsRepository } from "../../repositories/payments.repository"
import type { RegistrationRepository } from "../../repositories/registration.repository"
import type { AdminRegistrationService } from "../../services/admin-registration.service"
import type { RegistrationBroadcastService } from "../../services/registration-broadcast.service"
import { EventPlayerNotifier } from "../event-player.notifier"

function setup() {
	const broadcast = { notifyChange: jest.fn() }
	const mail = {
		sendMoveNotification: jest.fn().mockResolvedValue(undefined),
		sendSwapNotification: jest.fn().mockResolvedValue(undefined),
		sendPlayerReplacementNotification: jest.fn().mockResolvedValue(undefined),
	}
	const registrations = { findCompleteRegistrationById: jest.fn().mockResolvedValue(null) }
	const payments = { findPaymentsForRegistration: jest.fn().mockResolvedValue([]) }
	const notifier = new EventPlayerNotifier(
		broadcast as unknown as RegistrationBroadcastService,
		mail as unknown as MailService,
		registrations as unknown as RegistrationRepository,
		payments as unknown as PaymentsRepository,
		{} as AdminRegistrationService,
	)
	return { notifier, broadcast, mail }
}

const event = { id: 5 } as ClubEvent
const ann = { firstName: "Ann", email: "a@x.com" }

describe("EventPlayerNotifier", () => {
	it("tells the live tee sheet and emails the moved players", async () => {
		const { notifier, broadcast, mail } = setup()

		await notifier.moved(event, [ann], "Red 1A", "Red 1B")

		expect(broadcast.notifyChange).toHaveBeenCalledWith(5)
		expect(mail.sendMoveNotification).toHaveBeenCalledWith([ann], event, "Red 1A", "Red 1B")
	})

	it("never fails the change when an email fails", async () => {
		const { notifier, mail } = setup()
		mail.sendSwapNotification.mockRejectedValue(new Error("mail down"))

		await expect(
			notifier.swapped(
				event,
				{ player: ann, name: "Ann A", newStart: "1B" },
				{ player: ann, name: "Bo B", newStart: "1A" },
			),
		).resolves.toBeUndefined()
	})
})
