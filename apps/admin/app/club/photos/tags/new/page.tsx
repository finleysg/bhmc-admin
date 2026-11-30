import { DetailPage } from "@/components/list"

import { createTag } from "../actions"
import { TagForm } from "../tag-form"

export default function NewTagPage() {
	return (
		<DetailPage title="New tag" backHref="/club/photos/tags" backLabel="Photo tags">
			<TagForm action={createTag} />
		</DetailPage>
	)
}
