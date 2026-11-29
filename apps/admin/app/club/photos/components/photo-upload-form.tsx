"use client"

import { type FormEvent, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import type { Tag } from "@repo/domain/types"

import { TagSelector } from "@/components/forms/tag-selector"
import { Button } from "@/components/shadcn/button"
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import { sendForm } from "@/lib/upload"

import { ImagePicker } from "./image-picker"

const MAX_CAPTION = 240

interface Errors {
	caption?: string
	tags?: string
	image?: string
	form?: string
}

export function PhotoUploadForm({ tags }: { tags: Tag[] }) {
	const router = useRouter()
	const [file, setFile] = useState<File | null>(null)
	const [selected, setSelected] = useState<string[]>([])
	const [errors, setErrors] = useState<Errors>({})
	const [isPending, setPending] = useState(false)
	// Remounts the form's uncontrolled fields after a successful upload.
	const [formKey, setFormKey] = useState(0)

	const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault()
		const value = new FormData(e.currentTarget).get("caption")
		const caption = typeof value === "string" ? value.trim() : ""
		const found: Errors = {}
		if (!caption) found.caption = "Enter a caption"
		if (selected.length === 0) found.tags = "Choose at least one tag"
		if (!file) found.image = "Choose an image"
		setErrors(found)
		if (Object.keys(found).length > 0) return

		const body = new FormData()
		body.set("year", String(new Date().getFullYear()))
		body.set("caption", caption)
		body.set("tags", selected.join("|"))
		body.set("raw_image", file!)
		setPending(true)
		const result = await sendForm("/api/photos", "POST", body)
		setPending(false)
		if (!result.ok) return setErrors({ form: result.message })

		toast.success("Photo uploaded")
		setFile(null)
		setSelected([])
		setFormKey((k) => k + 1)
		router.refresh()
	}

	return (
		<form key={formKey} onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-6">
			<Field data-invalid={!!errors.caption}>
				<FieldLabel htmlFor="photo-caption">Caption</FieldLabel>
				<Input
					id="photo-caption"
					name="caption"
					maxLength={MAX_CAPTION}
					placeholder="What's in the photo?"
					aria-invalid={!!errors.caption}
					disabled={isPending}
				/>
				<FieldError>{errors.caption}</FieldError>
			</Field>

			<FieldSet data-invalid={!!errors.tags}>
				<FieldLegend variant="label">Tags</FieldLegend>
				<FieldDescription>Choose existing tags, or type a new one to create it.</FieldDescription>
				<TagSelector
					value={selected}
					onChange={setSelected}
					allTags={tags}
					disabled={isPending}
					label="Photo tags"
				/>
				<FieldError>{errors.tags}</FieldError>
			</FieldSet>

			<Field data-invalid={!!errors.image}>
				<FieldLabel>Image</FieldLabel>
				<ImagePicker file={file} onFileSelect={setFile} />
				<FieldError>{errors.image}</FieldError>
			</Field>

			{errors.form && <p className="text-sm text-destructive">{errors.form}</p>}

			<div className="flex justify-end">
				<Button type="submit" disabled={isPending}>
					{isPending ? "Uploading..." : "Upload photo"}
				</Button>
			</div>
		</form>
	)
}
