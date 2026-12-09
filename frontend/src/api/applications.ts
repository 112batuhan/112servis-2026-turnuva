import { del, get, post } from "./client";
import type { AdminApplication, MyApplications, OwnApplication, Role } from "./types";

/** The roles the caller can apply for, and their applications. */
export const fetchMyApplications = () => get<MyApplications>("/api/applications/mine");

export const applyForRole = (role: Role, message: string) =>
  post<OwnApplication>("/api/applications", { role, message });

/** Takes back a pending application. */
export const withdrawApplication = (id: string) => del(`/api/applications/${id}`);

/** Host-only: every application, the pending ones first. */
export const fetchApplications = () => get<AdminApplication[]>("/api/applications");

/** Host-only: gives the applicant the role. */
export const acceptApplication = (id: string) => post<void>(`/api/applications/${id}/accept`);

/** Host-only. */
export const rejectApplication = (id: string) => post<void>(`/api/applications/${id}/reject`);
