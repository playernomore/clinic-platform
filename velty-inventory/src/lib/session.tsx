import { createContext, useContext } from "react";

import type { Session } from "./api";

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside a signed-in store");
  return s;
}

export function canManageStock(role: string): boolean {
  return role === "owner" || role === "pharmacist";
}
