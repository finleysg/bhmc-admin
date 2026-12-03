"use client"

import { useEffect, useRef, useState } from "react"

import {
	getActionApiPath,
	getJobApiPath,
	getRunApiPath,
	isBackgroundJob,
} from "@/lib/integration-actions"
import {
	IntegrationActionName,
	IntegrationLog,
	PlayerProgressEvent,
	RosterSyncPreview,
	TournamentProgressEvent,
} from "@repo/domain/types"

import { Alert } from "@/components/ui/alert"
import { HelperText } from "@/components/ui/helper-text"
import { Modal } from "@/components/ui/modal"
import IntegrationProgress from "./integration-progress"
import RosterSyncPreviewDialog from "./roster-sync-preview"

interface ParsedResult {
	errors?: unknown[]
	roundResults?: Array<{
		errors?: unknown[]
	}>
}

const POLL_INTERVAL_MS = 1500

interface ErrorBody {
	message?: string | string[]
	error?: string
}

async function readError(response: Response, fallback: string): Promise<string> {
	try {
		const body = (await response.json()) as ErrorBody
		const message = Array.isArray(body.message) ? body.message.join(", ") : body.message
		return message || body.error || fallback
	} catch {
		return fallback
	}
}

function runErrorMessage(run: IntegrationLog): string {
	try {
		const details = JSON.parse(run.details ?? "{}") as { error?: string }
		return details.error || `${run.actionName} failed`
	} catch {
		return `${run.actionName} failed`
	}
}

interface Props {
	eventId: number
	actionName: IntegrationActionName
	logs: IntegrationLog[]
	enabled: boolean
	onComplete?: () => void
}

