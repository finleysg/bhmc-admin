import Link from "next/link"
import { notFound } from "next/navigation"

import type {
	ClubEvent,
	EventPreparation,
	IntegrationLog,
	PreparationStep,
	PreparationStepState,
	PublishedDocument,
	ReadinessFinding,
} from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { apiGet, apiRequest } from "@/lib/server-api"

import { countFindings, ReadinessDot, readinessLabel } from "../../components/readiness-indicator"
import { WarningButton } from "../readiness/components/warning-button"

import { DocumentsUpload } from "./components/documents-upload"
import { JobButton, RosterSyncButton, SyncEventButton } from "./components/step-actions"

const STATE: Record<
	PreparationStepState,
	{ label: string; variant: "default" | "secondary" | "outline" }
> = {
	done: { label: "Done", variant: "default" },
	stale: { label: "Out of date", variant: "secondary" },
	todo: { label: "To do", variant: "outline" },
}

const TYPE_NAMES: Record<string, string> = { T: "Tee Times", L: "Flights", R: "Results" }

const when = (iso: string | null) =>
	iso
		? new Date(iso).toLocaleString("en-US", {
				month: "short",
				day: "numeric",
				hour: "numeric",
				minute: "2-digit",
				timeZone: "America/Chicago",
			})
		: null

/** Pre-event preparation: the checklist from linking in Golf Genius to posting the tee sheet. */
export default async function PreparationPage({
	params,
}: {
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()

	// live=true also compares Golf Genius's tee sheet with the imported one.
	const [preparation, event, logs, documents] = await Promise.all([
		apiGet<EventPreparation>(`/events/${eventId}/preparation?live=true`),
		apiGet<ClubEvent>(`/events/${eventId}/setup`),
		apiRequest<IntegrationLog[]>(`/golfgenius/events/${eventId}/logs`),
		apiRequest<PublishedDocument[]>(`/public/events/${eventId}/documents`),
	])
	// A job still running (from before a reload, or another tab) is picked back up.
	const running = (action: string) =>
		(logs.ok ? logs.data : []).find((l) => l.actionName === action && l.status === "running")
			?.runId ?? null
	const { readiness } = preparation
	const counts = countFindings(readiness)
	const blocking = readiness.findings.filter((f) => f.severity === "blocking")
	const warnings = readiness.findings.filter((f) => f.severity === "warning" && !f.dismissed)
	const dismissed = readiness.findings.filter((f) => f.dismissed)
	// The public site's address as a browser reaches it (PUBLIC_NEXT_URL is the internal one).
	const publicSite = process.env.PUBLIC_SITE_URL

	const actionFor = (step: PreparationStep) => {
		switch (step.key) {
			case "link":
				return <SyncEventButton eventId={eventId} linked={step.state === "done"} />
			case "sync-roster":
				return <RosterSyncButton eventId={eventId} activeRunId={running("Export Roster")} />
			case "golf-genius-setup":
				return event.ggId ? (
					<a
						href={`https://www.golfgenius.com/leagues/${event.ggId}`}
						target="_blank"
						rel="noopener noreferrer"
						className="text-sm text-primary underline-offset-4 hover:underline"
					>
						Open in Golf Genius
					</a>
				) : null
			case "import-teesheet":
				return (
					<JobButton
						eventId={eventId}
						job="import-teesheet"
						label="Import Tee Sheet"
						activeRunId={running("Import Teesheet")}
					/>
				)
			default:
				return null
		}
	}

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						{preparation.applies && <ReadinessDot counts={counts} milestone="play" />}
						Pre-event Preparation
					</CardTitle>
					<p className="text-sm text-muted-foreground">
						{preparation.applies
							? `${readinessLabel(counts, "play")}.`
							: "Ready to Play applies from when registration opens through the day of play, for events played in Golf Genius."}
					</p>
				</CardHeader>
				<CardContent>
					<ol className="space-y-3">
						{preparation.steps.map((step, i) => (
							<li key={step.key} className="space-y-3 rounded-md border p-3">
								<div className="flex items-start justify-between gap-4">
									<div className="space-y-1">
										<p className="flex flex-wrap items-center gap-2 font-medium">
											{i + 1}. {step.title}
											<Badge variant={STATE[step.state].variant}>{STATE[step.state].label}</Badge>
											<span className="text-xs font-normal text-muted-foreground">
												{step.kind === "manual" ? "In Golf Genius" : "Here"}
											</span>
										</p>
										<p className="text-sm text-muted-foreground">{step.detail}</p>
										{step.doneAt && (
											<p className="text-xs text-muted-foreground">Last done {when(step.doneAt)}</p>
										)}
									</div>
									<div className="shrink-0">{actionFor(step)}</div>
								</div>
								{step.key === "documents" && (
									<>
										{documents.ok && documents.data.length > 0 && (
											<ul className="space-y-1 text-sm">
												{documents.data.map((d) => (
													<li key={d.id} className="flex flex-wrap items-center gap-x-3">
														<span>
															{TYPE_NAMES[d.documentType] ?? "Other"}: {d.title}
														</span>
														<span className="text-xs text-muted-foreground">
															{when(d.updatedAt)}
														</span>
														{publicSite && (
															<a
																href={`${publicSite}/api/library/${d.id}`}
																target="_blank"
																rel="noopener noreferrer"
																className="text-primary underline-offset-4 hover:underline"
															>
																Public link
															</a>
														)}
														<Link
															href={`/library/files/${d.id}`}
															className="text-primary underline-offset-4 hover:underline"
														>
															In the library
														</Link>
													</li>
												))}
											</ul>
										)}
										<DocumentsUpload eventId={eventId} />
									</>
								)}
							</li>
						))}
					</ol>
				</CardContent>
			</Card>

			{preparation.applies && readiness.findings.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Ready to Play</CardTitle>
					</CardHeader>
					<CardContent className="space-y-6">
						<FindingList title="Blocking" eventId={eventId} findings={blocking} />
						<FindingList title="Warnings" eventId={eventId} findings={warnings} />
						<FindingList title="Dismissed" eventId={eventId} findings={dismissed} />
					</CardContent>
				</Card>
			)}
		</div>
	)
}

function FindingList({
	title,
	eventId,
	findings,
}: {
	title: string
	eventId: number
	findings: ReadinessFinding[]
}) {
	if (findings.length === 0) return null
	return (
		<section className="space-y-3">
			<h3 className="font-heading text-lg font-semibold">{title}</h3>
			<ul className="space-y-3">
				{findings.map((f) => (
					<li
						key={`${f.code}:${f.subject}`}
						className="flex items-start justify-between gap-4 rounded-md border p-3"
					>
						<div className="space-y-1">
							<p className={f.dismissed ? "font-medium text-muted-foreground" : "font-medium"}>
								{f.what}
							</p>
							<p className="text-sm text-muted-foreground">{f.why}</p>
							<p className="text-sm">{f.fix}</p>
						</div>
						{f.severity === "warning" && (
							<WarningButton
								eventId={eventId}
								code={f.code}
								subject={f.subject}
								dismissed={f.dismissed}
							/>
						)}
					</li>
				))}
			</ul>
		</section>
	)
}
