import { env } from "cloudflare:workers"
import { Redacted } from "effect"
import { makeWorker } from "@/runtime"

// Without it every query fails; say so in the logs rather than as a sign-in problem.
if (!env.SUPABASE_PUBLISHABLE_KEY) console.error("SUPABASE_PUBLISHABLE_KEY is not set: run `wrangler secret put SUPABASE_PUBLISHABLE_KEY`.")

export default makeWorker({
  project: { url: new URL(env.SUPABASE_URL), publishableKey: Redacted.make(env.SUPABASE_PUBLISHABLE_KEY) },
  publicUrl: new URL(env.PUBLIC_URL),
}) satisfies ExportedHandler<Env>
