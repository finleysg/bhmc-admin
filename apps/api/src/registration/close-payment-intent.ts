import type { StripeService } from "../stripe/stripe.service"

/**
 * Cancels an unfinished PaymentIntent so it can't be paid. False when it was paid, or is being
 * processed; throws when Stripe can't be reached.
 */
export async function closePaymentIntent(
	stripe: Pick<StripeService, "retrievePaymentIntent" | "cancelPaymentIntent">,
	code: string,
): Promise<boolean> {
	const { status } = await stripe.retrievePaymentIntent(code)
	if (status === "canceled") return true
	if (status === "succeeded" || status === "processing") return false
	await stripe.cancelPaymentIntent(code)
	return true
}
