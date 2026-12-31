import React from "react"
import { Heading, Row, Column, Text } from "@react-email/components"

import { EmailLayout, labelCell, paragraph, subheading, tableRow, valueCell } from "./components"

interface StalePaymentNotificationEmailProps {
	eventName: string
	eventDate: string
	registrationDate: string
	registrationId: number
	players: string[]
	paymentCode: string | null
}

export function StalePaymentNotificationEmail({
	eventName,
	eventDate,
	registrationDate,
	registrationId,
	players,
	paymentCode,
}: StalePaymentNotificationEmailProps) {
	return (
		<EmailLayout>
			<Heading as="h3" style={subheading}>
				Failed Payment Alert
			</Heading>
			<Text style={paragraph}>
				The registration payment was not completed, and no money was taken. The players below are
				NOT signed up for this event:
			</Text>

			<Row style={tableRow}>
				<Column style={labelCell}>Players:</Column>
				<Column style={valueCell}>{players.join(", ")}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Event:</Column>
				<Column style={valueCell}>{eventName}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Event Date:</Column>
				<Column style={valueCell}>{eventDate}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Registered:</Column>
				<Column style={valueCell}>{registrationDate}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Registration ID:</Column>
				<Column style={valueCell}>{registrationId}</Column>
			</Row>
			{paymentCode && (
				<Row style={tableRow}>
					<Column style={labelCell}>Payment Code:</Column>
					<Column style={valueCell}>{paymentCode}</Column>
				</Row>
			)}

			<Text style={paragraph}>
				Please reach out to the tournament coordinator or treasurer if you still want to get into
				this event.
			</Text>
		</EmailLayout>
	)
}
