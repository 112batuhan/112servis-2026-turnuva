import { useState, type ReactNode } from "react";
import type { Role, RoomAccess } from "../../../api/types";
import { useSignedInUser } from "../../../auth/AuthContext";
import { ROLE_LABELS } from "../../../auth/roles";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { normalizeName, SCORE_MODES, type ScoreMode } from "../../../lib/bancho";
import { RoomsEditor } from "../MatchControls";
import { MatchHistory } from "./MatchHistory";
import { AnnounceScore } from "./MatchScore";
import { RoomPlayers } from "./RoomPlayers";
import { REF_ROLES } from "../../../lib/roomStaff";
import { commandTitle, controlBlocker, type RefereeRoomState } from "./useRefereeRoom";
import {
  ABORT,
  ABORT_TIMER,
  inviteCommand,
  lockCommand,
  SETTINGS,
  startCommand,
  timerCommand,
} from "../../../lib/roomCommands";
import { MapClock } from "../../../components/match/MapClock";

/**
 * The match column, the middle of the referee's cockpit, read top to bottom as the match goes:
 * the room and the bot that follows it, the map on with its clock, the players as the room has
 * them, the commands that act on them, then the score over every map played so far, the maps it
 * was counted from. The room's links, setup options and referees open from the room bar, since
 * they're seldom touched. Everything sent to the room goes out from the referee's own Bancho
 * connection, or is copied for their osu! client when that can't reach the room.
 */
