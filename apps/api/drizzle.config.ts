import { defineConfig } from "drizzle-kit"

// Used only to write migrations. `src/database/migrate.ts` applies them.
export default defineConfig({
	dialect: "mysql",
	schema: "./src/database/schema/*.schema.ts",
	out: "./drizzle",
})
