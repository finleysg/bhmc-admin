import Link from "@tiptap/extension-link"
import { TableKit } from "@tiptap/extension-table"
import StarterKit from "@tiptap/starter-kit"
import { Markdown } from "tiptap-markdown"

/**
 * The editor's schema. Every markdown construct stored in page content and policies needs a node
 * here, or loading it into the editor drops it: the course pages hold GFM tables.
 */
export const contentExtensions = [
	StarterKit,
	TableKit,
	Markdown,
	Link.configure({
		openOnClick: false,
		HTMLAttributes: {
			class: "text-primary underline",
		},
	}),
]
