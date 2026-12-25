import React from "react"
import { Heading, Link, Text } from "@react-email/components"

import { EmailLayout, link, paragraph, subheading } from "./components"

interface AccountLinkEmailProps {
	url: string
}

/** Confirms the email address of someone who signed up on the public site. */
export function AccountActivationEmail({ url }: AccountLinkEmailProps) {
	return (
		<EmailLayout>
			<Heading as="h3" style={subheading}>
				Activate Your Account
			</Heading>
			<Text style={paragraph}>
				To confirm your email and activate your account at bhmc.org, please click on the following
				link:
			</Text>
			<Text style={paragraph}>
				<Link href={url} style={link}>
					{url}
				</Link>
			</Text>
			<Text style={paragraph}>
				The link works for three days. Thank you for your interest in our club!
			</Text>
		</EmailLayout>
	)
}

export function PasswordResetEmail({ url }: AccountLinkEmailProps) {
	return (
		<EmailLayout>
			<Heading as="h3" style={subheading}>
				Reset Your Password
			</Heading>
			<Text style={paragraph}>
				You're receiving this email because you requested a password reset for your account at
				bhmc.org. Please go to the following page and enter a new password:
			</Text>
			<Text style={paragraph}>
				<Link href={url} style={link}>
					{url}
				</Link>
			</Text>
			<Text style={paragraph}>
				The link works for three days. If you didn't ask for this, you can ignore this email.
			</Text>
		</EmailLayout>
	)
}
