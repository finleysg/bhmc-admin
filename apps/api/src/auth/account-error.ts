import { HttpException } from "@nestjs/common"

/** Messages by field, the shape Django answered with and the sign-in pages read. */
export class AccountError extends HttpException {
	constructor(errors: Record<string, string[]>, status = 400) {
		super(errors, status)
	}
}
