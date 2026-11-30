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
    <FotmobMatchData match={match} teamForm={{
      homeName: match.homeName || "Ev sahibi",
      awayName: match.awayName || "Deplasman",
      home: findForm(match.homeName || ""),
      away: findForm(match.awayName || ""),
      leagueName: league?.name || "Lig formu"
    }} />
  </div>;
}
