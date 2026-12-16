export const dynamic = "force-dynamic"

import { ContactMessageForm } from "./components/contact-message-form"

/** Read at request time, so the site key is set on the server, not baked into the build. */
export default function ContactMessagePage() {
	return <ContactMessageForm turnstileSiteKey={process.env.TURNSTILE_SITE_KEY ?? ""} />
}
