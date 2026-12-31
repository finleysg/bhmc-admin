import React from "react"
import { Heading, Row, Column, Text } from "@react-email/components"

import { EmailLayout, labelCell, paragraph, subheading, tableRow, valueCell } from "./components"

interface UnrecordedPaymentAlertEmailProps {
	eventName: string
	players: string[]
	registrationId: number
	paymentId: number
	paymentCode: string
}

export function UnrecordedPaymentAlertEmail({
	eventName,
	players,
	registrationId,
	paymentId,
	paymentCode,
}: UnrecordedPaymentAlertEmailProps) {
	return (
		<EmailLayout>
			<Heading as="h3" style={subheading}>
				Unrecorded Payment Detected
			</Heading>
			<Text style={paragraph}>
				Stripe reports this payment as paid, but it isn&apos;t recorded as paid here. The players
				below are still awaiting payment, and their spots are held until someone steps in.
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
				<Column style={labelCell}>Registration ID:</Column>
				<Column style={valueCell}>{registrationId}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Payment ID:</Column>
				<Column style={valueCell}>{paymentId}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Stripe PI:</Column>
				<Column style={valueCell}>{paymentCode}</Column>
			</Row>

			<Text style={paragraph}>
				Likely action: check the charge in Stripe and the registration in the Registration
				Inspector, then either sign the players up or refund the charge.
			</Text>
		</EmailLayout>
	)
}
