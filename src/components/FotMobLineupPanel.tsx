import { useEffect, useState } from "react";
import "./FotMobLineupPanel.css";

type MapRecord = {
  iddaaEventId?: string;
  state?: string;
  fotmobMatchId?: number | string | null;
  fotmobHome?: string | null;
  fotmobAway?: string | null;
  league?: string | null;
  confidence?: number;
};
type Player = { id?: number | string; name: string; shirt?: string | number; position?: string; rating?: string | number; captain?: boolean };
type Team = { id?: number | string; name: string; formation?: string; coach?: string; starters: Player[]; bench: Player[]; unavailable: Player[] };
type ApiPayload = { data?: any; sections?: Record<string, boolean>; error?: string; matchId?: string; fetchedAt?: string };
type IddaaLineupPayload = { source?: string; hasLineup?: boolean; lineupType?: string; lineupSource?: string | null; home?: any; away?: any; error?: string; fetchedAt?: string };

const asArray = (value: any): any[] => Array.isArray(value) ? value : [];
const first = (...values: any[]) => values.find(value => value !== undefined && value !== null && value !== "");
const teamIdOf = (team: any) => first(team?.id, team?.teamId, team?.team?.id);
const teamNameOf = (team: any) => String(first(team?.name, team?.teamName, team?.team?.name, "") || "");
const normalize = (value: unknown) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").toLocaleLowerCase("tr-TR").replace(/[^a-z0-9]/g, "");

function mapPlayer(player: any, index: number): Player {
  const person = player?.player || player;
  return {
    id: first(person?.id, player?.id, index),
    name: String(first(person?.name, player?.name, player?.title, "Oyuncu bilgisi yok")),
    shirt: first(player?.shirtNumber, player?.shirt, person?.shirtNumber),
    position: first(player?.usualPosition, player?.position, player?.role, player?.positionName, player?.positionId),
    rating: first(player?.rating, player?.performance?.rating, person?.rating),
    captain: Boolean(player?.captain || player?.isCaptain)
  };
}

function mapTeam(row: any): Team {
  const starters = asArray(first(row?.xi, row?.players?.filter?.((p: any) => !p?.substitute), row?.starters));
  const bench = asArray(first(row?.bench, row?.substitutes, row?.players?.filter?.((p: any) => p?.substitute)));
  return {
    id: teamIdOf(row),
    name: teamNameOf(row) || "Takım",
    formation: first(row?.formation, row?.team?.formation),
    coach: first(row?.coach?.name, row?.coach, row?.manager?.name),
    starters: starters.map(mapPlayer),
    bench: bench.map(mapPlayer),
    unavailable: asArray(first(row?.unavailable, row?.missingPlayers)).map(mapPlayer)
  };
}

function splitLineups(payload: any): { home: Team | null; away: Team | null; type: string } {
  const raw = payload?.content?.lineup || payload?.content?.lineups || {};
  const rows = asArray(first(raw?.lineups, raw?.teams, Array.isArray(raw) ? raw : undefined));
  const homeId = String(payload?.general?.homeTeam?.id ?? "");
  const awayId = String(payload?.general?.awayTeam?.id ?? "");
  const homeName = normalize(payload?.general?.homeTeam?.name);
  const awayName = normalize(payload?.general?.awayTeam?.name);
  let homeRow = rows.find(row => (homeId && String(teamIdOf(row)) === homeId) || (homeName && normalize(teamNameOf(row)) === homeName));
  let awayRow = rows.find(row => (awayId && String(teamIdOf(row)) === awayId) || (awayName && normalize(teamNameOf(row)) === awayName));
  if (!homeRow && !awayRow && rows.length >= 2) [homeRow, awayRow] = rows;
  const home = homeRow ? mapTeam(homeRow) : raw?.home ? mapTeam(raw.home) : null;
  const away = awayRow ? mapTeam(awayRow) : raw?.away ? mapTeam(raw.away) : null;
  return { home, away, type: String(first(raw?.lineupType, raw?.type, raw?.lineup_type, "Kadro durumu")) };
}

