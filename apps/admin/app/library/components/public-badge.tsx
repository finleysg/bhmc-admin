import { Globe } from "lucide-react"

import type { LibraryPublicationRef } from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"

/** Marks a file published to the public site (ADR 0007, amended), titled as the public sees it. */
export function PublicBadge({ published }: { published: LibraryPublicationRef }) {
	return (
		<Badge variant="secondary" title={`On the public site as "${published.title}"`}>
			<Globe aria-hidden />
			Public
		</Badge>
	)
}
