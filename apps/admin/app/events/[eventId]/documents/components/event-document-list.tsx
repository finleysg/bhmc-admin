"use client"

import { useState } from "react"

import { DOCUMENT_TYPES, type Document } from "@repo/domain/types"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { DocumentUploadDialog } from "@/components/forms/document-upload-dialog"
import { Button } from "@/components/shadcn/button"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/shadcn/table"

import { deleteEventDocument } from "../actions"

type Dialog = { mode: "add" } | { mode: "edit" | "delete"; document: Document } | null

function fileName(doc: Document): string {
	return doc.file.split("/").pop() || "Download"
}

export function EventDocumentList({
	eventId,
	season,
	documents,
}: {
	eventId: number
	season: number
	documents: Document[]
}) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const close = (open: boolean) => !open && setDialog(null)
	const editing = dialog?.mode === "edit" ? dialog.document : undefined

	return (
		<div className="space-y-4">
			<Button onClick={() => setDialog({ mode: "add" })}>Add document</Button>

			{documents.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No documents</p>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Title</TableHead>
							<TableHead className="hidden sm:table-cell">Type</TableHead>
							<TableHead>File</TableHead>
							<TableHead className="text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{documents.map((doc) => (
							<TableRow key={doc.id}>
								<TableCell className="font-medium">{doc.title}</TableCell>
								<TableCell className="hidden sm:table-cell">
									{DOCUMENT_TYPES[doc.documentType] ?? doc.documentType}
								</TableCell>
								<TableCell className="max-w-48 truncate">
									<a
										href={doc.file}
										target="_blank"
										rel="noopener noreferrer"
										className="text-primary hover:underline"
									>
										{fileName(doc)}
									</a>
								</TableCell>
								<TableCell>
									<div className="flex justify-end gap-2">
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "edit", document: doc })}
										>
											Edit
										</Button>
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "delete", document: doc })}
										>
											Delete
										</Button>
									</div>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			)}

			<DocumentUploadDialog
				open={dialog?.mode === "add" || dialog?.mode === "edit"}
				onOpenChange={close}
				title={editing ? `Edit ${editing.title}` : "Add document"}
				documentId={editing?.id}
				currentFile={editing ? fileName(editing) : undefined}
				defaults={{
					title: editing?.title ?? "",
					documentType: editing?.documentType ?? "O",
					year: editing?.year ?? season,
					eventId,
				}}
			/>
			<ConfirmDialog
				open={dialog?.mode === "delete"}
				onOpenChange={close}
				title={dialog?.mode === "delete" ? `Delete ${dialog.document.title}?` : ""}
				description="The document is removed from the event and the public site."
				confirmLabel="Delete"
				action={() =>
					dialog?.mode === "delete"
						? deleteEventDocument(eventId, dialog.document.id)
						: Promise.resolve({ status: "idle" })
				}
			/>
		</div>
	)
}
