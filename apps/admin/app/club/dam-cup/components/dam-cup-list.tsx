"use client"

import { useState } from "react"

import type { DamCupResult } from "@repo/domain/types"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { FormDialog } from "@/components/forms/form-dialog"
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

import { deleteDamCup, saveDamCup } from "../actions"

type Dialog = { mode: "add" } | { mode: "edit" | "delete"; result: DamCupResult } | null

export function DamCupList({ results }: { results: DamCupResult[] }) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const close = (open: boolean) => !open && setDialog(null)
	const editing = dialog?.mode === "edit" ? dialog.result : null
	const nextSeason = Math.max(new Date().getFullYear(), ...results.map((r) => r.season + 1))

	return (
		<div className="space-y-4">
			<Button onClick={() => setDialog({ mode: "add" })}>Add result</Button>

			{results.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No results yet.</p>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Season</TableHead>
							<TableHead className="text-right">Good Guys</TableHead>
							<TableHead className="text-right">Bad Guys</TableHead>
							<TableHead className="hidden sm:table-cell">Site</TableHead>
							<TableHead className="text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{results.map((result) => (
							<TableRow key={result.id}>
								<TableCell className="font-medium">{result.season}</TableCell>
								<TableCell className="text-right tabular-nums">{result.goodGuys}</TableCell>
								<TableCell className="text-right tabular-nums">{result.badGuys}</TableCell>
								<TableCell className="hidden sm:table-cell">{result.site}</TableCell>
								<TableCell>
									<div className="flex justify-end gap-2">
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "edit", result })}
										>
											Edit
										</Button>
										<Button
											size="sm"
											variant="outline"
											onClick={() => setDialog({ mode: "delete", result })}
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
				title={editing ? `Edit ${editing.season} result` : "Add result"}
				submitLabel={editing ? "Save" : "Add result"}
				action={(prev, formData) => saveDamCup(editing?.id ?? null, prev, formData)}
			>
				{({ errors, isPending }) => (
					<>
						<div className="grid gap-4 sm:grid-cols-3">
							<Field data-invalid={!!errors.season}>
								<FieldLabel htmlFor="damcup-season">Season</FieldLabel>
								<Input
									id="damcup-season"
									name="season"
									type="number"
									defaultValue={editing?.season ?? nextSeason}
									aria-invalid={!!errors.season}
									disabled={isPending}
								/>
								<FieldError>{errors.season}</FieldError>
							</Field>
							<Field data-invalid={!!errors.goodGuys}>
								<FieldLabel htmlFor="damcup-good">Good Guys</FieldLabel>
								<Input
									id="damcup-good"
									name="goodGuys"
									type="number"
									step={0.5}
									min={0}
									defaultValue={editing?.goodGuys ?? ""}
									aria-invalid={!!errors.goodGuys}
									disabled={isPending}
								/>
								<FieldError>{errors.goodGuys}</FieldError>
							</Field>
							<Field data-invalid={!!errors.badGuys}>
								<FieldLabel htmlFor="damcup-bad">Bad Guys</FieldLabel>
								<Input
									id="damcup-bad"
									name="badGuys"
									type="number"
									step={0.5}
									min={0}
									defaultValue={editing?.badGuys ?? ""}
									aria-invalid={!!errors.badGuys}
									disabled={isPending}
								/>
								<FieldError>{errors.badGuys}</FieldError>
							</Field>
						</div>
						<Field data-invalid={!!errors.site}>
							<FieldLabel htmlFor="damcup-site">Site</FieldLabel>
							<Input
								id="damcup-site"
								name="site"
								maxLength={30}
								placeholder="e.g. Bunker Hills GC"
								defaultValue={editing?.site ?? ""}
								aria-invalid={!!errors.site}
								disabled={isPending}
							/>
							<FieldError>{errors.site}</FieldError>
						</Field>
					</>
				)}
			</FormDialog>
			<ConfirmDialog
				open={dialog?.mode === "delete"}
				onOpenChange={close}
				title={dialog?.mode === "delete" ? `Delete the ${dialog.result.season} result?` : ""}
				description="It is removed from the public Dam Cup page."
				confirmLabel="Delete"
				action={() =>
					dialog?.mode === "delete"
						? deleteDamCup(dialog.result.id)
						: Promise.resolve({ status: "idle" })
				}
			/>
		</div>
	)
}
