import Link from "next/link"
import { Fragment } from "react"

import type { LibraryPathItem } from "@repo/domain/types"

import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@/components/shadcn/breadcrumb"

/** Library › folder › folder. With `current`, the last folder links too and `current` ends the trail. */
export function LibraryBreadcrumb({
	path,
	current,
}: {
	path: LibraryPathItem[]
	current?: string
}) {
	const crumbs = [{ id: null as number | null, name: "Library" }, ...path]
	const lastIsPage = current === undefined
	return (
		<Breadcrumb>
			<BreadcrumbList>
				{crumbs.map((crumb, i) => {
					const isPage = lastIsPage && i === crumbs.length - 1
					return (
						<Fragment key={crumb.id ?? "root"}>
							{i > 0 && <BreadcrumbSeparator />}
							<BreadcrumbItem>
								{isPage ? (
									<BreadcrumbPage className="font-semibold">{crumb.name}</BreadcrumbPage>
								) : (
									<BreadcrumbLink asChild>
										<Link
											href={crumb.id === null ? "/library" : `/library?folder=${crumb.id}`}
											className="py-1 text-primary hover:underline"
										>
											{crumb.name}
										</Link>
									</BreadcrumbLink>
								)}
							</BreadcrumbItem>
						</Fragment>
					)
				})}
				{current !== undefined && (
					<>
						<BreadcrumbSeparator />
						<BreadcrumbItem>
							<BreadcrumbPage className="font-semibold">{current}</BreadcrumbPage>
						</BreadcrumbItem>
					</>
				)}
			</BreadcrumbList>
		</Breadcrumb>
	)
}
