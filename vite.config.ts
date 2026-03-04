import { useState, useCallback } from "react";
import type { SavedLocation } from "../types";

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    country?: string;
    state?: string;
  };
}

interface SearchResult {
  id: string;
  name: string;
  lat: number;
  lon: number;
  display: string;
}

export function useCitySearch() {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  const search = useCallback(async (query: string) => {
    if (query.length < 2) { setResults([]); return; }
    setSearching(true);
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}`
        + `&format=json&limit=6&addressdetails=1`;
      const res = await fetch(url, {
        headers: { "Accept-Language": "en" }
      });
      const data = await res.json() as NominatimResult[];
      setResults(data.map(r => {
        const city  = r.address?.city ?? r.address?.town ?? r.address?.village ?? "";
        const state = r.address?.state ?? "";
        const cntry = r.address?.country ?? "";
        const name  = city || r.display_name.split(",")[0];
        return {
          id:      `nominatim-${r.place_id}`,
          name,
          lat:     parseFloat(r.lat),
          lon:     parseFloat(r.lon),
          display: [city, state, cntry].filter(Boolean).join(", ") || r.display_name,
        };
      }));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, []);

  function toSavedLocation(r: SearchResult): SavedLocation {
    return { id: r.id, name: r.name, lat: r.lat, lon: r.lon };
  }

  return { results, searching, search, toSavedLocation };
}
