import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";

/**
 * This chat's own switches (ask first, Learn), for the ⋯ in a phone's header: the header has room there for the chat's name
 * or for them. App gives the rows, PhoneWorkMenu draws them.
 */
const PhoneChatRows = createContext<ReactNode>(null);
export const PhoneChatProvider = PhoneChatRows.Provider;
export const usePhoneChatRows = () => useContext(PhoneChatRows);

/* Whether the ⋯ is in the header: until it is, the switches stay in the header themselves. */
let shown = 0;
const told = new Set<() => void>();
const count = (by: number) => { shown += by; told.forEach((tell) => tell()); };
const subscribe = (tell: () => void) => { told.add(tell); return () => { told.delete(tell); }; };
export const useMoreShown = (): boolean => useSyncExternalStore(subscribe, () => shown > 0, () => false);
/** Said by the ⋯ itself while it is there. */
export const useSayMoreShown = () => useEffect(() => { count(1); return () => count(-1); }, []);
