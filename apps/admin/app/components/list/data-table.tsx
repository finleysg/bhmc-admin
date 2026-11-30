import Link from "next/link"
import type { ReactNode } from "react"

import { Card, CardContent } from "@/components/shadcn/card"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/shadcn/table"
import { cn } from "@/lib/utils"

export interface Column<T> {
	header: string
	cell: (row: T) => ReactNode
	className?: string
	/** Hides the column on narrower screens (it still shows on the mobile card). */
	hideBelow?: "sm" | "md" | "lg"
}

interface DataTableProps<T> {
	rows: T[]
	/** The first column is the row's link to its detail page. */
	columns: [Column<T>, ...Column<T>[]]
	rowKey: (row: T) => string | number
	rowHref: (row: T) => string
}

const hidden = {
	sm: "hidden sm:table-cell",
	md: "hidden md:table-cell",
	lg: "hidden lg:table-cell",
} as const

/**
 * A page of records (ADR 0008): a table on wider screens and stacked cards on phones. Each
 * row links to its record's detail page through its first column.
 */
export function DataTable<T>({ rows, columns, rowKey, rowHref }: DataTableProps<T>) {
	const [primary, ...rest] = columns
	return (
		<>
			<Card className="hidden py-0 md:block">
				<Table>
					<TableHeader>
						<TableRow>
							{columns.map((column, i) => (
								<TableHead
									key={column.header}
									className={cn(
										i === 0 && "pl-6",
										i === columns.length - 1 && "pr-6",
										column.hideBelow && hidden[column.hideBelow],
										column.className,
									)}
								>
									{column.header}
								</TableHead>
							))}
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((row) => (
							<TableRow key={rowKey(row)}>
								{columns.map((column, i) => (
									<TableCell
										key={column.header}
										className={cn(
											i === 0 && "pl-6",
											i === columns.length - 1 && "pr-6",
											column.hideBelow && hidden[column.hideBelow],
											column.className,
										)}
									>
										{i === 0 ? (
											<Link
												href={rowHref(row)}
												className="font-medium text-primary hover:underline"
											>
												{column.cell(row)}
											</Link>
										) : (
											column.cell(row)
										)}
									</TableCell>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</Card>

			<ul className="space-y-3 md:hidden">
				{rows.map((row) => (
					<li key={rowKey(row)}>
						<Link href={rowHref(row)} className="block">
							<Card className="py-4 transition-colors hover:bg-muted/50">
								<CardContent className="space-y-1 px-4">
									<p className="font-semibold">{primary.cell(row)}</p>
									{rest.map((column) => (
										<p key={column.header} className="text-sm text-muted-foreground">
											{column.header}: {column.cell(row)}
										</p>
									))}
								</CardContent>
							</Card>
						</Link>
					</li>
				))}
			</ul>
		</>
	)
}
