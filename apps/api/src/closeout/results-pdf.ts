import { EventTypeChoices } from "@repo/domain/types"
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces"

import { isScrambleOrShamble } from "./closeout"

/** One imported result row. */
export interface PdfResultRow {
	flight: string | null
	position: number
	playerName: string
	score: number | null
	amount: number
	/** Skins: what was won ("Birdie on 4"). */
	summary: string | null
	/** Team events: the team (Golf Genius's id) the player played on. */
	teamId: string | null
}

export interface PdfTournament {
	name: string
	format: string | null
	isNet: boolean
	rows: PdfResultRow[]
}

/** What the results PDF is made from. */
export interface ResultsPdfInput {
	event: { name: string; startDate: string; eventType: string; teamSize: number | null }
	courses: string[]
	/** Each course's color ("#bd0429"), when it has one. */
	courseColors: Record<string, string | null>
	tournaments: PdfTournament[]
}

/** A gross tournament beside its net one; either side may be missing. */
export interface TournamentPair {
	gross: PdfTournament | null
	net: PdfTournament | null
}

export interface CourseResults {
	course: string
	/** The course's color, for its headings; null for the default. */
	color: string | null
	scoring: TournamentPair[]
	skins: TournamentPair[]
	proxies: { name: string; playerName: string | null; amount: number | null }[]
}

export interface ResultsPdfLayout {
	title: string
	courses: CourseResults[]
}

const SCORING = ["stroke", "stableford", "quota"]
const SKINS = "skins"
const PROXY = "user_scored"
/** Formats the PDF doesn't show: points have their own report. */
const SKIPPED = ["points"]

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The course a tournament is for, from its name: "Gross LG/LN - East", "3 East Proxy", or "3E Proxy"
 * (a hole and the course's initial). Null when no course, or more than one, matches.
 */
export function courseOf(name: string, courses: string[]): string | null {
	const byName = courses.filter((c) => new RegExp(`\\b${escape(c)}\\b`, "i").test(name))
	if (byName.length === 1) return byName[0]
	if (byName.length > 1) return null
	const byInitial = courses.filter((c) =>
		new RegExp(`^\\d+\\s*${escape(c.charAt(0))}\\b`, "i").test(name),
	)
	return byInitial.length === 1 ? byInitial[0] : null
}

/** A tournament's name without its course and gross/net, to pair gross with net. */
function pairKey(name: string, course: string): string {
	return name
		.replace(new RegExp(`\\s*-?\\s*\\b${escape(course)}\\b`, "i"), "")
		.replace(/\b(gross|net)\b/i, "")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase()
}

function pairUp(tournaments: PdfTournament[], course: string): TournamentPair[] {
	const pairs = new Map<string, TournamentPair>()
	for (const t of tournaments) {
		const key = pairKey(t.name, course)
		const pair = pairs.get(key) ?? { gross: null, net: null }
		// A second tournament with the same key and side stands on its own.
		if (pair[t.isNet ? "net" : "gross"]) {
			pairs.set(`${key}#${t.name}`, { gross: t.isNet ? null : t, net: t.isNet ? t : null })
			continue
		}
		pair[t.isNet ? "net" : "gross"] = t
		pairs.set(key, pair)
	}
	return [...pairs.values()]
}

/**
 * Lays out a weeknight's results a course at a time: its scoring tournaments and its
 * skins (gross beside net), then its proxies. Returns why not when the event doesn't follow that
 * pattern (scrambles and shambles, majors flighted by flight), whose results PDFs stay manual.
 */
export function resultsPdfLayout(input: ResultsPdfInput): ResultsPdfLayout | { reason: string } {
	const { event, courses } = input
	if (event.eventType !== EventTypeChoices.WEEKNIGHT) {
		return { reason: "Results PDFs are made for weeknight events only." }
	}
	if (isScrambleOrShamble(event.name)) {
		return { reason: "Results PDFs aren't made for scrambles and shambles." }
	}
	if (courses.length === 0) return { reason: "The event has no courses." }

	const shown = input.tournaments.filter(
		(t) => !SKIPPED.includes(t.format ?? "") && t.name.trim().toLowerCase() !== "overall",
	)
	if (shown.length === 0) return { reason: "The event has no results to show." }
	const unmatched = shown.filter((t) => courseOf(t.name, courses) === null)
	if (unmatched.length > 0) {
		return {
			reason: `These tournaments don't name one of the event's courses (${courses.join(", ")}): ${unmatched.map((t) => t.name).join(", ")}.`,
		}
	}

	return {
		title: `${longDate(event.startDate)} - ${event.name} Results`,
		courses: courses
			.map((course) => {
				const mine = shown.filter((t) => courseOf(t.name, courses) === course)
				return {
					course,
					color: input.courseColors[course] ?? null,
					scoring: pairUp(
						mine.filter((t) => SCORING.includes(t.format ?? "")),
						course,
					),
					// Skins by what was won ("Birdie on 4"), as on the results report.
					skins: pairUp(
						mine
							.filter((t) => t.format === SKINS)
							.map((t) => ({
								...t,
								rows: [...t.rows].sort((a, b) => (a.summary ?? "").localeCompare(b.summary ?? "")),
							})),
						course,
					),
					proxies: mine
						.filter((t) => t.format === PROXY)
						.map((t) => {
							const winner = [...t.rows].sort((a, b) => a.position - b.position)[0]
							return {
								name: t.name,
								playerName: winner?.playerName ?? null,
								amount: winner?.amount ?? null,
							}
						}),
				}
			})
			.filter((c) => c.scoring.length + c.skins.length + c.proxies.length > 0),
	}
}

/** "2026-05-13" as "May 13, 2026". */
function longDate(date: string): string {
	return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
		month: "long",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	})
}

