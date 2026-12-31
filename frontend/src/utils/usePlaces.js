import { useEffect, useState } from 'react';

/** Every place already in use, busiest first. Suggestions only, so a failure is silent. */
export function usePlaces() {
  const [places, setPlaces] = useState([]);
  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const res = await fetch('/api/copies/places');
        const data = res.ok ? await res.json() : [];
        if (!stale && Array.isArray(data)) setPlaces(data.map((p) => p.place));
      } catch {
        // Typing still works without suggestions
      }
    })();
    return () => { stale = true; };
  }, []);
  return places;
}
