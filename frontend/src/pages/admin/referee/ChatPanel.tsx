import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { IconButton } from "../../../components/IconButton";
import { ChatRow } from "../../../components/match/ChatRow";
import { conversationKey, isChannel, useIrc } from "../../../irc/IrcContext";
import type { SlotTeam } from "../../../lib/bancho";
import type { ChatLine } from "../../../lib/roomChat";
import { useFollowLog } from "../../../lib/useFollowLog";
import type { RoomChatView } from "./useRefereeRoom";

interface Props {
  /** The match's rooms, oldest first, each with what its bot saved. */
  rooms: RoomChatView[];
  /** Players' team colours by normalizeName(username), to colour their names. */
  colors: Map<string, SlotTeam | null>;
  /** Shown above the tabs: the referee's Bancho login, or who's connected. */
  top?: ReactNode;
  /** False while the panel is behind another tab on a phone: lines stay unread until it's back. */
  visible?: boolean;
  /** Told the unread lines across every conversation, for the phone's tab bar. */
  onUnread?: (count: number) => void;
  /** Asks the referee's connection into the current room's channel (`enter`). */
  onEnter?: () => void;
}

/**
 * The match's chat, IRC style: a tab per room of the match, each what its bot saved and saves as it
 * comes (the same for everyone on the match, whether or not they're on Bancho), and the referee's
 * private conversations. What the referee types goes out from their own account: in a room, once
 * their connection is in its channel (the room's maker is from the start).
 */
