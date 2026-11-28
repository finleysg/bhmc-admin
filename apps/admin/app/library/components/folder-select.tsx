"use client"

import type { LibraryFolderNode } from "@repo/domain/types"

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

import { folderLabel } from "../library-utils"

interface FolderSelectProps {
	id: string
	folders: LibraryFolderNode[]
	/** The choices; null is the library root. */
	options: (number | null)[]
	value: number | null
	onChange: (value: number | null) => void
	disabled?: boolean
}

const toValue = (id: number | null) => (id === null ? "root" : String(id))

/** Picks a folder by its full path; submits as `folderId` ("root" for the root). */
export function FolderSelect({
	id,
	folders,
	options,
	value,
	onChange,
	disabled,
}: FolderSelectProps) {
	const sorted = [...options].sort((a, b) =>
		folderLabel(folders, a).localeCompare(folderLabel(folders, b)),
	)
	return (
		<Select
			name="folderId"
			value={toValue(value)}
			onValueChange={(v) => onChange(v === "root" ? null : Number(v))}
			disabled={disabled}
		>
			<SelectTrigger id={id} className="w-full">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{sorted.map((option) => (
					<SelectItem key={toValue(option)} value={toValue(option)}>
						{option === null ? "Library (top level)" : folderLabel(folders, option)}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}
