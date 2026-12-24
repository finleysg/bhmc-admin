"use client"

import { ChevronDown, LogOut } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/shadcn/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu"

import { useAuth } from "../../lib/auth-context"
import { hardNavigate } from "../../lib/landing-page"

/** The signed-in user's name, opening a menu to sign out. */
export default function UserMenu() {
	const { user, logout } = useAuth()

	if (!user) return null

	const signOut = async () => {
		if (await logout()) {
			hardNavigate("/sign-in")
		} else {
			toast.error("Could not sign out. Please try again.")
		}
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					className="min-w-0 max-w-40 shrink px-2 font-normal text-header-foreground hover:bg-white/10 hover:text-header-foreground sm:max-w-none"
				>
					<span className="truncate">
						{`${user.firstName} ${user.lastName}`.trim() || user.email}
					</span>
					<ChevronDown />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem onSelect={() => void signOut()}>
					<LogOut />
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}
