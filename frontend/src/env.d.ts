/// <reference types="vite/client" />

/** DEV_LOGIN from the root .env, baked in at build time (see vite.config.ts). */
declare const __DEV_LOGIN__: boolean;

interface ImportMetaEnv {
  /** The tournament's links on the landing page; each button hides while its link is unset. */
  readonly VITE_OSU_URL?: string;
  readonly VITE_DISCORD_URL?: string;
  readonly VITE_TWITCH_URL?: string;
}