const money = (n: number | null) => (n == null ? "" : `$${n.toFixed(2)}`)

const DEFAULT_COLOR = "#2f8f7a"
const FLIGHT_GAP = 6
/** The skins table's columns; the proxies use them too, so Player and Amount line up. */
const SKINS_WIDTHS = ["*", 26, 80, 40]
const HEX = /^#[0-9a-f]{6}$/i

/** The course's color, or the default when it has none (or it isn't a #rrggbb color). */
function courseColor(color: string | null): string {
	return color && HEX.test(color) ? color : DEFAULT_COLOR
}

/** A light tint of a #rrggbb color (mixed with white), for heading bands behind dark text. */
export function tint(color: string, amount = 0.25): string {
	const channel = (i: number) => {
		const c = parseInt(color.slice(i, i + 2), 16)
		return Math.round(255 - (255 - c) * amount)
			.toString(16)
			.padStart(2, "0")
	}
	return `#${channel(1)}${channel(3)}${channel(5)}`
}

function band(title: string, fill: string): TableCell {
	return { text: title, bold: true, fillColor: fill }
}

/**
 * A scoring table: the flight on its first row only, with a gap before each new flight, and in
 * team events before each new team. Without flights (most team events) there's no Flight column.
 */
function scoringTable(t: PdfTournament | null, fill: string): Content {
	if (!t) return { text: "" }
	const flights = t.rows.some((r) => r.flight)
	const columns = [...(flights ? ["Flight"] : []), "Pos", "Player", "Score", "Amount"]
	const head: TableCell[] = columns.map((h) => ({
		text: h,
		bold: true,
		alignment: h === "Flight" || h === "Player" ? "left" : "right",
	}))
	const body: TableCell[][] = [head]
	let previous: PdfResultRow | undefined
	for (const r of t.rows) {
		const newFlight = previous === undefined || r.flight !== previous.flight
		const newTeam = previous !== undefined && r.teamId !== null && r.teamId !== previous.teamId
		const gap = previous !== undefined && (newFlight || newTeam) ? FLIGHT_GAP : 0
		previous = r
		const margin: [number, number, number, number] = [0, gap, 0, 0]
		body.push([
			...(flights ? [{ text: newFlight ? (r.flight ?? "") : "", margin }] : []),
			{ text: String(r.position), alignment: "right", margin },
			{ text: r.playerName, margin },
			{ text: r.score == null ? "" : String(r.score), alignment: "right", margin },
			{ text: money(r.amount), alignment: "right", margin },
		])
	}
	if (t.rows.length === 0) {
		body.push([
			{ text: "No results", colSpan: columns.length, italics: true },
			...columns.slice(1).map(() => ""),
		])
	}
	return {
		stack: [
			{ table: { widths: ["*"], body: [[band(t.name, fill)]] }, layout: "noBorders" },
			{
				table: {
					headerRows: 1,
					widths: [...(flights ? [42] : []), 20, "*", 28, 40],
					body,
				},
				layout: "noBorders",
			},
		],
	}
}

