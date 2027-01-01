// This gateway accepts only a dedicated server token and a fixed private bucket.
// Deploy with JWT verification off. The token digest is supplied at deployment.
const expected = Deno.env.get("EVIDENT_TOKEN_DIGEST") ?? "DEPLOY_TOKEN_DIGEST"
const bucket = "evident-private"
const allowedKey = /^(evidence|models|backups)\/[A-Za-z0-9_.\/-]+$/

function validKey(key: unknown): key is string {
  return typeof key === "string" && allowedKey.test(key) &&
    key.split("/").every(part => part && part !== "." && part !== "..")
}

Deno.serve(async request => {
  const token = request.headers.get("x-evident-token") ?? ""
  if (!/^edge_[0-9a-f]{64}$/.test(token)) return new Response(null, { status: 401 })
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("")
  if (digest !== expected) return new Response(null, { status: 403 })

  const path = new URL(request.url).pathname.split("/evident-storage/")[1] ?? ""
  const method = request.method
  const headers = new Headers()
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (!serviceKey) return new Response(null, { status: 503 })
  headers.set("apikey", serviceKey)
  headers.set("Authorization", "Bearer " + serviceKey)
  let body: BodyInit | null = null
  if (method === "DELETE" && path === "object/" + bucket) {
    const payload = await request.json().catch(() => null)
    if (!Array.isArray(payload?.prefixes) || payload.prefixes.length !== 1 || !validKey(payload.prefixes[0])) {
      return new Response(null, { status: 400 })
    }
    body = JSON.stringify({ prefixes: payload.prefixes })
    headers.set("Content-Type", "application/json")
  } else if (method === "POST" && path.startsWith("object/" + bucket + "/") &&
             validKey(path.slice(("object/" + bucket + "/").length))) {
    headers.set("Content-Type", "application/octet-stream")
    headers.set("x-upsert", request.headers.get("x-upsert") === "true" ? "true" : "false")
    body = request.body
  } else if (method !== "GET" || (path !== "bucket/" + bucket &&
             !(path.startsWith("object/authenticated/" + bucket + "/") &&
               validKey(path.slice(("object/authenticated/" + bucket + "/").length))))) {
    return new Response(null, { status: 404 })
  }

  const upstream = await fetch(Deno.env.get("SUPABASE_URL") + "/storage/v1/" + path,
    { method, headers, body, redirect: "error" })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream", "Cache-Control": "no-store" },
  })
})
