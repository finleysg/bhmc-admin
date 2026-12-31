"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { AlertCircle } from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { getEventUrl, RegistrationType } from "@/lib/event-utils"
import { useAddFriend } from "@/lib/hooks/use-my-friends"
import { useMyPlayer } from "@/lib/hooks/use-my-player"
import type { FeePlayer } from "@/lib/registration/fee-utils"
import { calculateAmountDue } from "@/lib/registration/payment-utils"
import { useRegistration } from "@/lib/registration/registration-context"
import { ReviewStep } from "@/lib/registration/registration-reducer"
import type { ServerRegistrationSlot } from "@/lib/registration/types"
import { BIRTH_DATE_REQUIRED, MINIMUM_AGE_REQUIRED } from "@repo/domain/types"
import { AmountDue } from "../components/amount-due"
import { BirthDateForm } from "../components/birth-date-form"
import { CancelButton } from "../components/cancel-button"
import { FriendPicker } from "../components/friend-picker"
import { PlayerPicker } from "../components/player-picker"
import { expiredMessage, RegistrationCountdown } from "../components/registration-countdown"
import { SlotGroup } from "../components/slot-group"

export default function RegisterPage() {
	const router = useRouter()
	const searchParams = useSearchParams()
	const {
		clubEvent,
		registration,
		payment,
		mode,
		error,
		isAddingPlayers,
		selectedStart,
		selectedSession,
		addPlayer,
		canRegister,
		cancelRegistration,
		createRegistration,
		selectSession,
		setError,
		updateRegistrationNotes,
		updateStep,
	} = useRegistration()

	const { data: myPlayer } = useMyPlayer()
	const { mutate: addFriendMutation } = useAddFriend()

	const [notes, setNotes] = useState(registration?.notes ?? "")
	const [showPriorityDialog, setShowPriorityDialog] = useState(false)
	const [isContinuing, setIsContinuing] = useState(false)

	// Select the session from the query param before creating the registration
	const sessionParam = searchParams.get("session")
	const sessionSelectedRef = useRef(false)
	useEffect(() => {
		if (!clubEvent || sessionSelectedRef.current || selectedSession) return
		if (!sessionParam) return

		const sessionId = parseInt(sessionParam, 10)
		if (isNaN(sessionId)) return

		const sessions = clubEvent.sessions ?? []
		const session = sessions.find((s) => s.id === sessionId)
		if (session) {
			sessionSelectedRef.current = true
			selectSession({
				id: session.id,
				name: session.name,
				registrationLimit: session.registration_limit,
				feeOverrides: session.fee_overrides.map((o) => ({
					eventFeeId: o.event_fee,
					amount: Number(o.amount),
				})),
			})
		}
	}, [clubEvent, sessionParam, selectSession, selectedSession])

	// For non-choice events (e.g. season registration), auto-create the registration
	// since there is no reserve step. For choice events, redirect back (user skipped
	// reserve, or — critically — their slot hold lost the race at the database level
	// and we must never let them stay on this screen with no valid registration).
	const creatingRef = useRef(false)
	const [needsBirthDate, setNeedsBirthDate] = useState(false)
	const [underAgeMessage, setUnderAgeMessage] = useState<string | null>(null)
	useEffect(() => {
		// Once there is a registration, losing it (canceled, expired) must not start another.
		if (registration) creatingRef.current = true
		if (registration || !clubEvent || needsBirthDate) return

		// If a session param is specified but not yet selected, wait for the session selection
		if (sessionParam && !selectedSession) return

		if (!clubEvent.can_choose) {
			if (
				clubEvent.registration_type === RegistrationType.MembersOnly &&
				myPlayer &&
				!myPlayer.is_member
			) {
				setError("This event is restricted to members.")
				return
			}
			if (
				clubEvent.registration_type === RegistrationType.ReturningMembersOnly &&
				myPlayer &&
				myPlayer.last_season !== clubEvent.season - 1
			) {
				setError("This event is restricted to returning members.")
				return
			}
			if (!creatingRef.current) {
				creatingRef.current = true
				void createRegistration().catch((e: unknown) => {
					// The club requires a birth date: ask for it, then try again. Any other
					// error surfaces via provider state; render path will handle it.
					const code = (e as { code?: string } | null)?.code
					if (code === BIRTH_DATE_REQUIRED) {
						creatingRef.current = false
						setNeedsBirthDate(true)
						setError(null)
					} else if (code === MINIMUM_AGE_REQUIRED) {
						// Kept here because provider errors clear themselves after a few seconds.
						setUnderAgeMessage((e as Error).message)
						setError(null)
					}
				})
			}
		} else {
			if (error) {
				toast.error(error)
				setError(null)
			}
			router.replace(getEventUrl(clubEvent))
		}
	}, [
		registration,
		clubEvent,
		router,
		createRegistration,
		myPlayer,
		setError,
		sessionParam,
		selectedSession,
		error,
		needsBirthDate,
	])

	// Auto-dismiss error after 5 seconds
	const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	useEffect(() => {
		if (error) {
			if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
			errorTimerRef.current = setTimeout(() => setError(null), 5000)
		}
		return () => {
			if (errorTimerRef.current) clearTimeout(errorTimerRef.current)
		}
	}, [error, setError])

	// Computed values
	const feeCount = clubEvent?.fees?.length ?? 0
	const layout =
		clubEvent?.maximum_signup_group_size === 1 || feeCount > 5 ? "vertical" : "horizontal"
	const showPickers = (clubEvent?.maximum_signup_group_size ?? 0) > 1
	const fees = clubEvent?.fees ?? []

	const feeMap = useMemo(() => new Map(clubEvent?.fees.map((f) => [f.id, f])), [clubEvent?.fees])
	const amountDue = useMemo(
		() => calculateAmountDue(payment?.details ?? [], feeMap),
		[payment, feeMap],
	)

	const excludeIds = useMemo(
		() => registration?.slots.filter((s) => s.player).map((s) => s.player!.id) ?? [],
		[registration?.slots],
	)

	// Find first empty slot
	const findEmptySlot = useCallback((): ServerRegistrationSlot | undefined => {
		return registration?.slots.find((s) => !s.player)
	}, [registration?.slots])

	// Handle adding a player (from search or friend picker)
	const handleAddPlayer = useCallback(
		(playerId: number, playerName: string, player: FeePlayer) => {
			const emptySlot = findEmptySlot()
			if (!emptySlot) {
				setError("All player slots are filled.")
				return
			}
			addPlayer(emptySlot, playerId, playerName, player)
			addFriendMutation(playerId)
		},
		[findEmptySlot, addPlayer, addFriendMutation, setError],
	)

	// Handle picking a player for a specific slot (from "Add a player" link)
	// Currently a no-op since PlayerPicker always targets the first empty slot
	const handlePickPlayer = useCallback(() => {}, [])

	// Handle continue
	const handleContinue = useCallback(async () => {
		if (mode === "new" && !canRegister()) {
			setShowPriorityDialog(true)
			return
		}
		setIsContinuing(true)
		try {
			await updateRegistrationNotes(notes)
			updateStep(ReviewStep)
			router.replace(`${getEventUrl(clubEvent!)}/review`)
		} catch {
			// Error handled by provider
		} finally {
			setIsContinuing(false)
		}
	}, [canRegister, notes, updateRegistrationNotes, updateStep, router])

	// Handle expiration
	const handleExpired = useCallback(() => {
		void cancelRegistration("timeout", mode).then((cancelled) => {
			if (mode === "edit" && !cancelled) return
			toast.error(expiredMessage(mode))
			router.replace(getEventUrl(clubEvent!))
		})
	}, [cancelRegistration, clubEvent, mode, router])

	// Handle cancel
	const handleCanceled = useCallback(() => {
		router.replace(getEventUrl(clubEvent!))
	}, [clubEvent, router])

	// Handle priority dialog close
	const handlePriorityClose = useCallback(() => {
		setShowPriorityDialog(false)
		void cancelRegistration("violation", "new").then(() => {
			router.replace(getEventUrl(clubEvent!))
		})
	}, [cancelRegistration, clubEvent, router])

	if (!clubEvent) return null

	if (!registration) {
		if (needsBirthDate) {
			return (
				<BirthDateForm
					onSaved={() => setNeedsBirthDate(false)}
					onCancel={() => router.replace(getEventUrl(clubEvent))}
				/>
			)
		}
		if (underAgeMessage) {
			return (
				<Card>
					<CardContent className="space-y-4 pt-6">
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{underAgeMessage}</AlertDescription>
						</Alert>
						<p className="text-sm">
							If the birth date on your profile is wrong, correct it in{" "}
							<Link href="/member/account" className="text-primary underline">
								your account
							</Link>{" "}
							and sign up again.
						</p>
						<Button variant="outline" onClick={() => router.replace(getEventUrl(clubEvent))}>
							Back to Event
						</Button>
					</CardContent>
				</Card>
			)
		}
		if (error) {
			return (
				<Card>
					<CardContent className="space-y-4 pt-6">
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{error}</AlertDescription>
						</Alert>
						<Button variant="outline" onClick={() => router.replace(getEventUrl(clubEvent))}>
							Back to Event
						</Button>
					</CardContent>
				</Card>
			)
		}
		return null
	}

	const minGroup = clubEvent.minimum_signup_group_size ?? 1
	const maxGroup = clubEvent.maximum_signup_group_size ?? 1

	return (
		<>
			<div className="grid gap-6 md:grid-cols-[560px_16rem]">
				{/* Main card */}
				<Card>
					<CardHeader>
						<div className="flex items-start justify-between gap-4">
							<CardTitle className="text-lg">Players and Fees</CardTitle>
							{showPickers && clubEvent && (
								<div className="w-64 shrink-0">
									<PlayerPicker
										eventId={clubEvent.id}
										onSelect={handleAddPlayer}
										excludeIds={excludeIds}
									/>
								</div>
							)}
						</div>
					</CardHeader>
					<CardContent className="space-y-4">
						{/* Subtitle row */}
						<div className="flex items-center justify-between">
							{selectedStart && (
								<p className="text-sm italic text-blue-600 dark:text-blue-400">{selectedStart}</p>
							)}
							{showPickers && (
								<div className="md:hidden">
									<FriendPicker onSelect={handleAddPlayer} excludeIds={excludeIds} />
								</div>
							)}
						</div>

						{/* Error */}
						{error && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" />
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						)}

						{/* Fee grid */}
						<SlotGroup layout={layout} eventFees={fees} onPickPlayer={handlePickPlayer} />

						{/* Amount due */}
						<AmountDue amountDue={amountDue} />

						<Separator />

						{/* Notes */}
						<div className="space-y-2">
							<Label htmlFor="registration-notes">Notes / Special Requests</Label>
							<Textarea
								id="registration-notes"
								placeholder="Any special requests or notes for this registration..."
								value={notes}
								onChange={(e) => setNotes(e.target.value)}
								rows={3}
							/>
						</div>
					</CardContent>
					<CardFooter className="flex flex-col gap-4">
						{/* Countdown */}
						{(mode === "new" || isAddingPlayers) && registration.expires && (
							<RegistrationCountdown expires={registration.expires} onExpired={handleExpired} />
						)}

						{/* Actions */}
						<div className="flex w-full justify-end gap-2">
							<CancelButton mode={mode} onCanceled={handleCanceled} />
							<Button onClick={() => void handleContinue()} disabled={isContinuing}>
								{isContinuing ? "Saving..." : "Continue"}
							</Button>
						</div>
					</CardFooter>
				</Card>

				{/* Sidebar: Friend picker (desktop only) */}
				{showPickers && (
					<div className="hidden md:block">
						<FriendPicker onSelect={handleAddPlayer} excludeIds={excludeIds} />
					</div>
				)}
			</div>

			{/* Priority registration violation dialog */}
			<AlertDialog open={showPriorityDialog} onOpenChange={setShowPriorityDialog}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Priority Registration</AlertDialogTitle>
						<AlertDialogDescription>
							During the priority registration period, you must have {minGroup} to {maxGroup}{" "}
							players to register. Please wait until sign ups open for twosomes and singles.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogAction onClick={handlePriorityClose}>OK</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	)
}