function skinsTable(t: PdfTournament | null, fill: string): Content {
	if (!t) return { text: "" }
	const head: TableCell[] = ["Details", "Skins", "Player", "Amount"].map((h, i) => ({
		text: h,
		bold: true,
		alignment: i === 1 || i === 3 ? "right" : "left",
	}))
	const body: TableCell[][] = [head]
	for (const r of t.rows) {
		body.push([
			r.summary ?? "",
			{ text: String(r.position), alignment: "right" },
			r.playerName,
			{ text: money(r.amount), alignment: "right" },
		])
	}
	if (t.rows.length === 0) body.push([{ text: "No skins", colSpan: 4, italics: true }, "", "", ""])
	return {
		stack: [
			{ table: { widths: ["*"], body: [[band(t.name, fill)]] }, layout: "noBorders" },
			{ table: { headerRows: 1, widths: SKINS_WIDTHS, body }, layout: "noBorders" },
		],
	}
}

/** The course's proxies in the left half of the page, the name across Details and Skins. */
function proxiesTable(proxies: CourseResults["proxies"], fill: string): Content {
	const body: TableCell[][] = [
		[
			{ text: "Proxy", bold: true, fillColor: fill, colSpan: 2 },
			{ text: "", fillColor: fill },
			{ text: "Player", bold: true, fillColor: fill },
			{ text: "Amount", bold: true, fillColor: fill, alignment: "right" },
		],
		...proxies.map((p): TableCell[] => [
			{ text: p.name, colSpan: 2 },
			"",
			p.playerName ?? "No winner",
			{ text: money(p.amount), alignment: "right" },
		]),
	]
	return {
		columns: [
			{ table: { headerRows: 1, widths: SKINS_WIDTHS, body }, layout: "noBorders" },
			{ text: "" },
		],
		columnGap: 14,
		unbreakable: true,
	}
}

function pairs(
	list: TournamentPair[],
	table: (t: PdfTournament | null, fill: string) => Content,
	fill: string,
): Content[] {
	return list.map((p) => ({
		columns: [table(p.gross, fill), table(p.net, fill)],
		columnGap: 14,
		margin: [0, 0, 0, 10] as [number, number, number, number],
		unbreakable: true,
	}))
}

/** The PDF: a page per course, each with the event's title and the course's name. */
export function resultsPdfDocument(layout: ResultsPdfLayout): TDocumentDefinitions {
	const content: Content[] = layout.courses.map((c, i) => {
		const color = courseColor(c.color)
		const fill = tint(color)
		return {
			stack: [
				{ text: layout.title, style: "title" },
				{ text: c.course, style: "course", color },
				...pairs(c.scoring, scoringTable, fill),
				...pairs(c.skins, skinsTable, fill),
				...(c.proxies.length > 0 ? [proxiesTable(c.proxies, fill)] : []),
			],
			...(i > 0 ? { pageBreak: "before" as const } : {}),
		}
	})

	return {
		pageSize: "LETTER",
		pageMargins: [36, 36, 36, 40],
		defaultStyle: { font: "Helvetica", fontSize: 8.5, lineHeight: 1.15 },
		styles: {
			title: { fontSize: 14, bold: true, alignment: "center", margin: [0, 0, 0, 2] },
			course: { fontSize: 12, bold: true, alignment: "center", margin: [0, 0, 0, 10] },
		},
		footer: (page: number, pages: number) => ({
			text: `${layout.title} · page ${page} of ${pages}`,
			alignment: "center",
			fontSize: 7,
			color: "#666666",
			margin: [0, 12, 0, 0],
		}),
		content,
	}
}
