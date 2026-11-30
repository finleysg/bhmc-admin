"use client"

import { useState } from "react"

import {
	ANNOUNCEMENT_VISIBILITY,
	type Announcement,
	type AnnouncementVisibility,
} from "@repo/domain/types"

import { ContentEditor } from "@/components/content-editor"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import { toClubLocalInput } from "@/lib/club-time"
import type { FormState } from "@/lib/form-state"

import { DocumentPicker } from "./document-picker"

export interface EventChoice {
	id: number
	name: string
	startDate: string
}

interface AnnouncementFormProps {
	announcement?: Announcement
	/** Events it can link to: this season's, plus its current event. */
	events: EventChoice[]
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

const NO_EVENT = "none"

/** An announcement's title, text (markdown), display window, audience, event, and documents. */
export function AnnouncementForm({ announcement, events, action }: AnnouncementFormProps) {
	const [text, setText] = useState(announcement?.text ?? "")
	const [eventId, setEventId] = useState(
		announcement?.event ? String(announcement.event.id) : NO_EVENT,
	)
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!errors.title}>
						<FieldLabel htmlFor="announcement-title">Title</FieldLabel>
						<Input
							id="announcement-title"
							name="title"
							maxLength={200}
							defaultValue={announcement?.title ?? ""}
							aria-invalid={!!errors.title}
							disabled={isPending}
						/>
						<FieldError>{errors.title}</FieldError>
					</Field>
					<Field data-invalid={!!errors.text}>
						<FieldLabel>Text</FieldLabel>
						<input type="hidden" name="text" value={text} />
						<ContentEditor
							value={text}
							onChange={setText}
							disabled={isPending}
							placeholder="Write your announcement..."
							minHeight="200px"
						/>
						<FieldError>{errors.text}</FieldError>
					</Field>
					<div className="grid gap-4 sm:grid-cols-3">
						<Field data-invalid={!!errors.starts}>
							<FieldLabel htmlFor="announcement-starts">Starts showing</FieldLabel>
							<Input
								id="announcement-starts"
								name="starts"
								type="datetime-local"
								defaultValue={toClubLocalInput(announcement?.starts)}
								aria-invalid={!!errors.starts}
								disabled={isPending}
							/>
							<FieldError>{errors.starts}</FieldError>
						</Field>
						<Field data-invalid={!!errors.expires}>
							<FieldLabel htmlFor="announcement-expires">Stops showing</FieldLabel>
							<Input
								id="announcement-expires"
								name="expires"
								type="datetime-local"
								defaultValue={toClubLocalInput(announcement?.expires)}
								aria-invalid={!!errors.expires}
								disabled={isPending}
							/>
							<FieldError>{errors.expires}</FieldError>
						</Field>
						<Field data-invalid={!!errors.visibility}>
							<FieldLabel htmlFor="announcement-visibility">Shown to</FieldLabel>
							<Select
								name="visibility"
								defaultValue={announcement?.visibility ?? "A"}
								disabled={isPending}
							>
								<SelectTrigger id="announcement-visibility" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{(
										Object.entries(ANNOUNCEMENT_VISIBILITY) as [AnnouncementVisibility, string][]
									).map(([code, label]) => (
										<SelectItem key={code} value={code}>
											{label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<FieldError>{errors.visibility}</FieldError>
						</Field>
					</div>
					<FieldDescription>Times are club time (Central).</FieldDescription>
					<Field data-invalid={!!errors.eventId}>
						<FieldLabel htmlFor="announcement-event">Event</FieldLabel>
						<input type="hidden" name="eventId" value={eventId === NO_EVENT ? "" : eventId} />
						<Select value={eventId} onValueChange={setEventId} disabled={isPending}>
							<SelectTrigger id="announcement-event" className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NO_EVENT}>None</SelectItem>
								{events.map((evt) => (
									<SelectItem key={evt.id} value={String(evt.id)}>
										{evt.name} ({evt.startDate})
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<FieldError>{errors.eventId}</FieldError>
					</Field>
					<Field data-invalid={!!errors.documentIds}>
						<FieldLabel>Documents</FieldLabel>
						<DocumentPicker
							name="documentIds"
							defaultDocuments={announcement?.documents ?? []}
							disabled={isPending}
						/>
						<FieldError>{errors.documentIds}</FieldError>
					</Field>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : announcement ? "Save" : "Add announcement"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
