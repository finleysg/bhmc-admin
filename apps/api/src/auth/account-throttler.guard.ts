import { Injectable } from "@nestjs/common"
import { ThrottlerGuard } from "@nestjs/throttler"

import { AccountError } from "./account-error"

/** The per-IP request limit, answered in the shape the sign-up and password pages read. */
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
	protected throwThrottlingException(): Promise<void> {
		throw new AccountError({ non_field_errors: ["Too many tries. Try again in an hour."] }, 429)
	}
}
