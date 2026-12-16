import React from "react"
import { Column, Heading, Row, Text } from "@react-email/components"

import { EmailLayout, labelCell, paragraph, subheading, tableRow, valueCell } from "./components"

interface ContactMessageEmailProps {
	fullName: string
	email: string
	messageText: string
}

/** A message from the public contact form, for the club officers. Reply goes to the sender. */
export function ContactMessageEmail({ fullName, email, messageText }: ContactMessageEmailProps) {
	return (
		<EmailLayout>
			<Heading as="h3" style={subheading}>
				Contact Us Message
			</Heading>
			<Row style={tableRow}>
				<Column style={labelCell}>From:</Column>
				<Column style={valueCell}>{fullName}</Column>
			</Row>
			<Row style={tableRow}>
				<Column style={labelCell}>Email:</Column>
				<Column style={valueCell}>{email}</Column>
			</Row>
			<Text style={{ ...paragraph, whiteSpace: "pre-wrap" }}>{messageText}</Text>
		</EmailLayout>
	)
}
