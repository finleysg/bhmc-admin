import type { AlertSubscriptionView } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { EmailAlertsForm } from "./components/email-alerts-form"

export default async function EmailAlertsPage() {
	const alerts = await apiGet<AlertSubscriptionView[]>("/alerts/subscriptions")

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Email Alerts</h2>
				<p className="text-muted-foreground">
					Choose the alerts you want. They come in one email at 7am, only on days when something
					needs attention. This changes your own emails, not anyone else&apos;s.
				</p>
			</div>
			<EmailAlertsForm alerts={alerts} />
		</div>
	)
}
