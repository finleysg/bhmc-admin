"use client"

import { useState } from "react"

import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"

interface ColorFieldProps {
	name: string
	label: string
	defaultValue: string | null
	error?: string
	disabled?: boolean
}

/** A color typed as #rrggbb or chosen from the picker; blank means none. */
export function ColorField({ name, label, defaultValue, error, disabled }: ColorFieldProps) {
	const [value, setValue] = useState(defaultValue ?? "")
	const id = `course-${name}`
	return (
		<Field data-invalid={!!error}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<div className="flex gap-2">
				<input
					type="color"
					aria-label={`Pick ${label.toLowerCase()}`}
					className="h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-transparent p-1"
					value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"}
					onChange={(e) => setValue(e.target.value)}
					disabled={disabled}
				/>
				<Input
					id={id}
					name={name}
					maxLength={7}
					placeholder="None"
					value={value}
					onChange={(e) => setValue(e.target.value)}
					aria-invalid={!!error}
					disabled={disabled}
				/>
			</div>
			<FieldError>{error}</FieldError>
		</Field>
	)
}
