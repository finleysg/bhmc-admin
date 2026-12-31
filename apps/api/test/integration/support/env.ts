import { workerUrl } from "./urls"

// Runs before each test file, before any app module is imported.

// Nest's ConfigModule fills in unset variables from .env in the working directory, and a checkout's
// apps/api/.env may hold live settings. There is no .env here.
process.chdir(__dirname)

process.env.DATABASE_URL = workerUrl(process.env.JEST_WORKER_ID!)
process.env.NODE_ENV = "test"
process.env.MAIL_FROM = "test@example.com"
process.env.ADMIN_NOTIFICATION_EMAIL = "admin@example.com"
process.env.MAIL_HOST = "localhost"
process.env.MAIL_PORT = "1025"
process.env.MAILGUN_API_KEY = "fake_api_key"
process.env.MAILGUN_SENDER_DOMAIN = "test.example.com"
process.env.WEBSITE_URL = "https://test.example.com"
process.env.STRIPE_SECRET_KEY = "sk_test_fake"
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake"
process.env.GOLF_GENIUS_API_KEY = "fake_api_key"
process.env.PUBLIC_API_URL = "https://api.test"
process.env.ADMIN_URL = "https://admin.test"
process.env.OAUTH_SECRET = "integration-oauth-secret"
delete process.env.POSTHOG_KEY
