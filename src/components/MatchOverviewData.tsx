import { useEffect, useMemo, useState } from "react";
import type { BulletinMatch } from "../types/match";
import { IDDAA_LEAGUES } from "../lib/iddaaLeagues";
import { FotmobMatchData } from "./FotmobMatchData";

type Match = BulletinMatch & { sourceRecords: BulletinMatch[]; liveMinute?: string | null };
type Payload = { data?: Record<string, any> };
const arr = (value: any): any[] => Array.isArray(value) ? value : [];
const pick = (...values: any[]) => values.find(value => value !== undefined && value !== null && value !== "");
const str = (value: any) => typeof value === "string" || typeof value === "number" ? String(value) : "";
const norm = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();

function FormDots({ value }: { value: any }) {
  const raw = arr(value).length ? arr(value).map((item: any) => str(pick(item?.value, item?.result, item))).join("") : str(value);
  const items = raw.toUpperCase().split("").filter(item => "WDLGBMY".includes(item)).slice(-5);
  return <span className="match-overview-form">{items.map((item, index) => {
    const result = item === "W" || item === "G" ? "G" : item === "D" || item === "B" ? "B" : "M";
    return <i key={index} className={`league-form-${result.toLowerCase()}`}>{result}</i>;
  })}{!items.length ? "—" : null}</span>;
}

export function MatchOverviewData({ match }: { match: Match }) {
  const league = useMemo(() => {
    const id = Number(pick(match.fields.competitionId, match.fields.tournamentId, match.fields.groupId));
    if (Number.isFinite(id)) {
      const found = IDDAA_LEAGUES.find(item => item.id === id);
      if (found) return found;
    }
    const label = norm(str(pick(match.fields.competitionName, match.fields.leagueCode)));
    return IDDAA_LEAGUES.find(item => norm(item.name) === label || norm(item.slug.replace(/-/g, " ")) === label) || null;
  }, [match.fields]);
  const [payload, setPayload] = useState<Payload | null>(null);
  useEffect(() => {
    if (!league) { setPayload(null); return; }
    const controller = new AbortController();
    fetch(`/api/iddaa?resource=league&seasonId=${league.seasonId}&tournamentId=${league.uniqueTournamentId}&includeStandings=${String(league.hasStandings)}&leagueName=${encodeURIComponent(league.name)}&seasonName=${encodeURIComponent(league.seasonName)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("İddaa form verisi alınamadı.");
        return response.json() as Promise<Payload>;
      })
      .then(data => { if (!controller.signal.aborted) setPayload(data); })
      .catch(reason => {
        if (controller.signal.aborted || reason?.name === "AbortError") return;
        setPayload(null);
      });
    return () => controller.abort();
  }, [league?.id, league?.seasonId, league?.hasStandings]);
  const formRows = arr(payload?.data?.form?.teams);
  const findForm = (teamName: string) => {
    const key = norm(teamName);
    const row = formRows.find((item: any) => norm(str(pick(item?.team?.name, item?.teamname, item?.name))) === key);
    return pick(row?.form?.total, row?.form?.last5, row?.form, row?.last5, row?.recentform);
  };

  return <div className="match-overview-data">
    <section className="info-card">
      <div className="card-heading"><span>TAKIM FORMU</span><small>{league?.name || "Lig form verisi"}</small></div>
      <div className="match-overview-forms">
        <div><b>{match.homeName || "Ev sahibi"}</b><FormDots value={findForm(match.homeName || "")} /></div>
        <div><b>{match.awayName || "Deplasman"}</b><FormDots value={findForm(match.awayName || "")} /></div>
      </div>
      {!league ? <p className="match-overview-note">Bu maç için İddaa lig formu eşleştirilemedi.</p> : null}
    </section>
    <FotmobMatchData match={match} />
  </div>;
}
