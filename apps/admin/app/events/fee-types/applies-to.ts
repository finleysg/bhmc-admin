import { FeeRestrictionChoices } from "@repo/domain/types"

/** How a fee restriction reads in the admin ("None" means anyone can choose the fee). */
export function appliesTo(restriction: string): string {
	return restriction === FeeRestrictionChoices.NONE ? "Everyone" : restriction
}
