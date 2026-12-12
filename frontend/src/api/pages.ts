import { get, put } from "./client";
import type { PublicPage } from "./types";

export const fetchOpenPages = () => get<PublicPage[]>("/api/public/pages");
/** Host-only. Answers with the open pages after the change. */
export const setPageOpen = (page: PublicPage, open: boolean) =>
  put<PublicPage[]>("/api/settings/pages", { page, open });