export function LobbyPanel({ referee }: { referee: RefereeRoomState }) {
  const { room, lobby, channel, access, botReady, canRun, online, busy, actions } = referee;
  const [settings, setSettings] = useState(false);
  if (!room) return null;
  const bracket = room.kind === "bracket";
  const concluded = room.concluded_at !== null;
  const current = room.rooms.length > 0 ? room.rooms[room.rooms.length - 1] : null;
  const manage = canRun ? undefined : "Bu maçın hakemi değilsin";
  const making = referee.making;
  // Online, BanchoBot is asked from the referee's connection; offline !mp make is copied.
  const makeTitle =
    manage ??
    (online
      ? "Bancho bağlantından !mp make gönderilir"
      : "!mp make panoya kopyalanır: osu!'da BanchoBot'a özelden yapıştır");

  return (
    <section className="lobby-panel" aria-label="Maç">
      <header className="lobby-header">
        <div className="lobby-bar">
          {channel ? (
            <h2 className="lobby-title">
              <a
                href={current?.url}
                target="_blank"
                rel="noopener noreferrer"
                title="osu!'da maç sayfası"
              >
                {channel}
              </a>
              {room.rooms.length > 1 && (
                <span className="lobby-title-count">{room.rooms.length}. oda</span>
              )}
            </h2>
          ) : (
            <h2 className="lobby-title is-empty">Oda yok</h2>
          )}
          {lobby.playing && <span className="badge badge-success">Oynanıyor</span>}
          {lobby.locked && <span className="badge">Kilitli</span>}
          {lobby.closed && <span className="badge badge-danger">Kapandı</span>}
          {channel && !concluded && <BotBadge bot={referee.botName} access={access} />}
          <span className="lobby-bar-actions">
            {channel && !concluded && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!canRun || busy || making}
                title={`Oda bozulduysa ya da kapandıysa yenisini açarsın; eskisi listede kalır. ${makeTitle}`}
                onClick={() => {
                  const open = access === "in" && !lobby.closed;
                  if (
                    !open ||
                    window.confirm(`${channel} hâlâ açık. Yine de yeni bir oda açılsın mı?`)
                  ) {
                    actions.createRoom();
                  }
                }}
              >
                {making ? "Oda kuruluyor…" : "Yeni oda aç"}
              </button>
            )}
            {channel && (
              <IconButton
                icon="settings"
                label="Odalar ve ayarlar"
                active={settings}
                aria-expanded={settings}
                onClick={() => setSettings((s) => !s)}
              />
            )}
          </span>
        </div>
      </header>

      <div className="lobby-body">
        {referee.awaitingLink && !concluded && <MadeRoomLink referee={referee} />}
        {channel && !concluded && canRun && !lobby.closed && <ChannelNotice referee={referee} />}
        {channel && !concluded && !botReady && canRun && <BotNotice referee={referee} />}
        {channel && settings && (
          <div className="lobby-settings">
            <RoomsEditor
              rooms={room.rooms}
              editable={canRun && !concluded}
              disabled={busy}
              onAdd={actions.addRoom}
              onRemove={actions.removeRoom}
            />
            <RoomOptions referee={referee} />
            {!concluded && <RoomReferees referee={referee} />}
            {!concluded && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={!referee.controlsReady || lobby.closed}
                title={controlBlocker(referee) ?? commandTitle(referee.delivery, ["!mp close"])}
                onClick={() => {
                  if (window.confirm("Oda kapatılsın mı (!mp close)? Bu geri alınamaz."))
                    actions.close();
                }}
              >
                Odayı kapat
              </button>
            )}
          </div>
        )}
        {!channel && (
          <div className="lobby-create">
            <p className="lobby-create-text">
              Odayı sen açarsın: Bancho'ya bağlıysan <code>!mp make</code> bağlantından gider,
              değilsen panoya kopyalanır ve osu!'da BanchoBot'a özelden yapıştırırsın. Oda maça
              eklenince en az meşgul bot hakem yapılır ve odayı izler: sohbeti kaydeder, slotları
              okur, her map bitince skoru osu!'dan alır. Bot girince oda{" "}
              {bracket ? "Team Vs" : "Head to Head"} olarak kurulur, kilitlenir ve oyuncular davet
              edilir.
            </p>
            <RoomOptions referee={referee} />
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canRun || busy || making || concluded}
              title={makeTitle}
              onClick={actions.createRoom}
            >
              <Icon name={online ? "send" : "copy"} size={15} />
              {making ? "Oda kuruluyor…" : online ? "Oda oluştur" : "Oda oluştur (kopyala)"}
            </button>
            {canRun && !concluded && !referee.awaitingLink && (
              <div className="lobby-link">
                <span className="muted">
                  Odayı başka yerden açtıysan linkini ekle; bir bot devralır, odada{" "}
                  <code>!mp addref</code> ile hakem yapılınca odaya girer.
                </span>
                <RoomsEditor
                  rooms={[]}
                  editable
                  disabled={busy}
                  onAdd={actions.addRoom}
                  onRemove={actions.removeRoom}
                />
              </div>
            )}
          </div>
        )}
        {channel && (
          <MapClock
            lobby={referee.lobby}
            currentEntry={referee.currentEntry}
            mapStartedAt={referee.mapStartedAt}
            emptyText="Odada henüz map yok. Soldaki havuzdan bir map'e tıkla."
          />
        )}
        <RoomPlayers referee={referee} />
        {channel && !concluded && <Commands referee={referee} />}
        <MatchHistory referee={referee} />
      </div>
    </section>
  );
}

/**
 * The match and room commands under the players, with the line that tells the room the score. Each
 * writes its !mp lines and sends them from the referee's own connection while it's in the room's
 * channel; otherwise it copies them for the osu! client, which the head of the block says.
 */
