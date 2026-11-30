import { useEffect, useMemo, useState } from "react";
import type { BulletinMatch } from "../types/match";

type Match = BulletinMatch & { sourceRecords: BulletinMatch[] };
type MapRow = { iddaaEventId?: string; state?: string; fotmobMatchId?: number | string };
type FotmobPayload = { data?: any; error?: string };
type TeamForm = { homeName: string; awayName: string; home: any; away: any; leagueName: string };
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
function Score({ value }: { value: any }) { return <b>{value == null || value === "" ? "—" : asText(value)}</b>; }

function FormBar({ name, value }: { name: string; value: any }) {
  const raw = Array.isArray(value)
    ? value.map((item: any) => asText(first(item?.value, item?.result, item))).join("")
    : asText(value);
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

export function FotmobMatchData({ match, teamForm }: { match: Match; teamForm?: TeamForm }) {
  const [fotmobId, setFotmobId] = useState<string | null>(null);
  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tableMode, setTableMode] = useState<"all" | "home" | "away">("all");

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
        const body = await response.json() as FotmobPayload;
        if (!response.ok) throw new Error(body.error || "FotMob maç detayları alınamadı.");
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
  const statsGroups = asArray(content?.stats?.Periods?.All?.stats);
  const stats = useMemo(() => statsGroups.flatMap((group: any) => asArray(group?.stats)).filter((item: any) =>
    item && Array.isArray(item.stats) && item.stats.length >= 2
  ).slice(0, 12), [statsGroups]);
  const tableRoot = content?.table?.data?.table || content?.table?.table || content?.table;
  const tableRows = asArray(tableRoot?.[tableMode] || tableRoot?.all || tableRoot?.table?.[tableMode]);
  const h2h = content?.h2h || {};
  const h2hRows = findRows(h2h, ["matches", "events", "fixtures", "games"]);
  const facts = content?.matchFacts || {};
  const events = asArray(facts?.events?.events || facts?.events);
  const general = payload?.general || {};
  const venue = first(general?.venue?.name, payload?.header?.venue?.name, facts?.infoBox?.Stadium);
  const referee = first(facts?.infoBox?.Referee, facts?.infoBox?.referee, general?.referee?.name, payload?.header?.referee?.name);
  const weather = content?.weather;
  const weatherText = weather ? [weather?.temperature, weather?.description, weather?.condition].filter(Boolean).join(" · ") : "";

  const homeId = String(general?.homeTeam?.id || "");
  const awayId = String(general?.awayTeam?.id || "");
  const h2hSummary = h2h?.summary || h2h?.stats || {};
  const h2hCount = (value: any): number => {
    const item = value && typeof value === "object" ? value as Record<string, any> : null;
    const count = Number(item ? first(item.count, item.value, item.matches) : value);
    return Number.isFinite(count) ? count : 0;
  };
  const teamRows = tableRows.filter((row: any) => {
    const id = String(row?.id ?? row?.teamId ?? "");
    const name = norm(first(row?.name, row?.team?.name, row?.shortName));
    return id === homeId || id === awayId || name === norm(match.homeName) || name === norm(match.awayName);
  });

  if (loading) return <section className="info-card"><div className="card-heading"><span>FOTMOB MAÇ VERİLERİ</span><small>Yükleniyor</small></div><p className="match-overview-note">Maç istatistikleri, tablo ve ikili rekabet verileri alınıyor…</p></section>;

  return <div className="fotmob-match-data">
    <section className="info-card">
      <div className="card-heading"><span>MAÇ BİLGİLERİ VE İSTATİSTİKLER</span><small>FotMob {fotmobId ? `· ${fotmobId}` : ""}</small></div>
      <div className="info-grid">
        <div><span>Organizasyon / Hafta</span><strong>{[asText(general?.leagueName), general?.matchRound ? `${asText(general.matchRound)}. Hafta` : ""].filter(Boolean).join(" · ") || "Veri yok"}</strong></div>
        <div><span>Stadyum</span><strong>{asText(venue) || "Veri yok"}</strong></div>
        <div><span>Hakem</span><strong>{asText(referee) || "Veri yok"}</strong></div>
        <div><span>Hava durumu</span><strong>{weatherText || "Veri yok"}</strong></div>
      </div>
      {stats.length ? <div className="fotmob-stat-list">{stats.map((item: any, index: number) => <div className="fotmob-stat-row" key={item.key || item.title || index}>
        <span>{asText(item.stats[0])}</span><div><small>{item.title || item.key || "İstatistik"}</small><div className="fotmob-stat-track"><i style={{ width: `${Math.max(0, Math.min(100, Number(item.stats[0]) / Math.max(1, Number(item.stats[0]) + Number(item.stats[1])) * 100))}%` }} /></div></div><span>{asText(item.stats[1])}</span>
      </div>)}</div> : <p className="match-overview-note">Bu maç için FotMob takım istatistiği bulunmuyor.</p>}
      {teamForm ? <div className="match-team-form">
        <div className="card-heading"><span>TAKIM FORMU</span><small>{teamForm.leagueName || "Son 5 maç"}</small></div>
        <div className="match-form-grid">
          <FormBar name={teamForm.homeName} value={teamForm.home} />
          <FormBar name={teamForm.awayName} value={teamForm.away} />
        </div>
      </div> : null}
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

    <section className="info-card">
      <div className="card-heading"><span>PUAN DURUMU</span><small>{asText(general?.leagueName) || "FotMob lig tablosu"}</small></div>
      <div className="iddaa-subtabs match-overview-modes">
        {(["all", "home", "away"] as const).map((mode, index) => <button type="button" key={mode} className={tableMode === mode ? "active" : ""} onClick={() => setTableMode(mode)}>{["Genel", "İç saha", "Deplasman"][index]}</button>)}
      </div>
      {tableRows.length ? <div className="league-table-scroll"><table className="league-table iddaa-standings-table"><thead><tr><th>#</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG:YG</th><th>Av</th><th>P</th></tr></thead><tbody>{tableRows.map((row: any, index: number) => <tr key={row.id || row.name || index}>
        <td>{asText(first(row.idx, row.position, index + 1))}</td><td>{asText(first(row.name, row.shortName, row.team?.name, "—"))}</td><td>{asText(first(row.played, row.matches, "—"))}</td><td>{asText(first(row.wins, row.won, "—"))}</td><td>{asText(first(row.draws, row.drawn, "—"))}</td><td>{asText(first(row.losses, row.lost, "—"))}</td><td>{asText(first(row.scoresStr, "—"))}</td><td>{asText(first(row.goalConDiff, row.goalDifference, "—"))}</td><td><b>{asText(first(row.pts, row.points, "—"))}</b></td>
      </tr>)}</tbody></table></div> : <p className="match-overview-note">FotMob bu maç için lig tablosu sağlamadı.</p>}
      {!teamRows.length && tableRows.length > 0 ? <p className="match-overview-note">Takımların tablo satırları eşleşmedi; tam tablo gösteriliyor.</p> : null}
    </section>

    <section className="info-card">
      <div className="card-heading"><span>MAÇ OLAYLARI</span><small>Gol ve kartlar</small></div>
      {events.length ? <div className="match-overview-results">{events.filter((event: any) => ["Goal", "Card", "YellowCard", "RedCard"].includes(String(event.type))).slice(0, 12).map((event: any, index: number) => <div key={event.eventId || index}><small>{asText(first(event.timeStr, event.time, "—"))}'</small><span>{asText(first(event.player?.name, event.nameStr, event.type, "Olay"))}{event.ownGoal ? " (K.K.)" : ""}</span><b>{event.type}</b></div>)}</div> : <p className="match-overview-note">Maç olayı verisi yok.</p>}
    </section>
    {error ? <p className="match-overview-note">{error}</p> : null}
  </div>;
}
