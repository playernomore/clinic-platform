import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Booking, Room } from "./api";

/**
 * Rooms and the bookings that touch [from, to), kept live with Supabase
 * Realtime: any change to this property's rooms or bookings triggers a
 * (debounced) refetch, so the front desk and housekeeping see each other's
 * taps within a second. RLS limits both the queries and the change feed.
 */
export function useLiveProperty(supabase: SupabaseClient, propertyId: string, from: string, to: string) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchData = useCallback(async () => {
    const [roomsRes, bookingsRes] = await Promise.all([
      supabase.from("rooms").select("*").eq("property_id", propertyId).order("room_number"),
      supabase
        .from("bookings")
        .select("*")
        .eq("property_id", propertyId)
        .neq("status", "cancelled")
        .lt("check_in_date", to)
        .gt("check_out_date", from)
        .order("check_in_date"),
    ]);
    const failure = roomsRes.error ?? bookingsRes.error;
    return failure
      ? { error: failure.message }
      : { rooms: roomsRes.data as Room[], bookings: bookingsRes.data as Booking[] };
  }, [supabase, propertyId, from, to]);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchData>>) => {
    if ("error" in result) {
      setError(result.error ?? "Could not load data.");
      return;
    }
    setError(null);
    setRooms(result.rooms);
    setBookings(result.bookings);
    setLoaded(true);
  }, []);

  const load = useCallback(async () => apply(await fetchData()), [apply, fetchData]);

  useEffect(() => {
    fetchData().then(apply);
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void load(), 250);
    };
    const channel = supabase
      .channel(`property-${propertyId}-${from}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `property_id=eq.${propertyId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings", filter: `property_id=eq.${propertyId}` }, refresh)
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [supabase, propertyId, from, fetchData, apply, load]);

  return { rooms, bookings, loaded, error, reload: load };
}
