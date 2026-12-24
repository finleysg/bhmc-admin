"use client"

import { useState } from "react"

import type { CheckInGroup, CheckInPlayer } from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Input } from "@/components/shadcn/input"
import { Label } from "@/components/shadcn/label"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

import { PlayerFees } from "./player-fees"

const ALL = "all"

/** Owes a fee, or isn't registered here at all: the starter needs to speak to them. */
const needsAttention = (p: CheckInPlayer) =>
	p.slotId === null || p.fees.some((f) => f.state === "owed" || f.state === "started")

/** Who hasn't bought skins, so the starter can offer them: players, or teams for team skins. */
function withoutSkins(players: CheckInPlayer[]): number {
	const missing = players.flatMap((p) => {
		const skins = p.fees.find((f) => /skins/i.test(f.name) && f.state === "none")
		return skins ? [[p.playerName, ...skins.teammates].sort().join("|")] : []
	})
	return new Set(missing).size
}

function Group({ eventId, group, open }: { eventId: number; group: CheckInGroup; open: boolean }) {
	const attention = group.players.filter(needsAttention).length
	const noSkins = withoutSkins(group.players)
	const teamSkins = group.players.some((p) => p.fees.some((f) => f.teammates.length > 0))
	return (
		// Keyed on `open` by the caller, so a search opens its matches but a tap still toggles them.
		<details open={open} className="group rounded-md border bg-card">
			<summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3">
				<span className="text-lg font-bold">{group.start ?? "No start"}</span>
				{group.courseName && (
					<span className="text-sm text-muted-foreground">{group.courseName}</span>
				)}
				{attention > 0 ? (
					<Badge className="bg-red-700 text-white">{attention} to see</Badge>
				) : (
					<Badge variant="outline">No one owes</Badge>
				)}
				{noSkins > 0 && (
					<Badge variant="secondary">
						{`${noSkins} ${teamSkins ? (noSkins === 1 ? "team " : "teams ") : ""}without skins`}
					</Badge>
				)}
				<span className="w-full text-sm text-muted-foreground group-open:hidden">
					{group.players.map((p) => p.playerName).join(", ")}
				</span>
			</summary>
			<ul className="divide-y border-t">
				{group.players.map((p) => (
					<li key={p.playerId} className="p-3">
						{/* Remounted when the fees change, so the choices match what is still unpaid. */}
						<PlayerFees key={JSON.stringify(p.fees)} eventId={eventId} player={p} />
					</li>
				))}
			</ul>
		</details>
	)
}

/** The event's groups in tee order, narrowed by course, name, or who still owes. */
export function CheckInBoard({ eventId, groups }: { eventId: number; groups: CheckInGroup[] }) {
	const [course, setCourse] = useState(ALL)
	const [name, setName] = useState("")
	const [onlyOwing, setOnlyOwing] = useState(false)

	const courses = [...new Set(groups.map((g) => g.courseName).filter((c) => c !== null))].sort()
	const text = name.trim().toLowerCase()
	const shown = groups.filter(
		(g) =>
			(course === ALL || g.courseName === course) &&
			(!text || g.players.some((p) => p.playerName.toLowerCase().includes(text))) &&
			(!onlyOwing || g.players.some(needsAttention)),
	)
	const teeSheet = shown.filter((g) => g.onTeeSheet)
	const others = shown.filter((g) => !g.onTeeSheet)
	const list = (some: CheckInGroup[]) =>
		some.map((g) => (
			<Group key={`${g.key}-${text !== ""}`} eventId={eventId} group={g} open={text !== ""} />
		))

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-3">
				<Input
					type="search"
					aria-label="Find a player"
					placeholder="Find a player"
					value={name}
					onChange={(e) => setName(e.target.value)}
					className="w-full sm:w-56"
				/>
				{courses.length > 1 && (
					<Select value={course} onValueChange={setCourse}>
						<SelectTrigger className="w-40" aria-label="Course">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value={ALL}>All courses</SelectItem>
							{courses.map((c) => (
								<SelectItem key={c} value={c}>
									{c}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
				<div className="flex items-center gap-2">
					<Checkbox
						id="only-owing"
						checked={onlyOwing}
						onCheckedChange={(checked) => setOnlyOwing(checked === true)}
					/>
					<Label htmlFor="only-owing">Only groups with someone to see</Label>
				</div>
			</div>
			{shown.length === 0 && (
				<p className="py-6 text-center text-muted-foreground">No groups match.</p>
			)}
			{list(teeSheet)}
			{others.length > 0 && teeSheet.length > 0 && (
				<h3 className="pt-4 font-semibold">Registered, but not on the tee sheet</h3>
			)}
			{list(others)}
		</div>
	)
}
