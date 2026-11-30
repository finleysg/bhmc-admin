import { notFound } from "next/navigation"

import type { ContactMessage } from "@repo/domain/types"

import { DetailItem, DetailList } from "@/components/detail-list"
import { DetailPage } from "@/components/list"
import { Card, CardContent } from "@/components/shadcn/card"
import { formatClubDateTime } from "@/lib/club-time"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

export default async function ContactMessagePage({
	params,
	searchParams,
}: {
	params: Promise<{ messageId: string }>
	searchParams: Promise<SearchParams>
}) {
	const messageId = Number((await params).messageId)
	if (!Number.isInteger(messageId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/contact-messages")
	const message = await apiGet<ContactMessage>(`/contact-messages/${messageId}`)

	return (
		<DetailPage
			title={`From ${message.fullName}`}
			description={formatClubDateTime(message.messageDate)}
			backHref={back}
			backLabel="Contact messages"
		>
			<DetailList>
				<DetailItem
					label="Email"
					value={
						<a href={`mailto:${message.email}`} className="text-primary hover:underline">
							{message.email}
						</a>
					}
				/>
			</DetailList>
			<Card>
				<CardContent>
					<p className="whitespace-pre-wrap">{message.messageText}</p>
				</CardContent>
			</Card>
		</DetailPage>
	)
}
