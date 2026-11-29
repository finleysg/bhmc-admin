import Link from "next/link"

import type { TagUsage } from "@repo/domain/types"

import { Card, CardContent } from "@/components/shadcn/card"
import { apiGet } from "@/lib/server-api"

import { PhotoUploadForm } from "./components/photo-upload-form"

/** Uploads a club photo to the public gallery. */
export default async function PhotoUploadPage() {
	const tags = await apiGet<TagUsage[]>("/tags")

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-heading text-2xl font-bold">Upload a photo</h2>
					<p className="text-muted-foreground">Photos appear in the public gallery.</p>
				</div>
				<Link href="/club/photos/tags" className="text-sm text-primary hover:underline">
					Manage tags
				</Link>
			</div>
			<Card>
				<CardContent>
					<PhotoUploadForm tags={tags} />
				</CardContent>
			</Card>
		</div>
	)
}