function splitIddaaLineups(payload: IddaaLineupPayload): { home: Team | null; away: Team | null; type: string } | null {
  if (!payload?.hasLineup) return null;
  const convert = (row: any): Team | null => {
    if (!row || (!asArray(row.starters).length && !asArray(row.substitutes).length)) return null;
    return {
      id: undefined,
      name: String(row.name || "Takım"),
      formation: row.formation || undefined,
      coach: undefined,
      starters: asArray(row.starters).map(mapPlayer),
      bench: asArray(row.substitutes).map(mapPlayer),
      unavailable: []
    };
  };
  const home = convert(payload.home);
  const away = convert(payload.away);
  return home || away ? { home, away, type: String(payload.lineupType || "Muhtemel 11") } : null;
}

function PlayerList({ players }: { players: Player[] }) {
  return <ol className="fotmob-player-list">{players.map((player, index) => (
    <li key={player.id ?? index}>
      <span className="fotmob-shirt">{player.shirt ?? "—"}</span>
      <span className="fotmob-player-name">{player.name}{player.captain && <b className="fotmob-captain">K</b>}</span>
      <small>{[player.position, player.rating != null ? `Puan ${player.rating}` : ""].filter(Boolean).join(" · ") || "—"}</small>
    </li>
  ))}</ol>;
}

function TeamColumn({ title, team }: { title: string; team: Team | null }) {
  const [logoFailed, setLogoFailed] = useState(false);
  if (!team) return <section className="fotmob-team"><header><strong>{title}</strong></header><p className="fotmob-muted">FotMob kadro verisi bulunamadı.</p></section>;
  return <section className="fotmob-team">
    <header><strong className="fotmob-lineup-team-name">{team.id && !logoFailed ? <img src={`https://images.fotmob.com/image_resources/logo/teamlogo/${team.id}.png`} alt="" loading="lazy" onError={() => setLogoFailed(true)} /> : null}{team.name}</strong><span>{team.formation || "Diziliş yok"}</span></header>
    {team.coach && <p className="fotmob-muted">Teknik direktör: {team.coach}</p>}
    <div className="fotmob-list-heading"><strong>İlk 11</strong><small>{team.starters.length}/11</small></div>
    {team.starters.length ? <PlayerList players={team.starters}/> : <p className="fotmob-muted">İlk 11 henüz açıklanmadı.</p>}
    <div className="fotmob-list-heading"><strong>Yedekler</strong><small>{team.bench.length}</small></div>
    {team.bench.length ? <PlayerList players={team.bench}/> : <p className="fotmob-muted">Yedek listesi yayınlanmadı.</p>}
    {team.unavailable.length > 0 && <><div className="fotmob-list-heading"><strong>Eksikler</strong><small>{team.unavailable.length}</small></div><PlayerList players={team.unavailable}/></>}
  </section>;
}

