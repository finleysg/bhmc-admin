"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import type { PublishedDocument } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { cn } from "@/lib/utils"

type Outcome = { filename: string; document?: PublishedDocument; error?: string }

const TYPE_NAMES: Record<string, string> = { T: "Tee Times", L: "Flights", R: "Results" }

/**
 * Posts Golf Genius's reports (tee sheet, flights) for the event: drop them all at once. Each is
 * filed in the document library and published; the same file name again adds a new version.
 */
export function DocumentsUpload({ eventId }: { eventId: number }) {
	const router = useRouter()
	const input = useRef<HTMLInputElement>(null)
	const [dragging, setDragging] = useState(false)
	const [outcomes, setOutcomes] = useState<Outcome[]>([])
	const [isPending, startTransition] = useTransition()

	const upload = (files: File[]) => {
		if (files.length === 0) return
		startTransition(async () => {
			const form = new FormData()
			for (const file of files) form.append("files", file)
			try {
				const res = await fetch(`/api/events/${eventId}/documents/files`, {
					method: "POST",
					body: form,
				})
				const body = (await res.json()) as Outcome[] | { message?: string; error?: string }
				if (!res.ok || !Array.isArray(body)) {
					const failure = Array.isArray(body) ? null : (body.message ?? body.error)
					toast.error(failure ?? "Upload failed")
					return
				}
				setOutcomes(body)
				const posted = body.filter((o) => o.document).length
				if (posted) toast.success(`${posted} document${posted === 1 ? "" : "s"} posted`)
				router.refresh()
			} catch {
				toast.error("Upload failed")
			}
		})
	}

	return (
		<div className="space-y-2">
			<div
				role="button"
				tabIndex={0}
				aria-label="Upload documents"
				onClick={() => input.current?.click()}
				onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
				onDragOver={(e) => {
					e.preventDefault()
					setDragging(true)
				}}
				onDragLeave={() => setDragging(false)}
				onDrop={(e) => {
					e.preventDefault()
					setDragging(false)
					upload([...e.dataTransfer.files])
				}}
				className={cn(
					"cursor-pointer rounded-md border-2 border-dashed p-4 text-center text-sm text-muted-foreground transition-colors",
					dragging && "border-primary bg-primary/5",
				)}
			>
				{isPending
					? "Uploading..."
					: "Drop Golf Genius's tee sheet and flights PDFs here, or click to choose them."}
			</div>
			<input
				ref={input}
				type="file"
				multiple
				accept=".pdf,application/pdf"
				className="hidden"
				data-testid="documents-input"
				onChange={(e) => {
					upload([...(e.target.files ?? [])])
					e.target.value = ""
				}}
			/>
			{outcomes.length > 0 && (
				<ul className="space-y-1 text-sm">
					{outcomes.map((o) => (
						<li key={o.filename} className={o.error ? "text-destructive" : undefined}>
							{o.document
								? `${o.filename}: posted as ${TYPE_NAMES[o.document.documentType] ?? "Other"} "${o.document.title}"`
								: `${o.filename}: ${o.error}`}
						</li>
					))}
				</ul>
			)}
			{outcomes.length > 0 && (
				<Button variant="ghost" size="sm" onClick={() => setOutcomes([])}>
					Clear
				</Button>
			)}
		</div>
	)
}
