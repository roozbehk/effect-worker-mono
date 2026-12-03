import { env } from "cloudflare:workers"
import { makeWorker } from "./runtime"

// Production reaches the API over the `API` service binding; local dev over API_URL.
const binding = (env as Partial<Env>).API

export default makeWorker({
  api: {
    baseUrl: new URL(env.API_URL),
    fetch: binding ? Object.assign(binding.fetch.bind(binding), { preconnect: globalThis.fetch.preconnect }) : undefined,
  },
  supabaseUrl: new URL(env.SUPABASE_URL),
  publicUrl: new URL(env.PUBLIC_URL),
}) satisfies ExportedHandler<Env>
