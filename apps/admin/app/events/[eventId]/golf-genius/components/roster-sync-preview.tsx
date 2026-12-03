"use client"

import type { RosterSyncPreview } from "@repo/domain/types"

import { Modal } from "@/components/ui/modal"

interface Props {
	preview: RosterSyncPreview | null
	onConfirm: (planId: string) => void
	onCancel: () => void
}

/** What Sync Roster is about to change in Golf Genius, confirmed before anything is written. */
export default function RosterSyncPreviewDialog({ preview, onConfirm, onCancel }: Props) {
	if (!preview) return null
	const changes = preview.add.length + preview.update.length + preview.remove.length

	return (
		<Modal isOpen onClose={onCancel} title="Sync roster to Golf Genius" className="max-w-2xl">
			<div className="space-y-4 py-2 text-sm">
				<p>
					{changes === 0
						? `Golf Genius is up to date (${preview.unchanged} players). Nothing will be sent.`
						: `${preview.unchanged} players are already up to date.`}
				</p>

				{preview.remove.length > 0 && (
					<section>
						<h4 className="font-semibold text-error">
							Remove {preview.remove.length} (no longer registered)
						</h4>
						<p className="text-xs opacity-70">
							They also come off the Golf Genius tee sheet, with any group, course, tee, or flight
							assigned there.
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
									{u.name} <span className="opacity-70">({u.changes.join(", ")})</span>
								</li>
							))}
						</ul>
					</section>
				)}
			</div>

			<div className="modal-action">
				<button className="btn" onClick={onCancel}>
					Cancel
				</button>
				<button
					className="btn btn-primary text-primary-content"
					onClick={() => onConfirm(preview.planId)}
				>
					{changes === 0 ? "Sync anyway" : `Apply ${changes} change${changes === 1 ? "" : "s"}`}
				</button>
			</div>
		</Modal>
	)
}
