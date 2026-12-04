"use client"

import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"

import type { IntegrationLog, RosterSyncPreview } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"

import { previewRosterSync, readRun, startJob, syncEvent, type PreparationJob } from "../actions"

const POLL_MS = 1500

interface Progress {
	totalPlayers?: number
	processedPlayers?: number
	message?: string
}

function runError(run: IntegrationLog): string {
	try {
		return (JSON.parse(run.details ?? "{}") as { error?: string }).error ?? "The job failed"
	} catch {
		return "The job failed"
	}
}

/**
 * Follows a running job until it finishes, reading its progress from the integration log. A
 * reload or a dropped connection doesn't lose it: the page passes in any run still going.
 */
function useRun(eventId: number, initialRunId: string | null) {
	const [runId, setRunId] = useState(initialRunId)
	const [progress, setProgress] = useState<Progress | null>(null)

	useEffect(() => {
		if (!runId) return
		let cancelled = false
		let timer: ReturnType<typeof setTimeout> | undefined
		const retry = () => {
			if (!cancelled) timer = setTimeout(() => void poll(), POLL_MS * 2)
		}
		const poll = async () => {
			let result: Awaited<ReturnType<typeof readRun>>
			try {
				result = await readRun(eventId, runId)
			} catch {
				// A dropped connection doesn't stop the job; keep checking until it answers.
				retry()
				return
			}
			if (cancelled) return
			if (!result.ok) {
				retry()
				return
			}
			const run = result.data
			if (run.progress) setProgress(run.progress)
			if (run.status === "running") {
				timer = setTimeout(() => void poll(), POLL_MS)
				return
			}
			setRunId(null)
			setProgress(null)
			if (run.status === "error") toast.error(runError(run))
			else toast.success(`${run.actionName} finished`)
		}
		void poll()
		return () => {
			cancelled = true
			if (timer) clearTimeout(timer)
		}
	}, [eventId, runId])

	return { running: runId !== null, progress, follow: setRunId }
}

function RunProgress({ progress }: { progress: Progress | null }) {
	const total = progress?.totalPlayers ?? 0
	const done = progress?.processedPlayers ?? 0
	return (
		<p className="text-sm text-muted-foreground" role="status">
			{total > 0 ? `${done} of ${total}` : "Starting"}
			{progress?.message ? `: ${progress.message}` : "..."}
		</p>
	)
}

export function SyncEventButton({ eventId, linked }: { eventId: number; linked: boolean }) {
	const [isPending, startTransition] = useTransition()
	return (
		<Button
			size="sm"
			variant={linked ? "outline" : "default"}
			disabled={isPending}
			onClick={() =>
				startTransition(async () => {
					const result = await syncEvent(eventId)
					if (result.status === "success") toast.success(result.message)
					else toast.error(result.message)
				})
			}
		>
			{isPending ? "Syncing..." : linked ? "Sync Event again" : "Sync Event"}
		</Button>
	)
}

/** Sync Roster: preview what would change in Golf Genius, then apply exactly that. */
export function RosterSyncButton({
	eventId,
	activeRunId,
}: {
	eventId: number
	activeRunId: string | null
}) {
	const { running, progress, follow } = useRun(eventId, activeRunId)
	const [preview, setPreview] = useState<RosterSyncPreview | null>(null)
	const [isPending, startTransition] = useTransition()

	const openPreview = () =>
		startTransition(async () => {
			const result = await previewRosterSync(eventId)
			if (result.ok) setPreview(result.data)
			else toast.error(result.message)
		})

	const apply = (planId: string) =>
		startTransition(async () => {
			const result = await startJob(eventId, "export-roster", planId)
			setPreview(null)
			if (result.ok) follow(result.data)
			else toast.error(result.message)
		})

	if (running) return <RunProgress progress={progress} />
	const changes = preview ? preview.add.length + preview.update.length + preview.remove.length : 0

	return (
		<>
			<Button size="sm" disabled={isPending} onClick={openPreview}>
				{isPending && !preview ? "Checking..." : "Sync Roster"}
			</Button>
			<Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
				<DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
					<DialogHeader>
						<DialogTitle>Sync roster to Golf Genius</DialogTitle>
						<DialogDescription>
							{changes === 0
								? `Golf Genius is up to date (${preview?.unchanged ?? 0} players). Nothing will be sent.`
								: `${preview?.unchanged ?? 0} players are already up to date.`}
						</DialogDescription>
					</DialogHeader>
					{preview && (
						<div className="space-y-4 text-sm">
							{preview.remove.length > 0 && (
								<section>
									<h4 className="font-semibold text-destructive">
										Remove {preview.remove.length} (no longer registered)
									</h4>
									<p className="text-xs text-muted-foreground">
										They also come off the Golf Genius tee sheet, with any group, course, tee, or
										flight assigned there.
									</p>
									<ul className="list-disc pl-5">
										{preview.remove.map((r) => (
											<li key={r.memberId}>{r.name}</li>
										))}
									</ul>
								</section>
							)}
							{preview.add.length > 0 && (
								<section>
									<h4 className="font-semibold">Add {preview.add.length}</h4>
									<ul className="list-disc pl-5">
										{preview.add.map((a) => (
											<li key={a.slotId}>{a.name}</li>
										))}
									</ul>
								</section>
							)}
							{preview.update.length > 0 && (
								<section>
									<h4 className="font-semibold">Update {preview.update.length}</h4>
									<ul className="list-disc pl-5">
										{preview.update.map((u) => (
											<li key={u.memberId}>
												{u.name}{" "}
												<span className="text-muted-foreground">({u.changes.join(", ")})</span>
											</li>
										))}
									</ul>
								</section>
							)}
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setPreview(null)}>
							Cancel
						</Button>
						<Button disabled={isPending} onClick={() => preview && apply(preview.planId)}>
							{changes === 0 ? "Sync anyway" : `Apply ${changes} change${changes === 1 ? "" : "s"}`}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}

/** Import Tee Sheet (or another job with no preview). */
export function JobButton({
	eventId,
	job,
	label,
	activeRunId,
}: {
	eventId: number
	job: PreparationJob
	label: string
	activeRunId: string | null
}) {
	const { running, progress, follow } = useRun(eventId, activeRunId)
	const [isPending, startTransition] = useTransition()

	if (running) return <RunProgress progress={progress} />
	return (
		<Button
			size="sm"
			disabled={isPending}
			onClick={() =>
				startTransition(async () => {
					const result = await startJob(eventId, job)
					if (result.ok) follow(result.data)
					else toast.error(result.message)
				})
			}
		>
			{isPending ? "Starting..." : label}
		</Button>
	)
}
