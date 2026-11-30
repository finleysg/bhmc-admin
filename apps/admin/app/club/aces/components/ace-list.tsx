"use client"

import { useState } from "react"

import type { Ace } from "@repo/domain/types"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { FormDialog } from "@/components/forms/form-dialog"
import { PlayerPicker } from "@/components/forms/player-picker"
import { Button } from "@/components/shadcn/button"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/shadcn/table"

import { deleteAce, saveAce } from "../actions"

type Dialog = { mode: "add" } | { mode: "edit" | "delete"; ace: Ace } | null

function formatDate(date: string | null): string {
	if (!date) return "—"
	return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" })
}

export function AceList({ aces }: { aces: Ace[] }) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const close = (open: boolean) => !open && setDialog(null)
	const editing = dialog?.mode === "edit" ? dialog.ace : null

	return (
		<div className="space-y-4">
			<Button onClick={() => setDialog({ mode: "add" })}>Add ace</Button>

			{aces.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No aces yet.</p>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Season</TableHead>
							<TableHead>Player</TableHead>
							<TableHead>Hole</TableHead>
							<TableHead className="hidden sm:table-cell">Date</TableHead>
							<TableHead className="text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{aces.map((ace) => (
							<TableRow key={ace.id}>
								<TableCell>{ace.season}</TableCell>
								<TableCell className="font-medium">
									{ace.player.firstName} {ace.player.lastName}
								</TableCell>
								<TableCell>{ace.holeName}</TableCell>
								<TableCell className="hidden sm:table-cell">{formatDate(ace.shotDate)}</TableCell>
								<TableCell>
									<div className="flex justify-end gap-2">
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "edit", ace })}
										>
											Edit
										</Button>
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "delete", ace })}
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

			<FormDialog
				open={dialog?.mode === "add" || dialog?.mode === "edit"}
				onOpenChange={close}
				title={editing ? "Edit ace" : "Add ace"}
				submitLabel={editing ? "Save" : "Add ace"}
				action={(prev, formData) => saveAce(editing?.id ?? null, prev, formData)}
			>
				{({ errors, isPending }) => (
					<>
						<Field data-invalid={!!errors.playerId}>
							<FieldLabel htmlFor="ace-player">Player</FieldLabel>
							<PlayerPicker
								id="ace-player"
								name="playerId"
								defaultPlayer={editing?.player}
								disabled={isPending}
								invalid={!!errors.playerId}
							/>
							<FieldError>{errors.playerId}</FieldError>
						</Field>
						<div className="grid gap-4 sm:grid-cols-2">
							<Field data-invalid={!!errors.season}>
								<FieldLabel htmlFor="ace-season">Season</FieldLabel>
								<Input
									id="ace-season"
									name="season"
									type="number"
									defaultValue={editing?.season ?? new Date().getFullYear()}
									aria-invalid={!!errors.season}
									disabled={isPending}
								/>
								<FieldError>{errors.season}</FieldError>
							</Field>
							<Field data-invalid={!!errors.shotDate}>
								<FieldLabel htmlFor="ace-date">Date</FieldLabel>
								<Input
									id="ace-date"
									name="shotDate"
									type="date"
									defaultValue={editing?.shotDate ?? ""}
									aria-invalid={!!errors.shotDate}
									disabled={isPending}
								/>
								<FieldError>{errors.shotDate}</FieldError>
							</Field>
						</div>
						<Field data-invalid={!!errors.holeName}>
							<FieldLabel htmlFor="ace-hole">Hole</FieldLabel>
							<Input
								id="ace-hole"
								name="holeName"
								maxLength={30}
								placeholder="e.g. East 7"
								defaultValue={editing?.holeName ?? ""}
								aria-invalid={!!errors.holeName}
								disabled={isPending}
							/>
							<FieldError>{errors.holeName}</FieldError>
						</Field>
					</>
				)}
			</FormDialog>
			<ConfirmDialog
				open={dialog?.mode === "delete"}
				onOpenChange={close}
				title={
					dialog?.mode === "delete"
						? `Delete ${dialog.ace.player.firstName} ${dialog.ace.player.lastName}'s ace?`
						: ""
				}
				description="The ace is removed from the public site."
				confirmLabel="Delete"
				action={() =>
					dialog?.mode === "delete" ? deleteAce(dialog.ace.id) : Promise.resolve({ status: "idle" })
				}
			/>
		</div>
	)
}
