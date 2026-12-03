import { env } from "cloudflare:workers"
import { Redacted } from "effect"
import { makeWorker } from "@/runtime"

export default makeWorker({
  project: { url: new URL(env.SUPABASE_URL), publishableKey: Redacted.make(env.SUPABASE_PUBLISHABLE_KEY) },
  publicUrl: new URL(env.PUBLIC_URL),
}) satisfies ExportedHandler<Env>
