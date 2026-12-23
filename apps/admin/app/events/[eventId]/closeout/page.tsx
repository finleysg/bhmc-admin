import { notFound } from "next/navigation"

import type {
	CloseoutStep,
	CloseoutStepState,
	EventCloseout,
	IntegrationLog,
} from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { apiGet, apiRequest } from "@/lib/server-api"

import { JobButton } from "../preparation/components/step-actions"

import { ActionButton, CloseEventButton } from "./components/closeout-actions"

const STATE: Record<
	CloseoutStepState,
	{ label: string; variant: "default" | "secondary" | "outline" }
> = {
	done: { label: "Done", variant: "default" },
	stale: { label: "Out of date", variant: "secondary" },
	todo: { label: "To do", variant: "outline" },
}

const when = (iso: string) =>
	new Date(iso).toLocaleString("en-US", {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZone: "America/Chicago",
	})

/** Results and closeout: the imports that apply to the event, then closing it. */
export default async function CloseoutPage({ params }: { params: Promise<{ eventId: string }> }) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()

	const [closeout, logs] = await Promise.all([
		apiGet<EventCloseout>(`/events/${eventId}/closeout`),
		apiRequest<IntegrationLog[]>(`/golfgenius/events/${eventId}/logs`),
	])
	// A job still running (from before a reload, or another tab) is picked back up.
	const running = (action: string) =>
		(logs.ok ? logs.data : []).find((l) => l.actionName === action && l.status === "running")
			?.runId ?? null

	const actionFor = (step: CloseoutStep) => {
		const again = step.state !== "todo"
		switch (step.key) {
			case "import-scores":
			case "import-points":
			case "import-results":
				return (
					<JobButton
						eventId={eventId}
						job={step.key}
						label={again ? `${step.title} again` : step.title}
						activeRunId={running(step.title)}
					/>
				)
			case "import-low-scores":
			case "import-champions":
				return (
					<ActionButton
						eventId={eventId}
						action={step.key}
						label={again ? `${step.title} again` : step.title}
						again={again}
					/>
				)
			case "post-results":
				return (
					<div className="flex items-center gap-3">
						<a
							href={`/api/events/${eventId}/results-pdf`}
							target="_blank"
							rel="noopener noreferrer"
							className="text-sm text-primary underline-offset-4 hover:underline"
						>
							Preview
						</a>
						<ActionButton
							eventId={eventId}
							action="post-results"
							label={again ? "Post again" : "Post the results"}
							again={again}
						/>
					</div>
				)
			case "close":
				return <CloseEventButton eventId={eventId} again={again} warnings={step.warnings} />
		}
	}

	const warnings = [...new Set(closeout.steps.flatMap((s) => s.warnings))]

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			{warnings.map((warning) => (
				<div
					key={warning}
					role="alert"
					className="rounded-md border-2 border-destructive bg-destructive/10 p-4 text-destructive"
				>
					<p className="text-lg font-bold">Stop: the skins money doesn&apos;t add up</p>
					<p>{warning}</p>
				</div>
			))}
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						Results and Closeout
						{closeout.closed && <Badge>Closed</Badge>}
					</CardTitle>
					<p className="text-sm text-muted-foreground">
						{closeout.applies
							? "Import the results once play is done; import again whenever they change in Golf Genius. Close the event after the challenge period."
							: "Closeout applies from the first day of play, for events played in Golf Genius."}
					</p>
				</CardHeader>
				<CardContent>
					<ol className="space-y-3">
						{closeout.steps.map((step, i) => (
							<li
								key={step.key}
								className="flex items-start justify-between gap-4 rounded-md border p-3"
							>
								<div className="space-y-1">
									<p className="flex flex-wrap items-center gap-2 font-medium">
										{i + 1}. {step.title}
										<Badge variant={STATE[step.state].variant}>{STATE[step.state].label}</Badge>
									</p>
									<p className="text-sm text-muted-foreground">{step.detail}</p>
									{step.doneAt && (
										<p className="text-xs text-muted-foreground">Last done {when(step.doneAt)}</p>
									)}
									{step.errors.length > 0 && (
										<details className="text-sm">
											<summary className="cursor-pointer text-destructive">
												{step.errors.length} error{step.errors.length === 1 ? "" : "s"} in the last
												run
											</summary>
											<ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
												{step.errors.map((e, i) => (
													<li key={i}>{e}</li>
												))}
											</ul>
										</details>
									)}
									{step.failed && (
										<p className="text-sm text-destructive">
											Failed {when(step.failed.at)}: {step.failed.message}
										</p>
									)}
								</div>
								{closeout.applies && <div className="shrink-0">{actionFor(step)}</div>}
							</li>
						))}
					</ol>
				</CardContent>
			</Card>
		</div>
	)
}
