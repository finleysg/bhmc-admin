import { File, FileImage, FileSpreadsheet, FileText, Presentation } from "lucide-react"

import { cn } from "@/lib/utils"

/** An icon for the file's type. */
export function FileIcon({ contentType, className }: { contentType: string; className?: string }) {
	const props = {
		className: cn("size-5 shrink-0 text-muted-foreground", className),
		"aria-hidden": true,
	}
	if (contentType.startsWith("image/")) return <FileImage {...props} />
	if (
		contentType.includes("spreadsheet") ||
		contentType.includes("excel") ||
		contentType === "text/csv"
	)
		return <FileSpreadsheet {...props} />
	if (contentType.includes("presentation") || contentType.includes("powerpoint"))
		return <Presentation {...props} />
	if (
		contentType === "application/pdf" ||
		contentType.includes("word") ||
		contentType.startsWith("text/")
	)
		return <FileText {...props} />
	return <File {...props} />
}
