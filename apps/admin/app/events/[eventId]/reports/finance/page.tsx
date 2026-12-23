"use client"

import { ChevronRightIcon } from "@heroicons/react/24/outline"
import { useParams } from "next/navigation"

import { ReportPage } from "@/components/report-page"
import { formatCurrency } from "@/lib/use-report"
import type { FinanceReport, FinanceReportEntry, FinanceReportLine } from "@repo/domain/types"

const Entries = ({ entries }: { entries: FinanceReportEntry[] }) => (
	<div className="overflow-x-auto bg-base-200 mb-2">
		<table className="table table-xs">
			<thead>
				<tr>
					<th>Date</th>
					<th>Name</th>
					<th>Description</th>
					<th>Reference</th>
					<th className="text-right">Amount</th>
				</tr>
			</thead>
			<tbody>
				{entries.map((entry, i) => (
					<tr key={i}>
						<td className="whitespace-nowrap">{entry.date}</td>
						<td>{entry.name}</td>
						<td>{entry.description}</td>
						<td>{entry.reference}</td>
						<td className="text-right">{formatCurrency(entry.amount)}</td>
					</tr>
				))}
			</tbody>
		</table>
	</div>
)

const Line = ({ line }: { line: FinanceReportLine }) => {
	const amount = (
		<>
			<span>{line.label}</span>
			<span>{formatCurrency(line.amount)}</span>
		</>
	)
	if (!line.entries?.length) {
		return (
			<div className={`flex justify-between py-1 pl-6 ${line.isTotal ? "font-bold" : ""}`}>
				{amount}
			</div>
		)
	}
	return (
		<details className="group">
			<summary className="flex items-center gap-2 py-1 cursor-pointer hover:bg-base-200">
				<ChevronRightIcon className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
				<span className="flex flex-1 justify-between">{amount}</span>
			</summary>
			<Entries entries={line.entries} />
		</details>
	)
}

const FinanceSummary = ({ data }: { data: FinanceReport | null }) => {
	if (!data) return null

	return (
		<div className="space-y-4">
			{data.warnings.length > 0 && (
				<div role="alert" className="alert alert-warning">
					<ul className="list-disc pl-4 text-sm">
						{data.warnings.map((warning) => (
							<li key={warning}>{warning}</li>
						))}
					</ul>
				</div>
			)}
			<div className="card bg-base-100 shadow-xl">
				<div className="card-body text-sm">
					<p>Select a line to see what it is made of.</p>
					{data.sections.map((section) => (
						<section key={section.title} className="mt-2">
							<h2 className="font-semibold text-info">{section.title}</h2>
							{section.lines.map((line) => (
								<Line key={line.label} line={line} />
							))}
						</section>
					))}
				</div>
			</div>
		</div>
	)
}

export default function FinanceReportPage() {
	const params = useParams()
	const eventId = params.eventId as string

	return (
		<ReportPage<FinanceReport>
			title="Finance Report"
			eventId={eventId}
			fetchPath={`/api/events/${eventId}/reports/finance`}
			excelPath={`/api/events/${eventId}/reports/finance/excel`}
			filenamePrefix="finance-report"
			showCount={false}
		>
			{(data) => <FinanceSummary data={data} />}
		</ReportPage>
	)
}
