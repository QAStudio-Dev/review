/** Call the parent read-only file broker. Never send a GitHub token. */
export async function callBroker(name, args) {
  const url = process.env.QA_REVIEW_BROKER_URL;
  const token = process.env.QA_REVIEW_BROKER_TOKEN;
  if (!url || !token) throw new Error("File broker is not configured.");
  const res = await fetch(`${url.replace(/\/$/, "")}/tool`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name, arguments: args ?? {} }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) // pragma: allowlist secret
    return String(body.error || `File broker returned HTTP ${res.status}.`);
  return String(body.text ?? "");
}
