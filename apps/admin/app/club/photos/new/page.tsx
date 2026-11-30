import type { Choice } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { Card, CardContent } from "@/components/shadcn/card"
import { apiGet } from "@/lib/server-api"

import { PhotoUploadForm } from "../components/photo-upload-form"

/** Uploads a club photo to the public gallery. */
export default async function NewPhotoPage() {
	const tags = await apiGet<Choice[]>("/tags/choices")

	return (
		<DetailPage title="Upload a photo" backHref="/club/photos" backLabel="Photos">
			<Card>
				<CardContent>
					<PhotoUploadForm tags={tags} />
				</CardContent>
			</Card>
		</DetailPage>
	)
}