export function FotMobLineupPanel({ matchId }: { matchId: string | number }) {
  const [loading, setLoading] = useState(true);
  const [mapping, setMapping] = useState<MapRecord | null>(null);
  const [lineups, setLineups] = useState<{ home: Team | null; away: Team | null; type: string } | null>(null);
  const [lineupSource, setLineupSource] = useState("");
  const [message, setMessage] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setMapping(null); setLineups(null); setLineupSource(""); setMessage(""); setFetchedAt("");
    (async () => {
      try {
        const mapResponse = await fetch("/data/fotmob-event-map.json", { cache: "no-store", signal: controller.signal });
        if (!mapResponse.ok) throw new Error("FotMob eşleştirme dosyası okunamadı.");
        const map = await mapResponse.json();
        const record = asArray(map?.matches).find((item: MapRecord) =>
          item.state === "matched" && String(item.iddaaEventId) === String(matchId) && item.fotmobMatchId
        );
        if (record?.fotmobMatchId) setMapping(record);

        // Önce İddaa'nın maç bazlı kadro servisini kontrol et.
        let foundLineup = false;
        try {
          const iddaaResponse = await fetch(`/api/iddaa?resource=lineups&eventId=${encodeURIComponent(String(matchId))}`, {
            cache: "no-store", signal: controller.signal
          });
          const iddaaBody = await iddaaResponse.json() as IddaaLineupPayload;
          const iddaaParsed = iddaaResponse.ok ? splitIddaaLineups(iddaaBody) : null;
          if (iddaaParsed) {
            setLineups(iddaaParsed);
            setLineupSource("iddaa.com");
            setFetchedAt(iddaaBody.fetchedAt || "");
            foundLineup = true;
          }
        } catch (iddaaError) {
          if (controller.signal.aborted) throw iddaaError;
        }

        // İddaa'da kadro yoksa FotMob'a bak.
        if (!foundLineup) {
          if (!record?.fotmobMatchId) throw new Error("İddaa.com'da kadro bulunamadı; FotMob maç eşleşmesi de mevcut değil.");
          const response = await fetch(`/api/fotmob-match-details?matchId=${encodeURIComponent(String(record.fotmobMatchId))}`, {
            cache: "no-store", signal: controller.signal
          });
          const body = await response.json() as ApiPayload;
          if (!response.ok || !body.data) throw new Error(body.error || `FotMob maç verisi alınamadı (HTTP ${response.status}).`);
          const parsed = splitLineups(body.data);
          if (!parsed.home && !parsed.away) throw new Error("İddaa.com ve FotMob kaynaklarında bu maç için yayınlanmış kadro veya muhtemel 11 bulunamadı.");
          setLineups(parsed);
          setLineupSource("FotMob");
          setFetchedAt(body.fetchedAt || "");
        }
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "FotMob kadrosu alınamadı.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [matchId]);

  if (loading) return <div className="placeholder-wrap"><div className="data-empty"><strong>FotMob kadrosu</strong><p>Maç eşleşmesi ve kadro verileri yükleniyor…</p></div></div>;
  if (!lineups) return <div className="detail-content">
    <section className="info-card fotmob-status-card">
      <div className="card-heading"><span>FOTMOB KADRO DURUMU</span><small>{mapping ? "Maç eşleşti" : "Eşleşme yok"}</small></div>
      <strong>{message || "Kadro bilgisi bulunamadı."}</strong>
      {mapping?.fotmobMatchId && <p>{mapping.fotmobHome} – {mapping.fotmobAway} · FotMob ID: {mapping.fotmobMatchId}</p>}
    </section>
  </div>;

  const confirmed = /standard|confirmed|official/i.test(lineups.type);
  return <div className="detail-content">
    <section className="info-card fotmob-panel">
      <div className="card-heading"><span>{lineupSource.toUpperCase()} KADROSU</span><small>{confirmed ? "Açıklanan kadro" : "Muhtemel / mevcut kadro"}</small></div>
      <div className="fotmob-source-meta">
        <span>Kaynak: {lineupSource || "FotMob"}</span>
        <span>FotMob ID: {mapping?.fotmobMatchId}</span>
        <span>Veri türü: {lineups.type}</span>
        {fetchedAt && <span>Alınma: {new Date(fetchedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>}
      </div>
      <div className="fotmob-lineup-grid">
        <TeamColumn title="Ev sahibi" team={lineups.home}/>
        <TeamColumn title="Deplasman" team={lineups.away}/>
      </div>
      <p className="fotmob-muted">Kadro ve muhtemel 11 yalnızca İddaa.com veya FotMob yanıtında bulunduğunda gösterilir; veri yoksa oyuncu veya diziliş üretilmez.</p>
    </section>
  </div>;
}
