import { useEffect, useMemo, useState } from "react";
import type { BulletinMatch } from "../types/match";
import { IDDAA_LEAGUES } from "../lib/iddaaLeagues";
import { readStandingsGoals, readStandingsPosition, readStandingsRows, readStandingsStat } from "../lib/iddaaStandings";

type Match = BulletinMatch & { sourceRecords: BulletinMatch[] };
type MapRow = { iddaaEventId?: string; state?: string; fotmobMatchId?: number | string; fotmobLeagueId?: number | string; league?: string };
type FotmobPayload = { data?: any; error?: string };
const asArray = (value: any): any[] => Array.isArray(value) ? value : [];
const asText = (value: any): string => {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join(" · ");
  if (typeof value === "object") {
    const name = value.name ?? value.text ?? value.title ?? value.label;
    if (name != null) {
      const place = [name, value.city, value.country].filter(Boolean).map(asText).join(", ");
      return place;
    }
    return "";
  }
  return "";
};
const first = (...values: any[]) => values.find(value => value !== undefined && value !== null && value !== "");
const norm = (value: any) => asText(value).toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
const dateText = (value: any) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? asText(value) : date.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });
};
function findRows(value: any, keys: string[]): any[] {
  if (!value || typeof value !== "object") return [];
  for (const key of keys) if (Array.isArray(value[key])) return value[key];
  return [];
}