function Commands({ referee }: { referee: RefereeRoomState }) {
  const { room, lobby, controlsReady, delivery, channel, roster, actions } = referee;
  const [timer, setTimer] = useState(90);
  const [countdown, setCountdown] = useState(5);
  const ready = controlsReady;
  const bracket = room?.kind === "bracket";
  const why = controlBlocker(referee);
  // Each button's tooltip is what it sends or copies.
  const title = (...lines: string[]) => why ?? commandTitle(delivery, lines);
  const copying = delivery === "copy";

  return (
    <div
      className={`lobby-commands${copying ? " is-copy" : ""}`}
      role="group"
      aria-label="Komutlar"
    >
      <p className="lobby-commands-mode">
        <Icon name={copying ? "copy" : "send"} size={14} />
        {copying ? (
          <span>
            Komutlar <strong>panoya kopyalanır</strong>: osu!'da {channel} sohbetine yapıştır
          </span>
        ) : (
          <span>
            Komutlar Bancho bağlantından <strong>{channel}</strong> odasına gider
          </span>
        )}
      </p>
      <div className="lobby-command-row" role="group" aria-label="Maç komutları">
        <div className="lobby-command-group">
          <input
            className="input lobby-seconds"
            type="number"
            min={0}
            aria-label="Başlatma geri sayımı (saniye)"
            value={countdown}
            onChange={(e) => setCountdown(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn btn-primary lobby-start"
            disabled={!ready || lobby.playing}
            title={title(startCommand(countdown))}
            onClick={() => actions.start(countdown)}
          >
            Başlat
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!ready || !lobby.playing}
            title={title(ABORT)}
            onClick={() => {
              if (window.confirm("Map iptal edilsin mi (!mp abort)?")) actions.abort();
            }}
          >
            İptal et
          </button>
        </div>
        <div className="lobby-command-group">
          <input
            className="input lobby-seconds"
            type="number"
            min={0}
            aria-label="Zamanlayıcı süresi (saniye)"
            value={timer}
            onChange={(e) => setTimer(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!ready}
            title={title(timerCommand(timer))}
            onClick={() => actions.timer(timer)}
          >
            Zamanlayıcı
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!ready}
            title={title(ABORT_TIMER)}
            onClick={actions.abortTimer}
          >
            Durdur
          </button>
        </div>
      </div>
      {bracket && <AnnounceScore referee={referee} />}
      <div className="lobby-command-row is-room" role="group" aria-label="Oda komutları">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!ready}
          title={title(SETTINGS)}
          onClick={actions.settings}
        >
          Odayı yenile
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!ready}
          title={title(...roster.map((r) => inviteCommand(r.player.osu_id)))}
          onClick={actions.inviteAll}
        >
          Hepsini davet et
        </button>
        {bracket && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!ready}
            title={
              why ??
              "Mavi takımı 1-2. slotlara, kırmızı takımı 3-4. slotlara ve kendi rengine taşır"
            }
            onClick={actions.fixPlacement}
          >
            Yerleri düzelt
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!ready}
          title={title(lockCommand(!lobby.locked))}
          onClick={() => actions.lock(!lobby.locked)}
        >
          {lobby.locked ? "Kilidi aç" : "Kilitle"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!ready}
          title={why ?? "Takım modu, skor türü, boyut, kilit ve davetleri yeniden gönderir"}
          onClick={actions.setUpRoom}
        >
          Kurulumu tekrarla
        </button>
        <StreamerRef referee={referee} ready={ready} blocker={why} />
      </div>
    </div>
  );
}

/**
 * Makes the match's streamer a referee of the room (!mp addref), so their tournament client shows
 * the room's chat on stream; pressed once the room's chat says they are, when it takes it back.
 */
function StreamerRef({
  referee,
  ready,
  blocker,
}: {
  referee: RefereeRoomState;
  ready: boolean;
  blocker: string | null;
}) {
  const { streamer, streamerIsRef, actions } = referee;
  if (!streamer) return null;
  return (
    <button
      type="button"
      className={`btn btn-secondary btn-sm lobby-streamer-ref${streamerIsRef ? " is-on" : ""}`}
      aria-pressed={streamerIsRef}
      disabled={!ready}
      title={
        !ready
          ? (blocker ?? undefined)
          : streamerIsRef
            ? `${streamer.username} odanın hakemi. Tıklarsan hakemlikten çıkar (!mp removeref).`
            : `${streamer.username} odanın hakemi olur (!mp addref): turnuva istemcisinde oda sohbetini görür.`
      }
      onClick={actions.toggleStreamerRef}
    >
      <Icon name={streamerIsRef ? "check" : "monitor"} size={14} />
      {streamerIsRef ? (
        <>
          Yayıncı hakem <span className="lobby-streamer-name">{streamer.username}</span>
        </>
      ) : (
        <>
          Yayıncıyı hakem ekle <span className="lobby-streamer-name">{streamer.username}</span>
        </>
      )}
    </button>
  );
}

