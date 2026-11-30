"use client"

import { useState } from "react"

import type { BoardMember } from "@repo/domain/types"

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

import { deleteBoardMember, saveBoardMember } from "../actions"

type Dialog = { mode: "add" } | { mode: "edit" | "delete"; member: BoardMember } | null

const nameOf = (m: BoardMember) => `${m.player.firstName} ${m.player.lastName}`

export function BoardList({ members }: { members: BoardMember[] }) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const close = (open: boolean) => !open && setDialog(null)
	const editing = dialog?.mode === "edit" ? dialog.member : null

	return (
		<div className="space-y-4">
			<Button onClick={() => setDialog({ mode: "add" })}>Add board member</Button>

			{members.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No board members yet.</p>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Name</TableHead>
							<TableHead>Role</TableHead>
							<TableHead>Term through</TableHead>
							<TableHead className="text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{members.map((member) => (
							<TableRow key={member.id}>
								<TableCell className="font-medium">{nameOf(member)}</TableCell>
								<TableCell>{member.role}</TableCell>
								<TableCell>{member.termExpires}</TableCell>
								<TableCell>
									<div className="flex justify-end gap-2">
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "edit", member })}
										>
											Edit
										</Button>
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "delete", member })}
										>
											Remove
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
				title={editing ? `Edit ${nameOf(editing)}` : "Add board member"}
				submitLabel={editing ? "Save" : "Add board member"}
				action={(prev, formData) => saveBoardMember(editing?.id ?? null, prev, formData)}
			>
				{({ errors, isPending }) => (
					<>
						<Field data-invalid={!!errors.playerId}>
							<FieldLabel htmlFor="board-player">Player</FieldLabel>
							<PlayerPicker
								id="board-player"
								name="playerId"
								defaultPlayer={editing?.player}
								disabled={isPending}
								invalid={!!errors.playerId}
							/>
							<FieldError>{errors.playerId}</FieldError>
						</Field>
						<div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
							<Field data-invalid={!!errors.role}>
								<FieldLabel htmlFor="board-role">Role</FieldLabel>
								<Input
									id="board-role"
									name="role"
									maxLength={40}
									placeholder="e.g. Treasurer"
									defaultValue={editing?.role ?? ""}
									aria-invalid={!!errors.role}
									disabled={isPending}
								/>
								<FieldError>{errors.role}</FieldError>
							</Field>
							<Field data-invalid={!!errors.termExpires}>
								<FieldLabel htmlFor="board-term">Term through</FieldLabel>
								<Input
									id="board-term"
									name="termExpires"
									type="number"
									defaultValue={editing?.termExpires ?? new Date().getFullYear() + 2}
									aria-invalid={!!errors.termExpires}
									disabled={isPending}
								/>
								<FieldError>{errors.termExpires}</FieldError>
							</Field>
						</div>
					</>
				)}
			</FormDialog>
			<ConfirmDialog
				open={dialog?.mode === "delete"}
				onOpenChange={close}
				title={dialog?.mode === "delete" ? `Remove ${nameOf(dialog.member)}?` : ""}
				description="They no longer appear as a board member on the public site. Their player record stays."
				confirmLabel="Remove"
				action={() =>
					dialog?.mode === "delete"
						? deleteBoardMember(dialog.member.id)
						: Promise.resolve({ status: "idle" })
				}
			/>
		</div>
	)
}
