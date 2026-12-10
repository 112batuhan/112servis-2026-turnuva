import { useCallback, useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { errorMessage } from "../../api/client";
import { fetchPublicStage, fetchPublicStages } from "../../api/mappool";
import type { Category, PublicStage, PublicStageDetail } from "../../api/types";
import { ErrorAlert } from "../../components/ErrorAlert";
import { Icon } from "../../components/Icon";
import { MapCapsule } from "../../components/MapCapsule";
import { SectionHead } from "../../components/SectionHead";
import { showsHrStats, slotLabel } from "../../lib/category";
import { useStoredSet } from "../../lib/useExpandedSet";
import { createStageCache, useStageCache } from "../../lib/useStageCache";
import { useLiveBracket } from "../../live/LiveContext";
import { usePageTitle } from "../../lib/usePageTitle";
import "./PublicPoolPage.css";

/** Every published pool as last read: a stage opened again shows at once while it's read again. */
const poolCache = createStageCache(fetchPublicStage);

export function PublicPoolPage() {
  usePageTitle("Mappool");
  // The published stages (only they have a pool to show), each with where the tournament is: its
  // state on the track and how many of its matches are played and being played.
  const [stages, setStages] = useState<PublicStage[] | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // Every category starts open: the maps are what visitors come for. Only the ones they close are remembered.
  const { has: isCollapsed, toggle } = useStoredSet("public-pool-collapsed");

  // The open stage lives in the URL (?stage=…) so links to a stage can be shared.
  const requested = searchParams.get("stage");
  const selectedId = stages?.some((s) => s.id === requested) ? requested : fallback;

  const currentId = stages?.find((s) => s.state === "current")?.id ?? null;
  const live = useMemo(
    () => new Map(stages?.filter((s) => s.live > 0).map((s) => [s.id, s.live])),
    [stages],
  );

  // A failed refresh keeps the stages shown; only the first reading reports.
  const loadStages = useCallback((initial: boolean) => {
    fetchPublicStages()
      .then((all) => setStages(all.filter((s) => s.published)))
      .catch((e) => initial && setError(errorMessage(e)));
  }, []);

  useEffect(() => loadStages(true), [loadStages]);

  // A room opening, a match ending or the bracket moving on can change which stage is lit.
  useLiveBracket(
    () => {},
    () => loadStages(false),
  );

  // Without a stage in the URL, open the one the tournament is in, else one being played, else the
  // latest with scores. It's chosen once, so the page doesn't jump while it's being read.
  useEffect(() => {
    if (!stages || stages.length === 0 || fallback) return;
    const playing = stages.find((s) => s.live > 0);
    const played = [...stages].reverse().find((s) => s.played > 0);
    setFallback((stages.find((s) => s.state === "current") ?? playing ?? played ?? stages[0]).id);
  }, [stages, fallback]);

  // The last pool shown stays until the selected one is in, dimmed if that takes a moment.
  const pool = useStageCache(poolCache, selectedId);
  const detail = pool.data;
  const shownError = error ?? pool.error;

  return (
    <div className="page pool-page">
      <SectionHead
        level="page"
        title="Mappool"
        lead={
          // Shown even for one stage: the title no longer names it.
          stages &&
          stages.length > 0 && (
            <nav className="stage-pills" aria-label="Stage">
              {stages.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={s.id === selectedId ? "pill pill-sm pill-current" : "pill pill-sm"}
                  aria-pressed={s.id === selectedId}
                  onClick={() => setSearchParams({ stage: s.id })}
                  onMouseEnter={() => poolCache.prefetch(s.id)}
                  onFocus={() => poolCache.prefetch(s.id)}
                  title={
                    s.id === currentId
                      ? "Turnuva bu stage'de"
                      : live.get(s.id)
                        ? `${live.get(s.id)} maç oynanıyor`
                        : undefined
                  }
                >
                  {s.name}
                </button>
              ))}
            </nav>
          )
        }
        underRule={
          detail?.best_of && (
            <span className="pool-page-bo">
              Bo<span className="pool-page-bo-count">{detail.best_of}</span>
            </span>
          )
        }
        aside={
          detail?.pack_url && (
            <a
              className="pill pill-lg pill-current"
              href={detail.pack_url}
              target="_blank"
              rel="noopener noreferrer"
              title={`${detail.name} beatmap pack'ini indir`}
            >
              Map Pack
            </a>
          )
        }
      />
      <ErrorAlert
        message={shownError}
        onDismiss={() => {
          setError(null);
          pool.clearError();
        }}
      />

      {stages === null && !shownError && <p className="status">Yükleniyor…</p>}
      {stages?.length === 0 && <p className="status">Henüz yayınlanmış bir stage yok.</p>}

      {detail && (
        <div
          className={pool.stale ? "pool-categories is-stale" : "pool-categories"}
          aria-busy={pool.stale}
        >
          {detail.categories.length === 0 && (
            <p className="status">Bu stage'de henüz kategori yok.</p>
          )}
          {detail.categories.map((category) => (
            <PublicCategory
              key={category.id}
              category={category}
              detail={detail}
              expanded={!isCollapsed(category.id)}
              onToggle={() => toggle(category.id)}
            />
          ))}
        </div>
      )}
      {selectedId && !detail && !shownError && <p className="status">Yükleniyor…</p>}
    </div>
  );
}

interface PublicCategoryProps {
  category: Category;
  detail: PublicStageDetail;
  expanded: boolean;
  onToggle: () => void;
}

/** A category as the designs draw it: a pill of its colour ("5NM") that opens its maps. */
function PublicCategory({ category, detail, expanded, onToggle }: PublicCategoryProps) {
  const slots = detail.slots.filter((s) => s.category_id === category.id);
  const bodyId = useId();
  const style = { "--pill": category.color } as CSSProperties;

  return (
    <section className={expanded ? "pool-category is-open" : "pool-category"}>
      <button
        type="button"
        className="pool-category-toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="pill pill-clear pool-category-pill" style={style}>
          {slots.length > 1 && <span className="num">{slots.length}</span>}
          {category.abbreviation}
        </span>
        <span className="sr-only">{category.name}</span>
        <Icon name="caretDown" size={16} className="pool-category-caret" />
      </button>
      {expanded && (
        <div id={bodyId} className="pool-category-maps">
          {slots.length === 0 && <p className="pool-empty">Henüz map yok.</p>}
          {slots.map((slot, i) => {
            const map = detail.maps.find((m) => m.slot_id === slot.id);
            const label = slotLabel(category, i, slots.length);
            return map ? (
              <MapCapsule
                key={slot.id}
                map={map}
                label={label}
                color={category.color}
                showHr={showsHrStats(map, category.kind)}
              />
            ) : (
              <div key={slot.id} className="pool-slot-empty" style={style}>
                <span className="pill pill-sm pill-clear">{label}</span>
                Daha sonra açıklanacak
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
