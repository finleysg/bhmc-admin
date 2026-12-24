"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

import { getCurrentUser, login as djangoLogin, logout as djangoLogout } from "./django-auth"
import { hasAdminRole } from "@repo/domain/functions"
import { DjangoUser } from "@repo/domain/types"

interface AuthContextType {
	user: DjangoUser | null
	isLoading: boolean
	isAuthenticated: boolean
	/** Holds Event Admin or Club Admin (superusers hold both) */
	hasAdminAccess: boolean
	/** Holds Board, which opens the Document Library (superusers hold it too) */
	hasBoardAccess: boolean
	/** Can see and settle event payouts: the Payouts role, or Event Admin */
	hasPayoutsAccess: boolean
	/** Can use check-in at the first tee: the Starter role, or Event Admin */
	hasCheckInAccess: boolean
	login: (
		email: string,
		password: string,
	) => Promise<{ success: true; user: DjangoUser } | { success: false; error: string }>
	/** Resolves to false, leaving the user signed in, if the server did not sign them out */
	logout: () => Promise<boolean>
	refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
	const [user, setUser] = useState<DjangoUser | null>(null)
	const [isLoading, setIsLoading] = useState(true)

	const refreshUser = useCallback(async () => {
		try {
			const currentUser = await getCurrentUser()
			setUser(currentUser)
		} catch (error) {
			console.error("Failed to refresh user:", error)
			setUser(null)
		}
	}, [])

	// Check auth status on mount
	useEffect(() => {
		const checkAuth = async () => {
			setIsLoading(true)
			try {
				const currentUser = await getCurrentUser()
				setUser(currentUser)
			} catch (error) {
				console.error("Auth check failed:", error)
				setUser(null)
			} finally {
				setIsLoading(false)
			}
		}

		void checkAuth()
	}, [])

	const login = useCallback(async (email: string, password: string) => {
		const result = await djangoLogin(email, password)
		if (result.success === false) {
			return { success: false as const, error: result.error }
		}
		setUser(result.user)
		return { success: true as const, user: result.user }
	}, [])

	const logout = useCallback(async () => {
		const { success } = await djangoLogout()
		if (success) setUser(null)
		return success
	}, [])

	const value = useMemo(
		() => ({
			user,
			isLoading,
			isAuthenticated: user !== null,
			hasAdminAccess: user ? hasAdminRole(user, ["event-admin", "club-admin"]) : false,
			hasBoardAccess: user ? hasAdminRole(user, ["board"]) : false,
			hasPayoutsAccess: user ? hasAdminRole(user, ["payouts", "event-admin"]) : false,
			hasCheckInAccess: user ? hasAdminRole(user, ["starter", "event-admin"]) : false,
			login,
			logout,
			refreshUser,
		}),
		[user, isLoading, login, logout, refreshUser],
	)

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
	const context = useContext(AuthContext)
	if (context === undefined) {
		throw new Error("useAuth must be used within an AuthProvider")
	}
	return context
}
