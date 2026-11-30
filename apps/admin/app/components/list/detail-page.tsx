import Link from "next/link"
import type { ReactNode } from "react"

import { ArrowLeft } from "lucide-react"

interface DetailPageProps {
	title: string
	description?: ReactNode
	/** The list this record belongs to (with its filters, from `returnTo`). */
	backHref: string
	backLabel: string
	/** Record actions in the header, such as a DeleteButton. */
	actions?: ReactNode
	children: ReactNode
}

/** The frame of every record's detail page, and of its list's /new page (ADR 0008). */
export function DetailPage({
	title,
	description,
	backHref,
	backLabel,
	actions,
	children,
}: DetailPageProps) {
	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<Link
				href={backHref}
				className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft className="size-4" /> {backLabel}
			</Link>
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-heading text-2xl font-bold">{title}</h2>
					{description && <p className="text-muted-foreground">{description}</p>}
				</div>
				{actions}
			</div>
			{children}
		</div>
	)
}
