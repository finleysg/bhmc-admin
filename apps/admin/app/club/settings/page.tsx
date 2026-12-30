import type { AdminSettingView } from "@repo/domain/types"

import { Card, CardContent, CardFooter } from "@/components/shadcn/card"
import { apiGet } from "@/lib/server-api"

import { SettingForm } from "./components/setting-form"

/** Stored timestamps are UTC; show them in the club's time zone. */
function formatUpdatedAt(updatedAt: string): string {
	return new Date(`${updatedAt.replace(" ", "T")}Z`).toLocaleString("en-US", {
		timeZone: "America/Chicago",
		dateStyle: "medium",
		timeStyle: "short",
	})
}

/** The default as text: "7 days", "off". */
function defaultText(setting: AdminSettingView): string {
	if (setting.type === "boolean") return setting.defaultValue ? "on" : "off"
	return setting.defaultValue + (setting.unit ? ` ${setting.unit}` : "")
}

function History({ setting }: { setting: AdminSettingView }) {
	if (!setting.updatedAt) {
		return <>Using the default ({defaultText(setting)}).</>
	}
	return (
		<>
			Changed by {setting.updatedBy} on {formatUpdatedAt(setting.updatedAt)}. Default is{" "}
			{defaultText(setting)}.
		</>
	)
}

export default async function SettingsPage() {
	const settings = await apiGet<AdminSettingView[]>("/settings")

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Settings</h2>
				<p className="text-muted-foreground">
					Operational values for alerts, checks, and sign-up. Every change is recorded in the audit
					history. Each admin chooses which alerts to get on their own Email Alerts page.
				</p>
			</div>
			{settings.map((setting) => (
				<Card key={setting.key}>
					<CardContent>
						<SettingForm setting={setting} />
					</CardContent>
					<CardFooter className="text-sm text-muted-foreground">
						<History setting={setting} />
					</CardFooter>
				</Card>
			))}
		</div>
	)
}
