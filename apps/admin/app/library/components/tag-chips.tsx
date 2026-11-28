import Link from "next/link"

import type { LibraryTagRef } from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"

export const tagHref = (name: string) => `/library?tag=${encodeURIComponent(name)}`

/** A file's tags; each opens the tag view. */
export function TagChips({ tags }: { tags: LibraryTagRef[] }) {
	if (tags.length === 0) return null
	return (
		<ul className="flex flex-wrap gap-1" aria-label="Tags">
			{tags.map((tag) => (
				<li key={tag.id}>
					<Badge variant="secondary" asChild>
						<Link href={tagHref(tag.name)}>{tag.name}</Link>
					</Badge>
				</li>
			))}
		</ul>
	)
}
