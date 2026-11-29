"use client"

import { type FormEvent, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { DOCUMENT_TYPES, type Document, type DocumentTypeCode } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import type { FormState } from "@/lib/form-state"
import { sendForm } from "@/lib/upload"

export interface DocumentDefaults {
	title: string
	documentType: DocumentTypeCode
	year: number
	eventId: number | null
}

interface DocumentUploadDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	defaults: DocumentDefaults
	/** Edit this document: the file becomes optional and replaces the current one. */
	documentId?: number
	/** The current file's name, shown when editing. */
	currentFile?: string
	/** A follow-up step once the document is saved, such as linking it to a club document code. */
	afterUpload?: (doc: Document) => Promise<FormState>
}

/** Uploads a new document, or edits one (optionally replacing its file). */
export function DocumentUploadDialog({ open, onOpenChange, ...props }: DocumentUploadDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{open && <DocumentForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function DocumentForm({
	title,
	defaults,
	documentId,
	currentFile,
	afterUpload,
	onDone,
}: Omit<DocumentUploadDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const router = useRouter()
	const [error, setError] = useState<string>()
	const [isPending, setPending] = useState(false)
	const editing = documentId !== undefined

	const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault()
		const form = new FormData(e.currentTarget)
		const file = form.get("file")
		const hasFile = file instanceof File && file.size > 0
		const title = form.get("title")
		if (typeof title !== "string" || !title.trim()) return setError("Enter a title")
		if (!editing && !hasFile) return setError("Choose a file")
		if (!hasFile) form.delete("file")
		if (defaults.eventId !== null) form.set("eventId", String(defaults.eventId))

		setPending(true)
		setError(undefined)
		const saved = await sendForm<Document>(
			editing ? `/api/documents/${documentId}` : "/api/documents",
			editing ? "PATCH" : "POST",
			form,
		)
		if (!saved.ok) {
			setPending(false)
			return setError(saved.message)
		}
		const followUp = afterUpload ? await afterUpload(saved.data) : null
		setPending(false)
		if (followUp?.status === "error") return setError(followUp.message)
		toast.success(followUp?.message ?? (editing ? "Document saved" : "Document uploaded"))
		router.refresh()
		onDone()
	}

	return (
		<form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor="document-title">Title</FieldLabel>
				<Input
					id="document-title"
					name="title"
					defaultValue={defaults.title}
					maxLength={120}
					disabled={isPending}
					autoFocus
				/>
			</Field>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor="document-type">Type</FieldLabel>
					<Select name="documentType" defaultValue={defaults.documentType} disabled={isPending}>
						<SelectTrigger id="document-type" className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{(Object.entries(DOCUMENT_TYPES) as [DocumentTypeCode, string][]).map(
								([code, label]) => (
									<SelectItem key={code} value={code}>
										{label}
									</SelectItem>
								),
							)}
						</SelectContent>
					</Select>
				</Field>
				<Field>
					<FieldLabel htmlFor="document-year">Season</FieldLabel>
					<Input
						id="document-year"
						name="year"
						type="number"
						min={2000}
						max={2100}
						defaultValue={defaults.year}
						disabled={isPending}
					/>
				</Field>
			</div>
			<Field data-invalid={!!error}>
				<FieldLabel htmlFor="document-file">File</FieldLabel>
				<Input
					id="document-file"
					name="file"
					type="file"
					disabled={isPending}
					aria-invalid={!!error}
				/>
				{editing && currentFile && (
					<FieldDescription>Leave empty to keep {currentFile}.</FieldDescription>
				)}
				<FieldError>{error}</FieldError>
			</Field>
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Saving..." : editing ? "Save" : "Upload"}
				</Button>
			</DialogFooter>
		</form>
	)
}
