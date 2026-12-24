"use client"

import { ChevronDown, LogOut } from "lucide-react"
import { useState } from "react"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { Button } from "@/components/shadcn/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu"
import type { FormState } from "@/lib/form-state"

import { useAuth } from "../../lib/auth-context"
import { hardNavigate } from "../../lib/landing-page"

/**
 * The signed-in user's name, opening a menu to sign out. Phones have room only for initials, so
 * there the menu carries the name.
 */
export default function UserMenu() {
	const { user, logout } = useAuth()
	const [confirming, setConfirming] = useState(false)

	if (!user) return null

	const name = `${user.firstName} ${user.lastName}`.trim() || user.email
	const initials = `${user.firstName.charAt(0)}${user.lastName.charAt(0)}` || user.email.charAt(0)

	const signOut = async (): Promise<FormState> => {
		if (!(await logout())) {
			return { status: "error", message: "Could not sign out. Please try again." }
		}
		hardNavigate("/sign-in")
		return { status: "idle" }
	}

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						aria-label={name}
						className="px-2 font-normal text-header-foreground hover:bg-white/10 hover:text-header-foreground"
					>
						<span className="sm:hidden">{initials}</span>
						<span className="hidden sm:inline">{name}</span>
						<ChevronDown />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuLabel className="sm:hidden">{name}</DropdownMenuLabel>
					<DropdownMenuItem onSelect={() => setConfirming(true)}>
						<LogOut />
						Sign out
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title="Sign out?"
				description="This also signs you out of the bhmc.org site."
				confirmLabel="Sign out"
				action={signOut}
			/>
		</>
	)
}
