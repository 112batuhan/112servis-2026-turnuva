import type { ReactNode, Ref } from "react";
import "./SectionHead.css";

interface Props {
  title: ReactNode;
  /** page: the page's own h1; section: an h2 of the same size; sub: a smaller h2 led by the ornament. */
  level?: "page" | "section" | "sub";
  id?: string;
  /** Beside the title, before the rule ("Maçlar · Liste ———"). */
  lead?: ReactNode;
  /** Under the rule, from where it starts (stage pills, a line of facts). */
  below?: ReactNode;
  /** Tucked just under the start of the rule's line, as the designs set a stage's "Bo9". */
  underRule?: ReactNode;
  /** At the rule's right end, under the ornament's line (a page's own buttons). */
  aside?: ReactNode;
  className?: string;
  /** The title, made a focus target (a page's "back to top" takes the keyboard's focus to it). */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * A title as the designs open every page and section: the italic frost title, a dot, a long frost
 * rule with round ends, a dot and the snowflake ornament. A sub-section leads with the ornament
 * instead, on a thinner rule.
 */
export function SectionHead({
  title,
  level = "section",
  id,
  lead,
  below,
  underRule,
  aside,
  className,
  titleRef,
}: Props) {
  const Heading = level === "page" ? "h1" : "h2";
  return (
    <header className={["section-head", `is-${level}`, className].filter(Boolean).join(" ")}>
      {level === "sub" && <span className="section-head-ornament" aria-hidden="true" />}
      <Heading
        ref={titleRef}
        id={id}
        className="section-head-title"
        tabIndex={titleRef ? -1 : undefined}
      >
        {title}
      </Heading>
      {lead && <div className="section-head-lead">{lead}</div>}
      <span className="section-head-rule" aria-hidden="true" />
      {underRule && <div className="section-head-under">{underRule}</div>}
      {level !== "sub" && <span className="section-head-ornament" aria-hidden="true" />}
      {(below || aside) && (
        <div className="section-head-below">
          {below}
          {aside && <div className="section-head-aside">{aside}</div>}
        </div>
      )}
    </header>
  );
}
