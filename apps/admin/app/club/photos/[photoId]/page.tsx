import { notFound } from "next/navigation"

import type { Choice, Photo } from "@repo/domain/types"

import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deletePhoto, updatePhoto } from "../actions"
import { PhotoForm } from "../components/photo-form"

export default async function PhotoPage({
	params,
	searchParams,
}: {
	params: Promise<{ photoId: string }>
	searchParams: Promise<SearchParams>
}) {
	const photoId = Number((await params).photoId)
	if (!Number.isInteger(photoId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/photos")
	const [photo, tags] = await Promise.all([
		apiGet<Photo>(`/photos/${photoId}`),
		apiGet<Choice[]>("/tags/choices"),
	])

	return (
		<DetailPage
			title={photo.caption || "Untitled photo"}
			description={`Uploaded by ${photo.createdBy}`}
			backHref={back}
			backLabel="Photos"
			actions={
				<DeleteButton
					title="Delete this photo?"
					description="It is removed from the public gallery."
					action={deletePhoto.bind(null, photoId, back)}
				/>
			}
		>
			{/* eslint-disable-next-line @next/no-img-element -- media bucket image */}
			<img src={photo.imageUrl} alt={photo.caption ?? ""} className="max-h-96 rounded-md" />
			<PhotoForm photo={photo} tags={tags} action={updatePhoto.bind(null, photoId)} />
		</DetailPage>
	)
}