const ACCESS_LABELS: Record<RoomAccess, string> = {
  in: "odada",
  joining: "odaya giriyor",
  refused: "odaya giremiyor",
  offline: "bağlı değil",
  no_bot: "bot yok",
  closed: "oda kapandı",
};

/**
 * The bot that follows the room, and where it stands: in the room (it logs it and reads its slots,
 * maps and score), on its way, or kept out.
 */
function BotBadge({ bot, access }: { bot: string | null; access: RoomAccess | null }) {
  if (!access) return null;
  const tone = access === "in" ? "is-in" : access === "joining" ? "is-joining" : "is-out";
  return (
    <span
      className={`lobby-bot ${tone}`}
      title={bot ? `Odayı ${bot} izliyor: ${ACCESS_LABELS[access]}` : undefined}
    >
      <span className="lobby-bot-dot" aria-hidden="true" />
      <Icon name="bot" size={14} />
      <span className="lobby-bot-name">{bot ?? "Bot yok"}</span>
      {access !== "in" && bot && <span className="lobby-bot-state">{ACCESS_LABELS[access]}</span>}
      {access === "in" && <span className="sr-only">, odada</span>}
    </span>
  );
}

/**
 * Where the referee's commands go while their own Bancho connection can't reach the room: onto the
 * clipboard, for their osu! client. Online, the way into the room's channel ("Odaya gir"); offline,
 * the emergency way in when someone else made the room: the room's bot adds them as a referee
 * (!mp addref), the one line a bot sends for anyone.
 */
function ChannelNotice({ referee }: { referee: RefereeRoomState }) {
  const { online, inChannel, channel, access, actions } = referee;
  if (online && inChannel) return null;
  const botIn = access === "in";
  const addMe = (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      disabled={!botIn}
      title={
        botIn
          ? "Odayı başkası açtıysa: odanın botu seni hakem ekler (!mp addref)"
          : "Bot odada değil: seni ekleyemez"
      }
      onClick={actions.enter}
    >
      Bot beni hakem eklesin
    </button>
  );
  if (!online) {
    return (
      <div className="lobby-notice is-copy" role="status">
        <p className="lobby-notice-text">
          <strong className="lobby-notice-title">Pano modu: Bancho'ya bağlı değilsin</strong>
          <span>
            Her komut panoya kopyalanır; osu!'da {channel} sohbetine yapıştır. Odayı başkası açtıysa
            önce bot seni hakem eklesin. Göndermek için sohbetin başındaki formdan IRC şifrenle
            bağlan.
          </span>
        </p>
        {addMe}
      </div>
    );
  }
  return (
    <div className="lobby-notice is-copy" role="status">
      <p className="lobby-notice-text">
        <strong className="lobby-notice-title">{channel} kanalında değilsin</strong>
        <span>
          Girene kadar komutlar panoya kopyalanır. Odayı başka biri açtıysa ya da bağlantın koptuysa
          odaya gir: Bancho izin vermezse bot seni odanın hakemi yapar.
        </span>
      </p>
      <button type="button" className="btn btn-primary btn-sm" onClick={actions.enter}>
        Odaya gir
      </button>
    </div>
  );
}

/**
 * The room the referee made with !mp make in their osu! client: its link, from BanchoBot's answer,
 * puts it on the match as theirs; the bot handed it is then added as a referee.
 */
