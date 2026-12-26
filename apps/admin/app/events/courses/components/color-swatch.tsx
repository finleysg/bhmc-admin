/** A color's sample and code, or "None". */
export function ColorSwatch({ color }: { color: string | null }) {
	if (!color) return "None"
	return (
		<span className="inline-flex items-center gap-2">
			<span
				aria-hidden
				className="inline-block size-4 rounded border"
				style={{ backgroundColor: color }}
			/>
			{color}
		</span>
	)
}
