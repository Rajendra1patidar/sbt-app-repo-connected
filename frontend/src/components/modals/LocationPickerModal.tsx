import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { MAPBOX_TOKEN, loadMapbox, reverseGeocode, suggestPlaces, SERVICE_REGION_CENTER, SERVICE_REGION_BBOX, SERVICE_REGION_DEFAULT_ZOOM } from "../../lib/mapbox";
import { Group, GroupRow, PrimaryButton, SearchField, Sheet, TextButton } from "../ui/kit";

/* ---- Pick a location on the map ----
 * A tall sheet over the form that asked for it (so one layer higher than a normal sheet). A phone only starts
 * a swipe-down from the sheet's top edge or title, never from the body, so dragging the map is safe. */
export function LocationPickerModal({ initialAddress, initialLat, initialLng, onClose, onPick }: any) {
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const [address, setAddress] = useState(initialAddress || "");
  const [query, setQuery] = useState(initialAddress || "");
  const [suggestions, setSuggestions] = useState<Array<{ lat: number; lng: number; place_name: string }>>([]);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    initialLat && initialLng ? { lat: Number(initialLat), lng: Number(initialLng) } : null
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorDetail, setErrorDetail] = useState("");

  useEffect(() => {
    let cancelled = false;

    const updateFromLatLng = async (lat: number, lng: number) => {
      setCoords({ lat, lng });
      const placeName = await reverseGeocode(lat, lng);
      if (!cancelled && placeName) {
        setAddress(placeName);
        setQuery(placeName);
      }
    };

    loadMapbox()
      .then((mapboxgl) => {
        if (cancelled || !mapDivRef.current) return;
        try {
          const start = coords || { lat: SERVICE_REGION_CENTER[1], lng: SERVICE_REGION_CENTER[0] }; // Sarangpur, on the Rajgarh/Shajapur border
          // Customers are only ever expected in Rajgarh/Shajapur — capping how far this
          // can be panned (with a comfortable margin) keeps someone from dragging a new
          // pin to the wrong city entirely if a search match is off. But if we're editing
          // a location that was already saved outside that box (an old entry, a one-off
          // customer just across the district line, etc.), the cap must stretch to include
          // it — otherwise the map would clamp away from the actual pin and there'd be no
          // way to see or correct it.
          const bounds = [
            Math.min(SERVICE_REGION_BBOX[0] - 0.4, start.lng - 0.1),
            Math.min(SERVICE_REGION_BBOX[1] - 0.4, start.lat - 0.1),
            Math.max(SERVICE_REGION_BBOX[2] + 0.4, start.lng + 0.1),
            Math.max(SERVICE_REGION_BBOX[3] + 0.4, start.lat + 0.1),
          ];
          const map = new mapboxgl.Map({
            container: mapDivRef.current,
            style: "mapbox://styles/mapbox/streets-v12",
            center: [start.lng, start.lat],
            zoom: coords ? 15 : SERVICE_REGION_DEFAULT_ZOOM,
            maxBounds: [
              [bounds[0], bounds[1]],
              [bounds[2], bounds[3]],
            ],
          });
          const marker = new mapboxgl.Marker({ draggable: true }).setLngLat([start.lng, start.lat]).addTo(map);
          mapRef.current = map;
          markerRef.current = marker;

          // Guard against the container being measured before the modal's
          // layout/animation has fully settled, which can leave Mapbox with
          // a 0-size canvas and no visible tiles or pin.
          map.once("load", () => map.resize());
          requestAnimationFrame(() => map.resize());
          setTimeout(() => map.resize(), 250);

          // Style/tile requests fail asynchronously over the network and do
          // NOT throw — Mapbox only reports them via this event. Without
          // this listener a bad token/restriction just leaves a blank map
          // with no visible error at all.
          map.on("error", (e: any) => {
            if (cancelled) return;
            const msg = e?.error?.message || "Unknown map error";
            console.error("Mapbox error:", msg);
            setErrorDetail(msg);
            setStatus("error");
          });

          marker.on("dragend", () => {
            const pos = marker.getLngLat();
            updateFromLatLng(pos.lat, pos.lng);
          });
          map.on("click", (e: any) => {
            marker.setLngLat(e.lngLat);
            updateFromLatLng(e.lngLat.lat, e.lngLat.lng);
          });

          if (!cancelled) setStatus("ready");
        } catch (e) {
          if (!cancelled) setStatus("error");
        }
      })
      .catch(() => { if (!cancelled) setStatus("error"); });

    return () => {
      cancelled = true;
      mapRef.current?.remove?.();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!query.trim() || query === address) { setSuggestions([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      const results = await suggestPlaces(query);
      if (!cancelled) setSuggestions(results);
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const pickSuggestion = (s: { lat: number; lng: number; place_name: string }) => {
    setCoords({ lat: s.lat, lng: s.lng });
    setAddress(s.place_name);
    setQuery(s.place_name);
    setSuggestions([]);
    if (mapRef.current && markerRef.current) {
      mapRef.current.flyTo({ center: [s.lng, s.lat], zoom: 15 });
      markerRef.current.setLngLat([s.lng, s.lat]);
    }
  };

  return (
    <Sheet
      onClose={onClose} z={70} title="Pick location" tall
      trailing={<TextButton tone="quiet" onClick={onClose} className="-mr-1 shrink-0 px-1">Cancel</TextButton>}
      footer={<PrimaryButton disabled={!coords} onClick={() => coords && onPick({ address, lat: coords.lat, lng: coords.lng })}>Use this location</PrimaryButton>}
    >
      {status === "error" ? (
        <div role="alert" className="rounded-control bg-warn-50 px-4 py-3 text-[15px] text-warn-700">
          {!MAPBOX_TOKEN
            ? "No Mapbox access token is configured. Add VITE_MAPBOX_TOKEN to your environment variables (Netlify site settings) to enable the map picker."
            : errorDetail || "Couldn't load the map. Check your Mapbox token."}
        </div>
      ) : (
        <>
          <SearchField className="!h-11" value={query} onChange={setQuery} placeholder="Search for an address or place" ariaLabel="Search for an address or place" />
          {suggestions.length > 0 && (
            <Group className="mt-2">
              {suggestions.map((s, i) => (
                <GroupRow key={i} onClick={() => pickSuggestion(s)} className="min-h-[48px] py-2">
                  <span className="text-[15px] text-ink">{s.place_name}</span>
                </GroupRow>
              ))}
            </Group>
          )}
          <div className="relative mt-3 w-full rounded-group bg-paper" style={{ height: 320 }}>
            <div
              ref={mapDivRef}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", borderRadius: 12, overflow: "hidden" }}
            />
            {status === "loading" && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[15px] text-mute">
                <Loader2 size={16} className="animate-spin" /> Loading map…
              </div>
            )}
          </div>
          <p className="mt-2 text-caption text-mute">Tap the map or drag the pin to fine-tune the exact spot.</p>
        </>
      )}

      {address && <div className="mt-3 rounded-control bg-paper px-3 py-3 text-[15px] text-ink">{address}</div>}
      <div className="h-3" />
    </Sheet>
  );
}
