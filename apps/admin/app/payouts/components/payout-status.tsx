import type { PayoutStatusValue } from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"

const VARIANT: Record<PayoutStatusValue, "default" | "secondary" | "outline"> = {
	Pending: "outline",
	Confirmed: "secondary",
	Posted: "default",
	Delivered: "default",
}

export function PayoutStatus({ status }: { status: PayoutStatusValue }) {
	return <Badge variant={VARIANT[status]}>{status}</Badge>
}
