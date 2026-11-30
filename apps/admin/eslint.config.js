import nextPlugin from "@next/eslint-plugin-next"

import baseConfig from "../../packages/eslint-config/index.js"

export default [
	...baseConfig,
	{
		files: ["**/*.ts", "**/*.tsx"],
		plugins: {
			"@next": nextPlugin,
		},
		rules: {
			// Next.js Core Web Vitals rules
			"@next/no-html-link-for-pages": "error",
			"@next/no-img-element": "warn",
			"@next/no-sync-scripts": "error",
			"@next/no-css-tags": "error",
			"@next/no-head-element": "error",

			// Additional helpful Next.js rules
			"@next/no-document-import-in-page": "error",
			"@next/no-head-import-in-document": "error",
			"@next/google-font-display": "warn",
			"@next/google-font-preconnect": "warn",
			"@next/no-page-custom-font": "warn",
		},
	},
	{
		// ADR 0008: listing pages page on the server and render with the list kit
		// (app/components/list). Tables and client-side paging are allowed only in the kit and in
		// the legacy or non-listing files below. Convert a legacy list when it is next touched.
		files: ["app/**/*.ts", "app/**/*.tsx"],
		ignores: [
			"app/components/list/**",
			// Editing grids and previews, not record lists.
			"app/events/[[]eventId]/setup/components/fees-panel.tsx",
			"app/events/[[]eventId]/setup/components/sessions-panel.tsx",
			"app/events/fee-change/components/fee-change-form.tsx",
			"app/events/roll-forward/components/roll-forward-form.tsx",
			// Legacy lists and reports (client-side paging).
			"app/club/players/components/player-table.tsx",
			"app/events/page.tsx",
			"app/club/membership/page.tsx",
			"app/components/pagination.tsx",
			"app/events/[[]eventId]/reports/**",
		],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					paths: [
						{
							name: "@/components/shadcn/table",
							message:
								"Render lists with DataTable inside ListPage from @/components/list (ADR 0008).",
						},
						{
							name: "@tanstack/react-table",
							message: "Lists page on the server with ListPage from @/components/list (ADR 0008).",
						},
						{
							name: "@/components/pagination",
							message: "Use ListPage, which renders ListPagination (ADR 0008).",
						},
					],
				},
			],
		},
	},
]
