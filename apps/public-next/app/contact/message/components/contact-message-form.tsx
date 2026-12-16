"use client"

import { FormEvent, useRef, useState } from "react"
import Script from "next/script"
import { useRouter } from "next/navigation"
import { z } from "zod"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"

interface Turnstile {
	render(
		container: HTMLElement,
		options: {
			sitekey: string
			callback: (token: string) => void
			"expired-callback": () => void
			"error-callback": () => void
		},
	): string
	reset(widgetId: string): void
	remove(widgetId: string): void
}

declare global {
	interface Window {
		turnstile?: Turnstile
	}
}

const ContactMessageSchema = z.object({
	fullName: z.string().trim().min(1, "Please enter your name."),
	email: z.string().trim().min(1, "A valid email address is required.").email(),
	messageText: z.string().trim().min(1, "Enter the text of your message."),
})

type ContactMessageData = z.infer<typeof ContactMessageSchema>

function formatZodErrors(error: z.ZodError): Record<string, string> {
	const errors: Record<string, string> = {}
	for (const issue of error.issues) {
		const key = issue.path[0]
		if (key) {
			errors[String(key)] = issue.message
		}
	}
	return errors
}

export function ContactMessageForm({ turnstileSiteKey }: { turnstileSiteKey: string }) {
	const router = useRouter()
	const [formData, setFormData] = useState<ContactMessageData>({
		fullName: "",
		email: "",
		messageText: "",
	})
	// Honeypot: hidden from people, so only bots fill it in.
	const [website, setWebsite] = useState("")
	const [turnstileToken, setTurnstileToken] = useState("")
	const [errors, setErrors] = useState<Record<string, string>>({})
	const [submitting, setSubmitting] = useState(false)
	const [submitError, setSubmitError] = useState("")
	const widgetContainer = useRef<HTMLDivElement>(null)
	const widgetId = useRef<string | null>(null)

	function renderWidget() {
		if (!window.turnstile || !widgetContainer.current || widgetId.current) return
		widgetId.current = window.turnstile.render(widgetContainer.current, {
			sitekey: turnstileSiteKey,
			callback: setTurnstileToken,
			"expired-callback": () => setTurnstileToken(""),
			"error-callback": () => setTurnstileToken(""),
		})
	}

	function handleChange(field: keyof ContactMessageData, value: string) {
		setFormData((prev) => ({ ...prev, [field]: value }))
		setErrors((prev) => ({ ...prev, [field]: "" }))
	}

	async function handleSubmit(e: FormEvent) {
		e.preventDefault()
		setSubmitError("")

		const result = ContactMessageSchema.safeParse(formData)
		if (!result.success) {
			setErrors(formatZodErrors(result.error))
			return
		}
		if (!turnstileToken) {
			setSubmitError("Please complete the verification below.")
			return
		}

		setSubmitting(true)
		try {
			const response = await fetch("/api/contact", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...result.data, website, turnstileToken }),
			})

			if (response.status === 429) {
				throw new Error("You've sent several messages recently. Please try again later.")
			}
			if (!response.ok) {
				throw new Error("Failed to send your message. Please try again.")
			}

			router.push("/contact")
		} catch (error) {
			setSubmitError(error instanceof Error ? error.message : String(error))
			// A token is good for one check, so get a fresh one for the next try.
			setTurnstileToken("")
			if (widgetId.current) window.turnstile?.reset(widgetId.current)
		} finally {
			setSubmitting(false)
		}
	}

	return (
		<div className="mx-auto max-w-lg">
			<Script
				src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
				onReady={renderWidget}
			/>
			<Card>
				<CardHeader>
					<CardTitle>Send Us a Message</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<p className="text-sm text-muted-foreground">
						Messages are delivered to the four club officers: president, vice-president, secretary,
						and treasurer. We try to respond promptly, but please be patient if no-one gets back to
						you right away.
					</p>

					{submitError && (
						<div className="rounded-md bg-destructive p-3 text-sm text-destructive-foreground">
							{submitError}
						</div>
					)}

					<form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
						<div className="space-y-2">
							<Label htmlFor="fullName">Name</Label>
							<Input
								id="fullName"
								type="text"
								value={formData.fullName}
								onChange={(e) => handleChange("fullName", e.target.value)}
							/>
							{errors.fullName && <p className="text-sm text-destructive">{errors.fullName}</p>}
						</div>

						<div className="space-y-2">
							<Label htmlFor="email">Email</Label>
							<Input
								id="email"
								type="email"
								value={formData.email}
								onChange={(e) => handleChange("email", e.target.value)}
							/>
							{errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
						</div>

						<div className="space-y-2">
							<Label htmlFor="messageText">Message</Label>
							<Textarea
								id="messageText"
								rows={6}
								value={formData.messageText}
								onChange={(e) => handleChange("messageText", e.target.value)}
							/>
							{errors.messageText && (
								<p className="text-sm text-destructive">{errors.messageText}</p>
							)}
						</div>

						<div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
							<label htmlFor="website">Website</label>
							<input
								id="website"
								name="website"
								type="text"
								tabIndex={-1}
								autoComplete="off"
								value={website}
								onChange={(e) => setWebsite(e.target.value)}
							/>
						</div>

						<div ref={widgetContainer} />

						<div className="flex gap-2">
							<Button type="submit" disabled={submitting}>
								{submitting ? "Sending..." : "Send Message"}
							</Button>
							<Button
								type="button"
								variant="outline"
								disabled={submitting}
								onClick={() => router.push("/contact")}
							>
								Cancel
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>
		</div>
	)
}