export default function IntegrationActionCard({
	eventId,
	actionName,
	logs,
	enabled,
	onComplete,
}: Props) {
	const [lastRun, setLastRun] = useState<IntegrationLog | null>(null)
	const [isRunning, setIsRunning] = useState(false)
	const [progress, setProgress] = useState<PlayerProgressEvent | TournamentProgressEvent | null>(
		null,
	)
	const [error, setError] = useState<string | null>(null)
	const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false)
	const [runId, setRunId] = useState<string | null>(null)
	// Roster sync is previewed and confirmed before anything is written to Golf Genius.
	const [rosterPreview, setRosterPreview] = useState<RosterSyncPreview | null>(null)
	// The parent passes a new callback every render; keep the latest without restarting the poll.
	const onCompleteRef = useRef(onComplete)
	useEffect(() => {
		onCompleteRef.current = onComplete
	}, [onComplete])

	useEffect(() => {
		const mostRecentLog = logs.sort(
			(a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime(),
		)[0]

		setLastRun(mostRecentLog || null)

		// Pick a job that is still running back up (after a reload or from another tab).
		if (mostRecentLog?.status === "running" && mostRecentLog.runId) {
			setRunId(mostRecentLog.runId)
			setIsRunning(true)
		}
	}, [logs])

	// Poll the running job's log row until it finishes.
	useEffect(() => {
		if (!runId) return

		let cancelled = false
		let timer: ReturnType<typeof setTimeout> | undefined

		const poll = async () => {
			try {
				const response = await fetch(getRunApiPath(runId))
				if (!response.ok) {
					throw new Error(await readError(response, "Could not read job progress"))
				}
				const run = (await response.json()) as IntegrationLog
				if (cancelled) return

				if (run.progress) {
					setProgress(run.progress as PlayerProgressEvent | TournamentProgressEvent)
				}
				if (run.status === "running") {
					timer = setTimeout(() => void poll(), POLL_INTERVAL_MS)
					return
				}

				setRunId(null)
				setIsRunning(false)
				if (run.status === "error") {
					setError(runErrorMessage(run))
				}
				onCompleteRef.current?.()
			} catch (err: unknown) {
				if (cancelled) return
				// A failed poll doesn't stop the job; keep trying.
				console.error(err instanceof Error ? err.message : err)
				timer = setTimeout(() => void poll(), POLL_INTERVAL_MS * 2)
			}
		}

		void poll()

		return () => {
			cancelled = true
			if (timer) clearTimeout(timer)
		}
	}, [runId])

	const getErrorCount = (detailsJson?: string | null): number => {
		if (!detailsJson) return 0

		try {
			const result = JSON.parse(detailsJson) as ParsedResult
			let totalErrors = 0

			// Count errors in main errors array
			if (result.errors && Array.isArray(result.errors)) {
				totalErrors += result.errors.length
			}

			// For scores import, also count roundResults errors
			if (result.roundResults && Array.isArray(result.roundResults)) {
				result.roundResults.forEach((round) => {
					if (round.errors && Array.isArray(round.errors)) {
						totalErrors += round.errors.length
					}
				})
			}

			return totalErrors
		} catch {
			return 0
		}
	}

	const formatTimestamp = (dateString: string) => {
		const date = new Date(dateString)
		return date.toLocaleString("en-US", {
			year: "numeric",
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		})
	}

	const startJob = async (body?: { planId: string }) => {
		setIsRunning(true)
		setProgress(null)
		setError(null)
		try {
			const response = await fetch(getJobApiPath(eventId, actionName), {
				method: "POST",
				...(body
					? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
					: {}),
			})
			if (!response.ok) {
				throw new Error(await readError(response, `${actionName} could not start`))
			}
			const { runId: startedRunId } = (await response.json()) as { runId: string }
			setRunId(startedRunId)
		} catch (err: unknown) {
			setError(err instanceof Error ? err.message : "Unknown error")
			setIsRunning(false)
		}
	}

	const previewRosterSync = async () => {
		setIsRunning(true)
		setError(null)
		try {
			const response = await fetch(`/api/golfgenius/events/${eventId}/roster/preview`, {
				method: "POST",
			})
			if (!response.ok) {
				throw new Error(await readError(response, "Could not preview the roster sync"))
			}
			setRosterPreview((await response.json()) as RosterSyncPreview)
		} catch (err: unknown) {
			setError(err instanceof Error ? err.message : "Unknown error")
		} finally {
			setIsRunning(false)
		}
	}

	const handleStart = async () => {
		if (actionName === "Export Roster") {
			await previewRosterSync()
			return
		}

		if (isBackgroundJob(actionName)) {
			await startJob()
			return
		}

		// One-step actions (sync event, close event, ...) finish within the request.
		setIsRunning(true)
		setProgress(null)
		setError(null)
		try {
			const response = await fetch(getActionApiPath(eventId, actionName), { method: "POST" })
			if (!response.ok) {
				throw new Error(await readError(response, "Action failed"))
			}
			if (onComplete) {
				onComplete()
			}
		} catch (err: unknown) {
			const errorMessage = err instanceof Error ? err.message : "Unknown error"
			setError(errorMessage)
			console.error(errorMessage)
		} finally {
			setIsRunning(false)
		}
	}

	const errorCount = getErrorCount(lastRun?.details)
	// Read failure from the stored row, so it still shows after the logs refresh remounts the card.
	const lastRunFailed = lastRun?.status === "error"
	const lastRunOk = !lastRunFailed && errorCount === 0

	return (
		<>
			<div className="card bg-base-200 shadow-sm">
				<div className="card-body">
					{/* Header: Action Name + Status Badge */}
					<div className="flex items-center justify-between">
						<h2 className="card-title">{actionName}</h2>
					</div>

					{/* Last Run Info, Error, or Progress */}
					<div className="h-24">
						{isRunning && progress ? (
							<div className="my-4">
								<IntegrationProgress progress={progress} />
							</div>
						) : error ? (
							<Alert type="error" className="mt-4">
								{error}
							</Alert>
						) : (
							<div>
								<HelperText>
									Last run: {lastRun ? formatTimestamp(lastRun.actionDate) : "Never"}
								</HelperText>
								<HelperText>
									Last result:{" "}
									{!lastRun
										? "N/A"
										: lastRunFailed
											? `failed: ${runErrorMessage(lastRun)}`
											: errorCount + " errors"}
									{lastRun && (
										<span className={lastRunOk ? "text-success ml-2" : "text-error ml-2"}>
											{lastRunOk ? "✓" : "✗"}
										</span>
									)}
								</HelperText>
								<button
									className="link link-secondary text-sm"
									disabled={!lastRun?.details}
									onClick={() => setIsDetailsModalOpen(true)}
								>
									View details
								</button>
							</div>
						)}
					</div>

					{/* Action Button */}
					<div className="card-actions justify-end mt-4">
						<button
							className="btn btn-primary text-primary-content"
							disabled={!enabled || isRunning}
							onClick={() => void handleStart()}
						>
							{isRunning ? (
								<>
									<span className="loading loading-spinner loading-sm"></span>
									Running...
								</>
							) : (
								"Start"
							)}
						</button>
					</div>
				</div>
			</div>

			<RosterSyncPreviewDialog
				preview={rosterPreview}
				onCancel={() => setRosterPreview(null)}
				onConfirm={(planId) => {
					setRosterPreview(null)
					void startJob({ planId })
				}}
			/>

			{/* Details Modal */}
			<Modal
				isOpen={isDetailsModalOpen}
				onClose={() => setIsDetailsModalOpen(false)}
				title="Integration Details"
				className="max-w-4xl"
			>
				<pre className="bg-base-200 p-4 rounded overflow-x-auto text-xs">
					{(() => {
						if (!lastRun?.details) return "No details available"
						try {
							return JSON.stringify(JSON.parse(lastRun.details), null, 2)
						} catch {
							return lastRun.details
						}
					})()}
				</pre>
				<div className="modal-action">
					<button className="btn" onClick={() => setIsDetailsModalOpen(false)}>
						Close
					</button>
				</div>
			</Modal>
		</>
	)
}
