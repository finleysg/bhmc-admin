import { Controller, Get, Inject, ParseIntPipe, Query } from "@nestjs/common"

import { Public } from "../auth"

import { PublicContentService } from "./public-content.service"

const OptionalInt = new ParseIntPipe({ optional: true })

/**
 * The club content the public site shows, for anyone. Paths, filters, and bodies are the ones
 * Django served under /api, except that a player is only an id and a name.
 */
@Controller("public")
@Public()
export class PublicContentController {
	constructor(@Inject(PublicContentService) private readonly content: PublicContentService) {}

	@Get("news")
	news() {
		return this.content.news()
	}

	@Get("page-content")
	pageContent(@Query("key") key?: string) {
		return this.content.pageContent(key)
	}

	@Get("policies")
	policies(@Query("policy_type") policyType?: string) {
		return this.content.policies(policyType)
	}

	@Get("documents")
	documents(
		@Query("year", OptionalInt) year?: number,
		@Query("event_id", OptionalInt) eventId?: number,
		@Query("type") documentType?: string,
	) {
		return this.content.documents({ year, eventId, documentType })
	}

	@Get("static-documents")
	staticDocuments(@Query("code") code?: string) {
		return this.content.staticDocuments(code)
	}

	@Get("board")
	board() {
		return this.content.board()
	}

	@Get("aces")
	aces(
		@Query("season", OptionalInt) season?: number,
		@Query("player_id", OptionalInt) playerId?: number,
	) {
		return this.content.aces({ season, playerId })
	}

	@Get("champions")
	champions(
		@Query("season", OptionalInt) season?: number,
		@Query("player", OptionalInt) playerId?: number,
	) {
		return this.content.champions({ season, playerId })
	}

	@Get("low-scores")
	lowScores(@Query("season", OptionalInt) season?: number) {
		return this.content.lowScores(season)
	}

	@Get("dam-cup")
	damCup() {
		return this.content.damCup()
	}
}