function MadeRoomLink({ referee }: { referee: RefereeRoomState }) {
  const { busy, actions } = referee;
  const [link, setLink] = useState("");
  return (
    <form
      className="lobby-notice is-copy lobby-made-link"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim()) actions.addMadeRoom(link.trim());
      }}
    >
      <p className="lobby-notice-text">
        <strong className="lobby-notice-title">Oda linkini yapıştır</strong>
        <span>
          <code>!mp make</code> panoda: osu!'da BanchoBot'a özelden yapıştır. BanchoBot'un verdiği
          linki buraya ekle; ardından bot hakem eklenir ve oda kurulur.
        </span>
      </p>
      <div className="lobby-made-link-row">
        <input
          className="input input-sm"
          placeholder="https://osu.ppy.sh/mp/…"
          aria-label="Açtığın odanın linki"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !link.trim()}>
          Odayı ekle
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={actions.cancelLink}>
          Vazgeç
        </button>
      </div>
    </form>
  );
}

/**
 * Why the bot isn't following the room, and the way out where there is one. Commands still go out
 * from the referee's connection; what stops is the live reading: the slots, the maps, the score and
 * the chat log on every page.
 */
function BotNotice({ referee }: { referee: RefereeRoomState }) {
  const { access, botName, controlsReady, delivery, actions } = referee;
  if (access === "joining" || access === null || access === "in") return null;
  const bot = botName ?? "bot";
  let title: string;
  let body: ReactNode;
  let action: ReactNode = null;
  switch (access) {
    case "refused":
      title = `${bot} odaya giremiyor`;
      body = (
        <>
          Bot odanın hakemi değil. Odada <code>!mp addref {bot}</code> yazılınca girer; o zamana
          kadar slotlar, skor ve sohbet kaydı güncellenmez.
        </>
      );
      // Written in the room by the referee: sent, or copied for their osu! client. The bot also
      // tries the room again by itself every few seconds.
      action = (
        <span className="lobby-notice-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!controlsReady}
            title={commandTitle(delivery, [`!mp addref ${bot}`])}
            onClick={actions.addBot}
          >
            Botu hakem ekle
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={actions.rejoin}>
            Tekrar dene
          </button>
        </span>
      );
      break;
    case "offline":
      title = `${bot} Bancho'ya bağlı değil`;
      body = (
        <>
          Bağlanınca odaya döner. O zamana kadar slotlar ve skor güncellenmez; kaçırdığı map'leri
          maçtan sonra <strong>Maç linkinden eşitle</strong> ile osu!'dan okursun.
        </>
      );
      break;
    case "no_bot":
      title = "Bu odayı bir bot izlemiyor";
      body = (
        <>
          Slotlar, skor ve sohbet kaydı bot ister. Sonuçları maçtan sonra{" "}
          <strong>Maç linkinden eşitle</strong> ile okuyabilir ya da yeni oda açabilirsin.
        </>
      );
      break;
    case "closed":
      title = "Oda kapandı";
      body = <>Maç sürüyorsa yeni bir oda aç; eski oda sohbetiyle listede kalır.</>;
      break;
  }
  return (
    <div className={`lobby-notice${access === "closed" ? "" : " is-tracking"}`} role="status">
      <p className="lobby-notice-text">
        <strong className="lobby-notice-title">{title}</strong>
        <span>{body}</span>
      </p>
      {action}
    </div>
  );
}

/**
 * The room's referees as Bancho has them: the room's maker first (a referee by default, which
 * BanchoBot never announces, so known from the site having made the room), then everyone added
 * with !mp addref, then the room's bot once it's in (it was added before it could hear BanchoBot
 * say so). The maker and the bot are listed without a remove button: the bot is what follows the
 * room. Added and taken off from the referee's own connection: referees, streamers and commentators
 * (for the tournament client's chat), each named with their role; never a bot or a player of the
 * match.
 */
