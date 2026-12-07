"use client"

import { useSearchParams } from "next/navigation"
import { Suspense, useState } from "react"

import { useAuth } from "../../lib/auth-context"
import { afterSignIn, hardNavigate } from "../../lib/landing-page"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { Field, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import { LoadingSpinner } from "@/components/ui/loading-spinner"

function SignInForm() {
	const [email, setEmail] = useState("")
	const [password, setPassword] = useState("")
	const [isLoading, setIsLoading] = useState(false)
	const [error, setError] = useState("")
	const searchParams = useSearchParams()
	const { login } = useAuth()
	const returnUrl = searchParams.get("returnUrl")

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		void handleSignIn()
	}

	const handleSignIn = async () => {
		setIsLoading(true)
		setError("")

		try {
			const result = await login(email, password)

			if (!result.success) {
				setError(result.error || "Sign-in failed")
				setIsLoading(false)
				return
			}
			// A full page load: a client-side push can reuse a redirect to /sign-in that was
			// prefetched (for the Dashboard link) before the session cookie existed. The button
			// stays on "Signing in..." until the next page loads.
			hardNavigate(afterSignIn(result.user, returnUrl))
		} catch (err) {
			setError("An unexpected error occurred")
			console.error("Sign-in error:", err)
			setIsLoading(false)
		}
	}

	return (
		<Card className="w-full max-w-md">
			<CardHeader>
				<CardTitle className="text-center text-2xl">Sign In</CardTitle>
			</CardHeader>
			<CardContent>
				<form onSubmit={handleSubmit} className="space-y-4">
					<Field>
						<FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
						<Input
							id="sign-in-email"
							type="email"
							autoComplete="email"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							placeholder="Enter your email"
							required
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
						<Input
							id="sign-in-password"
							type="password"
							autoComplete="current-password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="Enter your password"
							required
						/>
					</Field>
					{error && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" disabled={isLoading} className="w-full">
						{isLoading ? "Signing in..." : "Sign In"}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}

export default function SignInPage() {
	return (
		// Centered in the space below the header and breadcrumb.
		<div className="flex min-h-[calc(100svh-12rem)] items-center justify-center px-4">
			<Suspense fallback={<LoadingSpinner size="lg" />}>
				<SignInForm />
			</Suspense>
		</div>
	)
}
