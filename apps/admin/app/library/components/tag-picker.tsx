"use client"

import type { LibraryTagRef } from "@repo/domain/types"

import { TagSelector } from "@/components/forms/tag-selector"
import { useFormAction } from "@/components/forms/use-form-action"

import { setFileTags } from "../actions"
import { tagHref } from "./tag-chips"

interface TagPickerProps {
	fileId: number
	tags: LibraryTagRef[]
	/** Every tag, to pick from. */
	allTags: LibraryTagRef[]
}

/** A file's tags: remove one, or add an existing tag or a new one. Each change saves. */
export function TagPicker({ fileId, tags, allTags }: TagPickerProps) {
	const { error, isPending, submit } = useFormAction((prev, formData) =>
		setFileTags(fileId, prev, formData),
	)

	const save = (names: string[]) => {
		const formData = new FormData()
		for (const name of names) formData.append("names", name)
		submit(formData)
	}

	return (
		<div className="space-y-2">
			<TagSelector
				value={tags.map((t) => t.name)}
				onChange={save}
				allTags={allTags}
				disabled={isPending}
				tagHref={tagHref}
			/>
			{error && <p className="text-sm text-destructive">{error}</p>}
		</div>
	)
}
