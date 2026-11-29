"use client"

import { useState } from "react"

import type { ClubDocumentCode, Document, StaticDocument } from "@repo/domain/types"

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

import { removeClubDocument, setClubDocument } from "../actions"

type Selection = {
	code: ClubDocumentCode
	current: StaticDocument | null
	mode: "upload" | "remove"
}

function fileName(doc: Document): string {
	return doc.file.split("/").pop() ?? doc.title
}

export function ClubDocumentList({
	codes,
	staticDocuments,
}: {
	codes: ClubDocumentCode[]
	staticDocuments: StaticDocument[]
}) {
	const [selected, setSelected] = useState<Selection | null>(null)
	const byCode = new Map(staticDocuments.map((s) => [s.code, s]))

	if (codes.length === 0) {
		return <p className="py-8 text-center text-muted-foreground">No document codes.</p>
	}

	return (
		<>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Document</TableHead>
						<TableHead className="hidden md:table-cell">Location</TableHead>
						<TableHead>Current file</TableHead>
						<TableHead className="text-right">Actions</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{codes.map((code) => {
						const current = byCode.get(code.code) ?? null
						return (
							<TableRow key={code.id}>
								<TableCell>
									<div className="font-medium">{code.displayName}</div>
									<div className="text-xs text-muted-foreground">{code.code}</div>
								</TableCell>
								<TableCell className="hidden md:table-cell">{code.location || "—"}</TableCell>
								<TableCell className="max-w-56 truncate">
									{current ? (
										<a
											href={current.document.file}
											target="_blank"
											rel="noopener noreferrer"
											className="text-primary hover:underline"
										>
											{fileName(current.document)}
										</a>
									) : (
										<span className="text-muted-foreground">No document</span>
									)}
								</TableCell>
								<TableCell>
									<div className="flex justify-end gap-2">
										<Button
											size="sm"
											variant="outline"
											onClick={() => setSelected({ code, current, mode: "upload" })}
										>
											{current ? "Replace" : "Upload"}
										</Button>
										{current && (
											<Button
												size="sm"
												variant="outline"
												onClick={() => setSelected({ code, current, mode: "remove" })}
											>
												Remove
											</Button>
										)}
									</div>
								</TableCell>
							</TableRow>
						)
					})}
				</TableBody>
			</Table>

			<DocumentUploadDialog
				open={selected?.mode === "upload"}
				onOpenChange={(open) => !open && setSelected(null)}
				title={
					selected ? `${selected.current ? "Replace" : "Upload"} ${selected.code.displayName}` : ""
				}
				defaults={{
					title: selected?.current?.document.title ?? selected?.code.displayName ?? "",
					documentType: selected?.current?.document.documentType ?? "O",
					year: selected?.current?.document.year ?? new Date().getFullYear(),
					eventId: null,
				}}
				afterUpload={(doc) =>
					setClubDocument(selected!.code.code, doc.id, selected!.current?.id ?? null)
				}
			/>
			<ConfirmDialog
				open={selected?.mode === "remove"}
				onOpenChange={(open) => !open && setSelected(null)}
				title={selected ? `Remove ${selected.code.displayName}?` : ""}
				description="The public site stops linking this document. The document itself is kept."
				confirmLabel="Remove"
				action={() => removeClubDocument(selected!.current!.id)}
			/>
		</>
	)
}