function findDeep(value: any, keys: string[], depth = 0): any {
  if (!value || typeof value !== "object" || depth > 8) return undefined;
  const wanted = new Set(keys.map(key => key.toLowerCase()));
  for (const [key, child] of Object.entries(value)) {
    if (wanted.has(key.toLowerCase()) && child != null && child !== "") return child;
  }
  for (const child of Object.values(value)) {
    const found = findDeep(child, keys, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function flattenStats(value: any, output: any[] = [], depth = 0): any[] {
  if (!value || typeof value !== "object" || depth > 10) return output;
  if (Array.isArray(value)) {
    value.forEach(item => flattenStats(item, output, depth + 1));
    return output;
  }
  const values = value.stats;
  if (Array.isArray(values) && values.length >= 2 && values.every((item: any) => item == null || ["string", "number"].includes(typeof item))) {
    output.push({ ...value, values });
  } else {
    Object.values(value).forEach(item => flattenStats(item, output, depth + 1));
  }
  return output;
}

function displayValue(value: any): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join(" · ");
  if (typeof value === "object") {
    return displayValue(first(value.text, value.name, value.value, value.title, value.label, value.displayName, value.temperature, value.condition));
  }
  return "";
}

function findLabeledValue(value: any, labels: string[], depth = 0): any {
  if (!value || typeof value !== "object" || depth > 10) return undefined;
  const wanted = new Set(labels.map(label => label.toLowerCase()));
  if (Array.isArray(value)) {
    for (const item of value) {
      const label = first(item?.title, item?.label, item?.name, item?.key, item?.text);
      if (label != null && wanted.has(String(label).toLowerCase())) {
        const result = first(item?.value, item?.content, item?.description, item?.data, item?.textValue);
        if (result != null) return result;
      }
      const nested = findLabeledValue(item, labels, depth + 1);
      if (nested !== undefined) return nested;
    }
    return undefined;
  }
  for (const [key, child] of Object.entries(value)) {
    if (wanted.has(key.toLowerCase()) && child != null && child !== "") return child;
  }
  for (const child of Object.values(value)) {
    const nested = findLabeledValue(child, labels, depth + 1);
    if (nested !== undefined) return nested;
  }
  return undefined;
}
function Score({ value }: { value: any }) { return <b>{value == null || value === "" ? "—" : asText(value)}</b>; }

function FormBar({ name, value }: { name: string; value: any }) {
  const formValue = value && typeof value === "object" && !Array.isArray(value)
    ? first(value.formString, value.form, value.last5, value.total, value.results, value.value, value)
    : value;
  const raw = Array.isArray(formValue)
    ? formValue.map((item: any) => asText(first(item?.value, item?.resultString, item?.result, item?.outcome, item))).join("")
    : asText(formValue);
  const results = raw.toUpperCase().split("").filter((item: string) => "WDLGBMY".includes(item)).slice(-5);
  const normalized = results.map((item: string) => item === "W" || item === "G" ? "G" : item === "D" || item === "B" ? "B" : "M");
  const points = normalized.reduce((sum: number, item: string) => sum + (item === "G" ? 3 : item === "B" ? 1 : 0), 0);
  return <div className="match-form-team">
    <div className="match-form-team-head"><b>{name}</b><strong>{normalized.join("") || "Veri yok"}</strong></div>
    {normalized.length ? <div className="match-form-bar" aria-label={`Son ${normalized.length} maç formu`}>
      {normalized.map((item: string, index: number) => <i key={index} className={`form-segment form-${item.toLowerCase()}`} title={item === "G" ? "Galibiyet" : item === "B" ? "Beraberlik" : "Mağlubiyet"} />)}
    </div> : <div className="match-form-empty">Form verisi yok</div>}
    <small>{normalized.length ? `${points}/${normalized.length * 3} puan · Son ${normalized.length} maç` : "İddaa form verisi bulunamadı"}</small>
  </div>;
}

export function FotmobMatchData({ match }: { match: Match }) {
  const [fotmobId, setFotmobId] = useState<string | null>(null);
  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setPayload(null); setFotmobId(null);
    fetch("/data/fotmob-event-map.json", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error("FotMob eşleştirme dosyası okunamadı.")))
      .then(map => {
        const row = asArray(map?.matches).find((item: MapRow) =>
          item.state === "matched" && String(item.iddaaEventId) === String(match.matchId) && item.fotmobMatchId
        );
        if (!row?.fotmobMatchId) throw new Error("Bu maç için doğrulanmış FotMob eşleşmesi bulunamadı.");
        if (!controller.signal.aborted) setFotmobId(String(row.fotmobMatchId));
        return fetch(`/api/fotmob-match-details?matchId=${encodeURIComponent(String(row.fotmobMatchId))}`, {
          cache: "no-store", signal: controller.signal
        });
      })
      .then(async response => {
        if (!response) return null;
        const raw = await response.text();
        let body: FotmobPayload;
        try {
          body = JSON.parse(raw) as FotmobPayload;
        } catch {
          const preview = raw.replace(/\\s+/g, " ").slice(0, 180);
          throw new Error(`FotMob API JSON yerine geçersiz yanıt döndürdü (HTTP ${response.status}): ${preview || "Boş yanıt"}`);
        }
        if (!response.ok) throw new Error(body.error || `FotMob maç detayları alınamadı (HTTP ${response.status}).`);
        return body.data;
      })
      .then(data => { if (!controller.signal.aborted && data) setPayload(data); })
      .catch(reason => {
        if (controller.signal.aborted || reason?.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "FotMob verisi alınamadı.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [match.matchId]);

  const content = payload?.content || {};
  const statsSource = first(content?.stats?.Periods?.All?.stats, content?.stats, content?.matchFacts?.stats, payload?.stats);
  const stats = useMemo(() => flattenStats(statsSource), [statsSource]);
  const h2h = content?.h2h || {};
  const h2hRows = findRows(h2h, ["matches", "events", "fixtures", "games"]);
  const facts = content?.matchFacts || {};
  const events = asArray(first(facts?.events?.events, payload?.header?.events, facts?.events));
  const playerStats = content?.playerStats && typeof content.playerStats === "object" ? Object.values(content.playerStats) as any[] : [];
  const shotRows = asArray(content?.shotmap?.shots);
  const momentumRoot = first(content?.momentum?.main?.data, content?.momentum?.data, facts?.momentum?.main?.data, facts?.momentum?.data);
  const momentumPoints = asArray(momentumRoot);
  const general = payload?.general || {};
  const [standings, setStandings] = useState<any[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsError, setStandingsError] = useState("");
  const infoBox = facts?.infoBox || {};
  const stadiumRaw = first(infoBox?.Stadium, infoBox?.stadium, findDeep(payload, ["Stadium", "venue"]), findLabeledValue(payload, ["Stadium", "Venue"]), general?.venue, payload?.header?.venue);
  const refereeRaw = first(infoBox?.Referee, infoBox?.referee, findDeep(payload, ["Referee", "referee"]), findLabeledValue(payload, ["Referee"]), general?.referee, payload?.header?.referee);
  const venue = displayValue(stadiumRaw);
  const venueDetails = [venue, findDeep(stadiumRaw, ["capacity"]) ? "Kapasite " + displayValue(findDeep(stadiumRaw, ["capacity"])) : "", findDeep(stadiumRaw, ["surface", "pitch"]) ? "Zemin " + displayValue(findDeep(stadiumRaw, ["surface", "pitch"])) : ""].filter(Boolean).join(" · ");
  const referee = displayValue(refereeRaw);
  const weatherRaw = first(content?.weather, findDeep(content, ["weather"]), findDeep(payload, ["weather"]), findLabeledValue(payload, ["Weather", "Hava", "Temperature"]));
  const weatherText = weatherRaw && typeof weatherRaw === "object"
    ? [first(weatherRaw.temperature, weatherRaw.temp), first(weatherRaw.description, weatherRaw.condition, weatherRaw.text)].map(displayValue).filter(Boolean).join(" · ")
    : displayValue(weatherRaw);
  const refereeText = [displayValue(first(refereeRaw?.text, refereeRaw?.name, refereeRaw)), displayValue(refereeRaw?.country)].filter(Boolean).join(" · ");
  const roundRaw = displayValue(first(general?.leagueRoundName, general?.matchRound, general?.round, findDeep(payload, ["matchRound", "round"]), findLabeledValue(payload, ["Round", "Matchday", "Week", "Hafta"])));
  const roundText = roundRaw ? (/hafta|round|matchday/i.test(roundRaw) ? roundRaw : roundRaw + ". Hafta") : "";

  useEffect(() => {
    const leagueName = displayValue(first(general?.leagueName, findDeep(payload, ["leagueName", "tournamentName"])));
    const normalizedLeague = norm(leagueName);
    const league = IDDAA_LEAGUES.find(item =>
      item.hasStandings &&
      (norm(item.name).includes(normalizedLeague) || normalizedLeague.includes(norm(item.name.replace(/^Türkiye\s*/i, ""))))
    );
    if (!league || !normalizedLeague) {
      setStandings([]);
      setStandingsError("Bu organizasyon için İddaa puan tablosu eşleştirmesi bulunamadı.");
      return;
    }
    const controller = new AbortController();
    setStandingsLoading(true);
    setStandingsError("");
    setStandings([]);
    fetch("/api/iddaa?resource=league&seasonId=" + league.seasonId + "&tournamentId=" + league.uniqueTournamentId + "&includeStandings=true&leagueName=" + encodeURIComponent(league.name) + "&seasonName=" + encodeURIComponent(league.seasonName), { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "İddaa puan durumu alınamadı.");
        return body;
      })
      .then(body => {
        if (controller.signal.aborted) return;
        const rows = readStandingsRows(body?.data?.standings, "total");
        setStandings(rows);
        if (!rows.length) setStandingsError("İddaa bu lig için puan tablosu döndürmedi.");
      })
      .catch(reason => {
        if (!controller.signal.aborted) setStandingsError(reason instanceof Error ? reason.message : "Puan durumu alınamadı.");
      })
      .finally(() => { if (!controller.signal.aborted) setStandingsLoading(false); });
    return () => controller.abort();
  }, [payload]);
  const homeId = String(general?.homeTeam?.id || "");
  const awayId = String(general?.awayTeam?.id || "");
  const fotmobTeamForm = (teamId: string, teamName: string | null | undefined) => {
    const rows = asArray(facts?.teamForm).flat().filter((item: any) => {
      const home = item?.home;
      const away = item?.away;
      const isHome = String(home?.id || "") === teamId && home?.isOurTeam === true;
      const isAway = String(away?.id || "") === teamId && away?.isOurTeam === true;
      const namedHome = norm(asText(home?.name)) === norm(teamName) && home?.isOurTeam === true;
      const namedAway = norm(asText(away?.name)) === norm(teamName) && away?.isOurTeam === true;
      return isHome || isAway || namedHome || namedAway;
    });
    return rows.map((item: any) => first(item?.resultString, item?.result)).filter((value: any) => value != null);
  };
  const homeFotmobForm = fotmobTeamForm(homeId, match.homeName);
  const awayFotmobForm = fotmobTeamForm(awayId, match.awayName);
  const h2hSummary = h2h?.summary || h2h?.stats || {};
  const playerRating = (player: any) => {
    const direct = first(player?.rating, player?.performance?.rating);
    if (direct != null) return displayValue(direct);
    const walk = (value: any, depth = 0): any => {
      if (!value || typeof value !== "object" || depth > 8) return undefined;
      for (const [key, child] of Object.entries(value)) {
        if (/^fotmob rating$|^rating$/i.test(key)) {
          const stat = child as any;
          const result = first(stat?.value, stat?.stat?.value, stat?.stat, stat);
          if (result != null && typeof result !== "object") return result;
        }
      }
      for (const child of Object.values(value)) {
        const found = walk(child, depth + 1);
        if (found != null) return found;
      }
      return undefined;
    };
    return displayValue(walk(player?.stats));
  };
  const eventLabel = (event: any) => displayValue(first(event?.type, event?.eventType, event?.text, event?.name, "Maç olayı"));
  const eventPlayer = (event: any) => displayValue(first(event?.player?.name, event?.playerName, event?.player, event?.playerIn?.name, event?.player_in?.name));
  const eventMinute = (event: any) => {
    const minute = first(event?.timeStr, event?.minute, event?.time, event?.min);
    const added = first(event?.addedTime, event?.added, event?.addedMinute);
    return minute == null ? "" : `${displayValue(minute)}'${added != null ? `+${displayValue(added)}` : ""}`;
  };
  const h2hCount = (value: any): number => {
    const item = value && typeof value === "object" ? value as Record<string, any> : null;
    const count = Number(item ? first(item.count, item.value, item.matches) : value);
    return Number.isFinite(count) ? count : 0;
  };
  if (loading) return <section className="info-card"><div className="card-heading"><span>FOTMOB MAÇ VERİLERİ</span><small>Yükleniyor</small></div><p className="match-overview-note">Maç istatistikleri, tablo ve ikili rekabet verileri alınıyor…</p></section>;

  return <div className="fotmob-match-data">
    <section className="info-card">
      <div className="card-heading"><span>MAÇ BİLGİLERİ VE İSTATİSTİKLER</span><small>FotMob {fotmobId ? `· ${fotmobId}` : ""}</small></div>
      <div className="info-grid">
        <div><span>Organizasyon / Hafta</span><strong>{[displayValue(first(general?.leagueName, findDeep(payload, ["leagueName", "tournamentName"]), findLabeledValue(payload, ["Competition", "League", "Turnuva", "Lig"]))), roundText].filter(Boolean).join(" · ") || "Veri yok"}</strong></div>
        <div><span>Stadyum</span><strong>{venueDetails || "Veri yok"}</strong></div>
        <div><span>Hakem</span><strong>{refereeText || referee || "Veri yok"}</strong></div>
        <div><span>Hava durumu</span><strong>{weatherText || "Veri yok"}</strong></div>
      </div>
      {stats.length ? <div className="fotmob-stat-list">{stats.map((item: any, index: number) => <div className="fotmob-stat-row" key={item.key || item.title || index}>
        <span>{asText(item.values[0])}</span><div><small>{displayValue(first(item.title, item.name, item.key, "İstatistik"))}</small><div className="fotmob-stat-track"><i style={{ width: `${Math.max(0, Math.min(100, Number(item.values[0]) / Math.max(1, Number(item.values[0]) + Number(item.values[1])) * 100))}%` }} /></div></div><span>{asText(item.values[1])}</span>
      </div>)}</div> : <p className="match-overview-note">{general?.started ? "FotMob bu maç için takım istatistiği sağlamadı." : "Maç başlamadığı için maç içi takım istatistikleri henüz oluşmadı."}</p>}
      <div className="match-team-form">
        <div className="card-heading"><span>TAKIM FORMU</span><small>{asText(first(general?.leagueName, "FotMob · Son 5 maç"))}</small></div>
        <div className="match-form-grid">
          <FormBar name={match.homeName || "Ev sahibi"} value={first(homeFotmobForm.length ? homeFotmobForm : undefined, findDeep(general?.homeTeam, ["form", "recentForm"]), findDeep(content, ["homeTeamForm", "homeForm"]), content?.form?.home)} />
          <FormBar name={match.awayName || "Deplasman"} value={first(awayFotmobForm.length ? awayFotmobForm : undefined, findDeep(general?.awayTeam, ["form", "recentForm"]), findDeep(content, ["awayTeamForm", "awayForm"]), content?.form?.away)} />
        </div>
      </div>
    </section>

    {events.length > 0 && <section className="info-card">
      <div className="card-heading"><span>MAÇ OLAYLARI</span><small>FotMob · {events.length} olay</small></div>
      <div className="match-overview-results">{events.map((event: any, index: number) => <div key={event.id || index}>
        <small>{eventMinute(event) || "—"}</small>
        <span>{[eventLabel(event), eventPlayer(event), displayValue(first(event?.assist?.name, event?.assist?.player?.name))].filter(Boolean).join(" · ")}</span>
        <Score value={displayValue(first(event?.scoreStr, event?.score?.home != null ? `${event.score.home} - ${event.score.away}` : "")) || "—"} />
      </div>)}</div>
    </section>}
    {playerStats.length > 0 && <section className="info-card">
      <div className="card-heading"><span>OYUNCU PERFORMANSLARI</span><small>FotMob · {playerStats.length} oyuncu kaydı</small></div>
      <div className="match-overview-results">{playerStats.filter((player: any) => player?.name).map((player: any, index: number) => <div key={player.id || index}>
        <small>{displayValue(first(player?.shirtNumber, player?.usualPosition, "—"))}</small>
        <span>{displayValue(player.name)}{player.teamName ? ` · ${displayValue(player.teamName)}` : ""}</span>
        <Score value={playerRating(player) || "—"} />
      </div>)}</div>
    </section>}
    {(shotRows.length > 0 || momentumPoints.length > 0) && <section className="info-card">
      <div className="card-heading"><span>GELİŞMİŞ MAÇ VERİLERİ</span><small>FotMob</small></div>
      <div className="info-grid">
        {shotRows.length > 0 && <div><span>Şut haritası</span><strong>{shotRows.length} şut kaydı</strong></div>}
        {momentumPoints.length > 0 && <div><span>Maç momentumu</span><strong>{momentumPoints.length} zaman noktası</strong></div>}
      </div>
    </section>}
    <section className="info-card league-panel league-table-panel">
      <div className="card-heading"><span>PUAN DURUMU</span><small>iddaa.com · {displayValue(first(general?.leagueName, "Lig"))}</small></div>
      {standingsLoading ? <p className="match-overview-note">Lig puan durumu yükleniyor…</p>
      : standings.length ? <div className="league-table-scroll"><table className="league-table iddaa-standings-table fotmob-standings-table">
        <thead><tr><th>Poz</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG:YG</th><th>+/-</th><th>P</th></tr></thead>
        <tbody>{standings.map((row: any, index: number) => {
          const team = row?.team || row?.participant || row?.competitor || {};
          const teamName = asText(first(team?.name, row?.teamname, row?.["Takım"], "Takım"));
          const played = readStandingsStat(row, "total", ["played", "matches", "matchplayed", "_played", "_matches"], "O");
          const won = readStandingsStat(row, "total", ["won", "wins", "win"], "G");
          const drawn = readStandingsStat(row, "total", ["drawn", "draws", "draw"], "B");
          const lost = readStandingsStat(row, "total", ["lost", "losses", "loss"], "M");
          const [gf, ga] = readStandingsGoals(row, "total");
          const gd = readStandingsStat(row, "total", ["goalsdiff", "goaldifference", "goal_diff"], "+/-");
          const points = readStandingsStat(row, "total", ["points", "pts"], "P");
          const isFeatured = norm(teamName) === norm(match.homeName) || norm(teamName) === norm(match.awayName);
          const position = Number(readStandingsPosition(row, index + 1));
          return <tr key={String(team?.id || row?.teamid || teamName)} className={isFeatured ? "is-match-team" : ""}>
            <td className={`standing-position ${position <= 4 ? "position-top" : position >= 16 ? "position-bottom" : ""}`}>{position}</td>
            <td className="standing-team-name">{teamName}</td>
            <td>{asText(played) || "—"}</td>
            <td className="standing-win">{asText(won) || "—"}</td>
            <td className="standing-draw">{asText(drawn) || "—"}</td>
            <td className="standing-loss">{asText(lost) || "—"}</td>
            <td className="standing-goals">{gf == null && ga == null ? "—" : asText(gf) + ":" + asText(ga)}</td>
            <td className={gd == null ? "" : Number(gd) > 0 ? "standing-positive" : Number(gd) < 0 ? "standing-negative" : "standing-neutral"}>{gd == null ? "—" : (Number(gd) > 0 ? "+" : "") + String(gd)}</td>
            <td className="standing-points"><b>{asText(points) || "—"}</b></td>
          </tr>;
        })}</tbody>
      </table></div>
      : <p className="match-overview-note">{standingsError || "Puan durumu verisi bulunamadı."}</p>}
    </section>
    <section className="info-card">
      <div className="card-heading"><span>İKİLİ REKABET</span><small>FotMob H2H</small></div>
      {Object.keys(h2hSummary).length ? <div className="h2h-bars">{Object.entries(h2hSummary).slice(0, 3).map(([key, value], index) => {
        const safeCount = h2hCount(value);
        const total = Object.values(h2hSummary).reduce((sum: number, item: any) => sum + h2hCount(item), 0);
        const label = key === "0" ? "Ev sahibi galibiyeti" : key === "1" ? "Beraberlik" : key === "2" ? "Deplasman galibiyeti" : key.replace(/([A-Z])/g, " $1");
        return <div className="h2h-bar-row" key={key}><div><span>{label}</span><b>{safeCount}</b></div><div className="h2h-bar-track"><i className={`h2h-bar-fill h2h-fill-${index}`} style={{ width: `${total ? safeCount / total * 100 : 0}%` }} /></div></div>;
      })}</div> : null}
      {h2hRows.length ? <div className="match-overview-results">{h2hRows.slice(0, 10).map((row: any, index: number) => {
        const home = first(row?.home?.name, row?.homeTeam?.name, row?.homeName, row?.home, "Ev sahibi");
        const away = first(row?.away?.name, row?.awayTeam?.name, row?.awayName, row?.away, "Deplasman");
        const homeScore = first(row?.homeScore, row?.home?.score, row?.score?.home, row?.score?.[0]);
        const awayScore = first(row?.awayScore, row?.away?.score, row?.score?.away, row?.score?.[1]);
        return <div key={row.id || index}><small>{dateText(first(row?.status?.utcTime, row?.utcTime, row?.date))}</small><span>{asText(home)} – {asText(away)}</span><Score value={homeScore == null || awayScore == null ? "—" : `${homeScore} : ${awayScore}`} /></div>;
      })}</div> : <p className="match-overview-note">{error || "FotMob bu karşılaşma için H2H listesi döndürmedi."}</p>}
    </section>

    {error ? <p className="match-overview-note">{error}</p> : null}
  </div>;
}
