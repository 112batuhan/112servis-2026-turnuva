import { useState, type CSSProperties, type ReactNode } from "react";
import type { MapOrigin as MapOriginKind, PublicPoolMap } from "../api/types";
import { formatLength } from "../lib/format";
import { usePlayer } from "../player/PlayerContext";
import { Icon } from "./Icon";
import "./MapCapsule.css";

interface Props {
  map: PublicPoolMap;
  /** The slot's label ("HR1"), on the tab over the cover. */
  label: string;
  /** The category's colour, for the label, the star pill and the mods. */
  color: string;
  /** An FM map, where players may take HR: adds its HR stats. */
  showHr?: boolean;
  /** pool: the whole map with its stats, links and note; head: the cover and title only, as the
   *  statistics' rows lead with it. */
  variant?: "pool" | "head";
  /** Anything to put after the title block (the statistics' figures). */
  children?: ReactNode;
}

const decimal = (n: number, digits = 2) =>
  n.toLocaleString("tr-TR", { maximumFractionDigits: digits });

/**
 * A pool map as the designs draw it: the cover in a pill frame with its slot on a tab above and its
 * star rating on a pill below, the title on a navy capsule running out from under it (artist,
 * title, difficulty), then its mods and stats, the preview, its id and download, its BPM, length and
 * mapper, and the public note.
 */
export function MapCapsule({ map, label, color, showHr, variant = "pool", children }: Props) {
  const style = { "--map-color": color } as CSSProperties;
  const mods = map.mods.trim().toUpperCase();

  return (
    <article className={`map-capsule is-${variant}`} style={style}>
      <div className="map-capsule-cover">
        {map.cover_url ? (
          <img src={map.cover_url} alt="" loading="lazy" />
        ) : (
          <span className="map-capsule-cover-empty" />
        )}
        <span className="pill pill-sm map-capsule-label">{label}</span>
        <MapOrigin origin={map.origin} className="map-capsule-origin" />
        <span className="pill map-capsule-stars" title="Yıldız">
          <Icon name="snowflake" size={18} />
          <span className="num">{decimal(map.star_rating)}</span>
        </span>
      </div>
      <a
        className="map-capsule-title"
        href={`https://osu.ppy.sh/beatmaps/${map.beatmap_id}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span className="map-capsule-artist">{map.artist}</span>
        <span className="map-capsule-name">{map.title}</span>
        <span className="map-capsule-version">[{map.version}]</span>
      </a>

      {variant === "pool" && (
        <>
          <div className="map-capsule-details">
            <div className="map-capsule-line">
              <span className="pill pill-sm map-capsule-mods">{mods ? `+${mods}` : "NM"}</span>
              <span className="map-capsule-stats num">
                <span>CS:{decimal(map.cs)}</span>
                <span>AR:{decimal(map.ar)}</span>
                <span>OD:{decimal(map.od)}</span>
              </span>
            </div>
            {showHr && map.hr_cs !== null && map.hr_ar !== null && map.hr_od !== null && (
              <div className="map-capsule-line is-hr" title="HR ile">
                <span className="pill pill-sm pill-navy">HR</span>
                <span className="map-capsule-stats num">
                  {map.hr_star_rating !== null && (
                    <span className="map-capsule-hr-sr">
                      <Icon name="snowflake" size={12} />
                      {decimal(map.hr_star_rating)}
                    </span>
                  )}
                  <span>CS:{decimal(map.hr_cs)}</span>
                  <span>AR:{decimal(map.hr_ar)}</span>
                  <span>OD:{decimal(map.hr_od)}</span>
                </span>
              </div>
            )}
            <div className="map-capsule-line">
              <PreviewButton map={map} />
              <CopyId id={map.beatmap_id} />
              <a
                className="map-capsule-icon"
                href={`https://beatconnect.io/b/${map.beatmapset_id}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Beatmap'i Beatconnect'ten indir"
                title="Beatmap'i indir (Beatconnect)"
              >
                <Icon name="download" size={22} />
              </a>
            </div>
            <div className="map-capsule-line">
              <span className="map-capsule-fact" title="BPM">
                <Icon name="bpm" size={20} />
                <span className="num">{decimal(map.bpm, 0)}</span>
              </span>
              <span className="map-capsule-fact" title="Uzunluk">
                <Icon name="length" size={20} />
                <span className="num">{formatLength(map.total_length)}</span>
              </span>
              {map.creator && (
                <span className="pill pill-navy map-capsule-mapper" title="Mapper">
                  {map.creator}
                </span>
              )}
            </div>
          </div>
          {map.public_notes && (
            <div className="map-capsule-note">
              <span className="map-capsule-note-label">Not</span>
              <p>{map.public_notes}</p>
            </div>
          )}
        </>
      )}
      {children}
    </article>
  );
}

function PreviewButton({ map }: { map: PublicPoolMap }) {
  const { track, toggle } = usePlayer();
  const playing = track?.beatmapsetId === map.beatmapset_id;
  return (
    <button
      type="button"
      className={playing ? "map-capsule-icon is-playing" : "map-capsule-icon"}
      aria-label={playing ? "Önizlemeyi durdur" : "Önizlemeyi oynat"}
      title={playing ? "Önizlemeyi durdur" : "Önizlemeyi oynat"}
      onClick={() =>
        toggle({
          beatmapsetId: map.beatmapset_id,
          title: `${map.artist} — ${map.title}`,
          subtitle: `[${map.version}]`,
        })
      }
    >
      <Icon name={playing ? "stop" : "play"} size={22} />
    </button>
  );
}

/** The beatmap's id on a light pill; a click copies it. */
function CopyId({ id }: { id: number }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable (insecure context / permissions)
    }
  }
  return (
    <button
      type="button"
      className="pill pill-sm map-capsule-id"
      onClick={copy}
      title="Beatmap id'sini kopyala"
      aria-label={`Beatmap id'sini kopyala: ${id}`}
    >
      <span className="num" aria-live="polite">
        {copied ? "Kopyalandı" : id}
      </span>
    </button>
  );
}

/** The map's tag, as the designs set it beside the cover: CUSTOM (mapped for the tournament) or
 *  ORIGINAL (an original song made for it). A map from the osu! catalogue as it is has none. */
export function MapOrigin({
  origin,
  className,
}: {
  origin: MapOriginKind | null;
  className?: string;
}) {
  if (!origin) return null;
  const custom = origin === "custom";
  return (
    <span
      className={["pill pill-sm map-origin-tag", `is-${origin}`, className]
        .filter(Boolean)
        .join(" ")}
      title={custom ? "Turnuva için yapılmış map" : "Turnuva için yapılmış özgün şarkı"}
    >
      {custom ? "CUSTOM" : "ORIGINAL"}
    </span>
  );
}