export function ChatPanel({ rooms, colors, top, visible = true, onUnread, onEnter }: Props) {
  const irc = useIrc();
  const latest = rooms.length > 0 ? rooms[rooms.length - 1].channel : null;
  const [active, setActive] = useState<string | null>(latest);
  const [draft, setDraft] = useState("");
  // The last line seen in each conversation, for the unread counts.
  const [seen, setSeen] = useState<Record<string, number>>({});

  useEffect(() => setActive(latest), [latest]);

  const dmKeys = Object.keys(irc.conversations).sort((a, b) =>
    a === "banchobot" ? -1 : b === "banchobot" ? 1 : a.localeCompare(b),
  );

  // A closed tab falls back to the latest room.
  const keyOf = (name: string | null) => (name ? conversationKey(name) : null);
  const tabKeys = [...rooms.map((r) => conversationKey(r.channel)), ...dmKeys];
  const activeKey = tabKeys.includes(keyOf(active) ?? "") ? keyOf(active) : (tabKeys[0] ?? null);
  const activeRoom = rooms.find((r) => conversationKey(r.channel) === activeKey);
  const activeDm = activeRoom ? undefined : activeKey ? irc.conversations[activeKey] : undefined;
  const lines = activeRoom?.lines ?? activeDm?.lines ?? [];
  // Only lines that arrived while the page was open count as unread; what was loaded with it has
  // negative ids (see roomChat.ts).
  const lastId = lines.reduce((max, l) => Math.max(max, l.id), 0);

  // Viewing a conversation marks it read.
  useEffect(() => {
    if (visible && activeKey)
      setSeen((s) => (s[activeKey] === lastId ? s : { ...s, [activeKey]: lastId }));
  }, [visible, activeKey, lastId]);

  // Follows new lines unless the referee has scrolled up to read.
  const follow = useFollowLog(visible, `${activeKey}:${lines.length}`);

  const online = irc.status === "online";
  // A room takes what's typed once the referee's connection is in its channel; a private
  // conversation while online.
  const target = !online
    ? null
    : activeRoom
      ? activeRoom.joined
        ? activeRoom.channel
        : null
      : (activeDm?.name ?? null);
  const unread = (key: string, tabLines: ChatLine[]) =>
    tabLines.filter((l) => l.id > (seen[key] ?? 0)).length;
  const totalUnread =
    rooms.reduce((n, r) => n + unread(conversationKey(r.channel), r.lines), 0) +
    dmKeys.reduce((n, key) => n + unread(key, irc.conversations[key].lines), 0);
  useEffect(() => onUnread?.(totalUnread), [onUnread, totalUnread]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !online) return;
    const [command, ...rest] = text.split(" ");
    if (command.toLowerCase() === "/msg" || command.toLowerCase() === "/query") {
      if (!rest[0] || isChannel(rest[0])) return;
      if (rest.length > 1) irc.send(rest[0], rest.slice(1).join(" "));
      setActive(rest[0]);
    } else if (target) {
      irc.send(target, text);
    } else {
      return;
    }
    setDraft("");
    follow.toEnd();
  }

  const tab = (
    key: string,
    label: string,
    title: string,
    badge: number,
    onClose: (() => void) | null,
    name: string,
  ) => (
    <span key={key} className={`chat-tab ${key === activeKey ? "is-active" : ""}`}>
      <button
        type="button"
        role="tab"
        aria-selected={key === activeKey}
        className="chat-tab-button"
        title={title}
        onClick={() => setActive(name)}
      >
        {label}
        {badge > 0 && key !== activeKey && <span className="chat-tab-unread">{badge}</span>}
      </button>
      {onClose && (
        <IconButton
          icon="close"
          iconSize={12}
          className="chat-tab-close"
          label={`${title} sohbetini kapat`}
          onClick={onClose}
        />
      )}
    </span>
  );

  let placeholder: string;
  if (activeRoom) {
    placeholder = !activeRoom.current
      ? "Eski oda: kayıtlı sohbet, salt okunur"
      : !online
        ? "Yazmak için Bancho'ya bağlan"
        : !activeRoom.joined
          ? "Odanın kanalında değilsin"
          : `${activeRoom.channel}: mesaj veya !mp komutu`;
  } else {
    placeholder = !online ? "Bağlı değilsin" : target ? `${target}: mesaj` : "/msg kişi mesaj";
  }
  // The current room's channel, which the referee's connection isn't in: the way in.
  const canEnter =
    online && activeRoom?.current === true && !activeRoom.joined && onEnter !== undefined;

  return (
    <section className="chat-panel" aria-label="Bancho sohbeti">
      {top}
      <div className="chat-tabs" role="tablist">
        {tabKeys.length === 0 && <span className="chat-tabs-empty muted">Henüz sohbet yok</span>}
        {rooms.map((r, i) => {
          const key = conversationKey(r.channel);
          const label = rooms.length > 1 ? `${i + 1}. oda` : r.channel;
          return tab(key, label, r.channel, unread(key, r.lines), null, r.channel);
        })}
        {dmKeys.map((key) => {
          const c = irc.conversations[key];
          return tab(key, c.name, c.name, unread(key, c.lines), () => irc.close(c.name), c.name);
        })}
      </div>

      {activeRoom && !activeRoom.current && (
        <p className="chat-archive-note">
          {activeRoom.channel} · kayıtlı sohbet · {lines.length} mesaj
        </p>
      )}

      <div className="chat-log" ref={follow.ref} onScroll={follow.onScroll}>
        {lines.length === 0 && (
          <p className="chat-empty muted">
            {activeRoom
              ? "Bu odada henüz mesaj yok."
              : online
                ? "Mesaj yok."
                : "Özel mesajlar için Bancho'ya bağlan."}
          </p>
        )}
        {lines.map((line) => (
          <ChatRow key={line.id} line={line} me={irc.nick} colors={colors} />
        ))}
      </div>

      <form className="chat-input" onSubmit={submit}>
        <input
          className="input"
          aria-label={target ? `${target} sohbetine yaz` : "Mesaj"}
          placeholder={placeholder}
          disabled={!online || (activeRoom !== undefined && !target)}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        {canEnter ? (
          <button
            type="button"
            className="btn btn-primary"
            title="Bağlantın odanın kanalına girer; Bancho izin vermezse bot seni odanın hakemi yapar"
            onClick={onEnter}
          >
            Odaya gir
          </button>
        ) : (
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!draft.trim() || !online || (activeRoom !== undefined && !target)}
          >
            Gönder
          </button>
        )}
      </form>
    </section>
  );
}
