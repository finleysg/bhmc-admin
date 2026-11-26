function escape(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;")
}

function page(title: string, body: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
	body { font-family: system-ui, sans-serif; background: #f4f5f2; color: #1d2a1f; margin: 0; }
	main { max-width: 22rem; margin: 3rem auto; padding: 1.5rem; background: #fff; border-radius: 0.5rem; box-shadow: 0 1px 3px rgb(0 0 0 / 0.15); }
	h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
	p { line-height: 1.4; }
	label { display: block; margin-top: 1rem; font-weight: 600; }
	input { box-sizing: border-box; width: 100%; padding: 0.6rem; margin-top: 0.25rem; font-size: 1rem; border: 1px solid #b7bfb5; border-radius: 0.375rem; }
	button { width: 100%; margin-top: 1.5rem; padding: 0.7rem; font-size: 1rem; font-weight: 600; color: #fff; background: #2f6b3a; border: 0; border-radius: 0.375rem; }
	.error { color: #a32020; background: #fbeaea; padding: 0.6rem; border-radius: 0.375rem; }
	.muted { color: #5b665c; font-size: 0.875rem; }
</style>
</head>
<body><main>${body}</main></body>
</html>`
}

/** The sign-in form for connecting an assistant (MCP client) to the admin API. */
export function signInPage(options: {
	clientName: string
	signedRequest: string
	email?: string
	error?: string
}): string {
	const app = options.clientName || "An assistant"
	return page(
		"Connect to BHMC",
		`<h1>Connect to BHMC</h1>
<p><strong>${escape(app)}</strong> is asking to act on your behalf in the BHMC admin, with your admin roles. Its changes are recorded in the audit history.</p>
${options.error ? `<p class="error" role="alert">${escape(options.error)}</p>` : ""}
<form method="post" action="/oauth/authorize">
	<input type="hidden" name="request" value="${escape(options.signedRequest)}">
	<label for="email">Email</label>
	<input id="email" name="email" type="email" autocomplete="username" required value="${escape(options.email ?? "")}">
	<label for="password">Password</label>
	<input id="password" name="password" type="password" autocomplete="current-password" required>
	<button type="submit">Sign in and connect</button>
</form>
<p class="muted">Use your bhmc.org email and password.</p>`,
	)
}

/** A problem with the authorize request that can't be sent back to the app. */
export function errorPage(message: string): string {
	return page(
		"Can't connect",
		`<h1>Can't connect</h1><p class="error" role="alert">${escape(message)}</p>`,
	)
}
