import { BadRequestException } from "@nestjs/common"
import type { z } from "zod"

/** Parses a request body, or throws a 400 listing every problem. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
	const result = schema.safeParse(body)
	if (!result.success) {
		throw new BadRequestException(
			result.error.issues.map((i) =>
				i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
			),
		)
	}
	return result.data
}