function RoomReferees({ referee }: { referee: RefereeRoomState }) {
  const { lobby, staff, roster, botName, botReady, roomMaker, controlsReady, actions } = referee;
  const me = useSignedInUser();
  const [adding, setAdding] = useState("");
  const blocker = controlBlocker(referee);
  // The room's maker heads the list: a referee by default, which BanchoBot never announces. The
  // room's bot, once in, is one too, though it was added before it could hear it said.
  const maker = roomMaker !== null ? normalizeName(roomMaker) : null;
  const bot = botName !== null && botReady ? normalizeName(botName) : null;
  const refs = [
    ...new Set([...(maker !== null ? [maker] : []), ...lobby.refs, ...(bot !== null ? [bot] : [])]),
  ];
  const nameOf = (ref: string) =>
    staff?.find((s) => normalizeName(s.username) === ref)?.username ??
    (ref === maker && roomMaker !== null ? roomMaker.replace(/_/g, " ") : ref);
  const candidates = (staff ?? []).filter(
    (s) =>
      REF_ROLES.some((r) => s.roles.includes(r)) &&
      !refs.includes(normalizeName(s.username)) &&
      !roster.some((p) => p.player.osu_id === s.osu_id),
  );
  // The role they'd be there as, first of REF_ROLES they hold.
  const roleOf = (roles: Role[]) =>
    ROLE_LABELS[REF_ROLES.find((r) => roles.includes(r)) ?? "referee"];

  return (
    <section className="lobby-refs" aria-labelledby="lobby-refs-title">
      <h3 id="lobby-refs-title" className="lobby-refs-title">
        Odanın hakemleri <span className="lobby-refs-count num">{refs.length}</span>
      </h3>
      <p className="lobby-refs-hint">
        Odayı açan hesap zaten hakemdir. Bağlantısı kopan bir hakemin yerine geçen{" "}
        <strong>Odaya gir</strong> ile girer; Bancho izin vermezse bot onu hakem ekler.
      </p>
      {refs.length > 0 && (
        <ul className="lobby-refs-list">
          {refs.map((ref) => {
            const name = nameOf(ref);
            return (
              <li key={ref} className="lobby-refs-row">
                <span className="lobby-refs-name">
                  {name}
                  {normalizeName(me.username) === ref && (
                    <span className="lobby-refs-self"> (sen)</span>
                  )}
                </span>
                {ref === maker ? (
                  <span className="lobby-refs-note">odayı açan</span>
                ) : botName !== null && normalizeName(botName) === ref ? (
                  <span className="lobby-refs-note">odayı izleyen bot</span>
                ) : (
                  <IconButton
                    icon="close"
                    iconSize={14}
                    label={`${name} hakemlikten çıkarılsın (!mp removeref)`}
                    disabled={!controlsReady}
                    {...(blocker ? { title: blocker } : {})}
                    onClick={() => actions.removeRef(name)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="lobby-refs-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!adding) return;
          actions.addRef(adding);
          setAdding("");
        }}
      >
        <select
          className="select select-sm"
          aria-label="Hakem ekle"
          value={adding}
          disabled={!controlsReady || candidates.length === 0}
          onChange={(e) => setAdding(e.target.value)}
        >
          <option value="">
            {candidates.length === 0 ? "Eklenecek kimse yok" : "Hakem, yayıncı ya da yorumcu seç"}
          </option>
          {candidates.map((s) => (
            <option key={s.id} value={s.username}>
              {s.username} · {roleOf(s.roles)}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={!controlsReady || !adding}
          title={
            blocker ?? "!mp addref: turnuva istemcisinde odanın sohbetini görür ve komut yazabilir"
          }
        >
          Ekle
        </button>
      </form>
    </section>
  );
}

/** How the room is set up and its maps set: score type, NoFail on every map. */
function RoomOptions({ referee }: { referee: RefereeRoomState }) {
  const { room, options, canRun, actions } = referee;
  // Shared by everyone on the page, so only those who run the match change them.
  const locked = !canRun || room?.concluded_at != null;
  return (
    <fieldset className="lobby-options" disabled={locked}>
      <label>
        Skor türü{" "}
        <select
          className="select select-sm"
          value={options.scoreMode}
          onChange={(e) =>
            actions.setOptions({ ...options, scoreMode: Number(e.target.value) as ScoreMode })
          }
        >
          {SCORE_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={options.noFail}
          onChange={(e) => actions.setOptions({ ...options, noFail: e.target.checked })}
        />{" "}
        Haritalara NF ekle
      </label>
    </fieldset>
  );
}
