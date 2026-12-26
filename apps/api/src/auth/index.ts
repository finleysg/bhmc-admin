import { Request } from "express"
import { AuthUser } from "@repo/domain/types"

export interface AuthenticatedRequest extends Request {
	user: AuthUser
}

export * from "./decorators"
export { AuthModule } from "./auth.module"
export { AuthUserRepository } from "./auth-user.repository"
export { AuthUserService } from "./auth-user.service"
export { JwtAuthGuard } from "./jwt.guard"
export { toCurrentUser, type CurrentUser } from "./me.controller"
