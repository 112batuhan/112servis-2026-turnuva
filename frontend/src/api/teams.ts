import { del, get, patch, post, put, putFile } from "./client";
import type {
  AdminTeamPlayer,
  BadgeCheck,
  MyReschedules,
  PlayerResult,
  RankRefresh,
  TeamList,
  TeamStatus,
} from "./types";

export const searchPlayers = (q: string) =>
  get<PlayerResult[]>(`/api/players/search?q=${encodeURIComponent(q)}`);

export const fetchTeamStatus = () => get<TeamStatus>("/api/me/team");
export const sendInvite = (userId: string, teamName: string) =>
  post<void>("/api/invites", { user_id: userId, team_name: teamName });
export const acceptInvite = (inviteId: string) => post<void>(`/api/invites/${inviteId}/accept`);
/** Cancels a sent invite or declines a received one. */
export const deleteInvite = (inviteId: string) => del(`/api/invites/${inviteId}`);

export const renameMyTeam = (name: string) => patch<void>("/api/me/team", { name });
export const disbandMyTeam = () => del("/api/me/team");
export const uploadMyBanner = (file: File) => putFile("/api/me/team/banner", file);
export const removeMyBanner = () => del("/api/me/team/banner");

export const fetchMyReschedules = () => get<MyReschedules>("/api/me/reschedules");
export const proposeReschedule = (matchId: string, startsAt: string) =>
  post<void>("/api/reschedules", { match_id: matchId, starts_at: startsAt });
/** Moves the match to the proposed time and drops every other proposal for it. */
export const acceptReschedule = (proposalId: string) =>
  post<void>(`/api/reschedules/${proposalId}/accept`);
/** Cancels the team's own proposal or declines the opponent's. */
export const deleteReschedule = (proposalId: string) => del(`/api/reschedules/${proposalId}`);

export const fetchPublicTeams = () => get<TeamList>("/api/public/teams");

// Host-only.
export const fetchTeams = () => get<TeamList<AdminTeamPlayer>>("/api/teams");
export const renameTeam = (teamId: string, name: string) =>
  patch<void>(`/api/teams/${teamId}`, { name });
export const disbandTeam = (teamId: string) => del(`/api/teams/${teamId}`);
export const removeTeamBanner = (teamId: string) => del(`/api/teams/${teamId}/banner`);
/** Refreshes every team member's rank from osu! now instead of waiting for the daily run. */
export const refreshRanks = () => post<RankRefresh>("/api/ranks/refresh");
/** How the badge check is going, and how fresh every team member's badge count is. */
export const fetchBadgeCheck = () => get<BadgeCheck>("/api/ranks/badges");
/** Starts reading every team member's own osu! profile, one at a time, for their badges. */
export const startBadgeCheck = () => post<BadgeCheck>("/api/ranks/badges");
export const setTeamsFrozen = (frozen: boolean) =>
  put<void>("/api/settings/teams-frozen", { frozen });
