/** Ask the server for something. Throws its own words when it says no. */
export async function api(url, { method = 'GET', body, fallback = 'Something went wrong. Please try again.' } = {}) {
  const res = await fetch(url, {
    method,
    ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
}
