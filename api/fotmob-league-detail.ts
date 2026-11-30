type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36";
export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=3600");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = req.query.leagueId;
  const leagueId = Array.isArray(raw) ? raw[0] : raw;
  const rawMatchId = req.query.matchId;
  const matchId = Array.isArray(rawMatchId) ? rawMatchId[0] : rawMatchId;
  if (!leagueId || !/^\d{1,12}$/.test(leagueId)) return res.status(400).json({ error: "Geçersiz lig kimliği." });
  if (matchId && !/^\d{5,12}$/.test(matchId)) return res.status(400).json({ error: "Geçersiz FotMob maç kimliği." });
  try {
    let dataLeagueId = Number(leagueId);
    if (matchId) {
      const matchDetailsResponse = await fetch(`https://www.fotmob.com/api/data/matchDetails?matchId=${encodeURIComponent(matchId)}`, {
        headers: { Accept: "application/json", "User-Agent": UA, Referer: "https://www.fotmob.com/" },
        signal: AbortSignal.timeout(15000)
      });
      if (matchDetailsResponse.ok && (matchDetailsResponse.headers.get("content-type") || "").includes("json")) {
        const matchDetails = await matchDetailsResponse.json();
        dataLeagueId = Number(matchDetails?.general?.parentLeagueId || matchDetails?.general?.leagueId || dataLeagueId);
      }
    }
    let data: any = null;
    // FotMob lig tablosunu artık doğrudan lig sayfasının SSR __NEXT_DATA__ verisinde sunuyor.
    // /api/data/* uç noktaları 401 döndürebildiğinden önce robots.txt tarafından izin verilen
    // HTML sayfasını oku; puan tablosu ve fikstür aynı pageProps içinde bulunur.
    const leagueSlug = dataLeagueId === 71 ? "super-lig" : "";
    if (leagueSlug) {
      const pageResponse = await fetch(`https://www.fotmob.com/leagues/${dataLeagueId}/table/${leagueSlug}`, {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": UA,
          Referer: "https://www.fotmob.com/"
        },
        redirect: "follow",
        signal: AbortSignal.timeout(20000)
      });
      if (pageResponse.ok) {
        const html = await pageResponse.text();
        const script = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\\s\\S]*?)<\\/script>/i);
        if (script?.[1]) {
          try {
            const nextData = JSON.parse(script[1]);
            const pageProps = nextData?.props?.pageProps;
            const pageTables = Array.isArray(pageProps?.table) ? pageProps.table : [];
            const validTables = pageTables.flatMap((block: any) => {
              const blockData = block?.data;
              if (blockData?.table && typeof blockData.table === "object") return [{ data: blockData }];
              if (Array.isArray(blockData?.tables)) {
                return blockData.tables.map((table: any) => ({
                  data: { table: table.table, tableName: table.leagueName || table.name, leagueName: table.leagueName || table.name }
                }));
              }
              return [];
            }).filter((group: any) => Array.isArray(group?.data?.table?.all));
            if (pageProps?.details && validTables.length) {
              data = {
                details: pageProps.details,
                table: validTables,
                fixtures: pageProps.fixtures || {},
                stats: pageProps.stats || {},
                allAvailableSeasons: pageProps.allAvailableSeasons || []
              };
            }
          } catch {
            // Bozuk veya beklenmeyen SSR verisinde mevcut yedek akışa devam et.
          }
        }
      }
    }

    // SSR sayfası tabloyu vermediyse eski uç noktaları yedek olarak dene.
    const requestJson = async (url: string) => {
      const response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": UA, Referer: "https://www.fotmob.com/" },
        signal: AbortSignal.timeout(18000)
      });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("json")) {
        return { data: null, status: response.status };
      }
      return { data: await response.json(), status: response.status };
    };
    const failures: string[] = [];
    const compactTable = data ? { data: null, status: 200 } : await requestJson(`https://www.fotmob.com/api/data/tltable?leagueId=${encodeURIComponent(String(dataLeagueId))}`);
    if (!data) data = compactTable.data;
    if (!data) failures.push(`tltable HTTP ${compactTable.status}`);

    if (!data) {
      const tableFileUrl = `http://data.fotmob.com/tables.ext.${dataLeagueId}.fot.gz`;
      const tableFile = await requestJson(`https://www.fotmob.com/api/data/table?url=${encodeURIComponent(tableFileUrl)}`);
      data = tableFile.data;
      if (!data) failures.push(`table HTTP ${tableFile.status}`);
    }

    if (!data) {
      const leaguePage = await requestJson(`https://www.fotmob.com/api/data/leagues?id=${encodeURIComponent(String(dataLeagueId))}&tab=table&type=league&timeZone=Europe%2FIstanbul`);
      data = leaguePage.data;
      if (!data) failures.push(`leagues HTTP ${leaguePage.status}`);
    }

    if (!data) {
      return res.status(502).json({ error: `FotMob puan tablosu alınamadı. Denenen uç noktalar: ${failures.join(", ")}.` });
    }
    const tableSource = Array.isArray(data) ? data
      : Array.isArray(data?.table) ? data.table
      : Array.isArray(data?.data) ? data.data
      : data?.data?.table ? [data.data]
      : data?.table?.all ? [{ data: { table: data.table, leagueName: data.leagueName } }]
      : [];
    const allFixtures = Array.isArray(data?.fixtures?.allMatches) ? data.fixtures.allMatches : [];
    const tableGroups = tableSource.map((group: any) => {
      const rawTable = group?.data?.table || group?.table || {};
      const normalizeRows = (items: any[]) => items.map((row: any) => {
        const teamId = Number(row?.id) || null;
        const teamName = String(row?.name || row?.shortName || "");
        const recentForm = allFixtures
          .filter((match: any) => {
            if (!match?.status?.finished) return false;
            const homeId = Number(match?.home?.id || match?.homeTeam?.id) || null;
            const awayId = Number(match?.away?.id || match?.awayTeam?.id) || null;
            const homeName = String(match?.home?.name || match?.homeTeam?.name || "").toLocaleLowerCase();
            const awayName = String(match?.away?.name || match?.awayTeam?.name || "").toLocaleLowerCase();
            return teamId ? homeId === teamId || awayId === teamId
              : teamName.toLocaleLowerCase() === homeName || teamName.toLocaleLowerCase() === awayName;
          })
          .map((match: any) => {
            const scoreParts = String(match?.status?.scoreStr || "").match(/(\d+)\s*[-–:]\s*(\d+)/);
            const homeScore = match?.home?.score != null && Number.isFinite(Number(match.home.score)) ? Number(match.home.score) : scoreParts ? Number(scoreParts[1]) : null;
            const awayScore = match?.away?.score != null && Number.isFinite(Number(match.away.score)) ? Number(match.away.score) : scoreParts ? Number(scoreParts[2]) : null;
            if (homeScore === null || awayScore === null) return null;
            const homeId = Number(match?.home?.id || match?.homeTeam?.id) || null;
            const isHome = teamId ? homeId === teamId
              : String(match?.home?.name || match?.homeTeam?.name || "").toLocaleLowerCase() === teamName.toLocaleLowerCase();
            const scored = isHome ? homeScore : awayScore;
            const conceded = isHome ? awayScore : homeScore;
            return { date: String(match?.status?.utcTime || ""), result: scored > conceded ? "G" : scored < conceded ? "Y" : "B" };
          })
          .filter(Boolean)
          .sort((a: any, b: any) => b.date.localeCompare(a.date))
          .slice(0, 5)
          .map((item: any) => item.result)
          .reverse();
        return { ...row, recentForm };
      });
      const all = normalizeRows(Array.isArray(rawTable.all) ? rawTable.all : []);
      return {
        name: group?.data?.tableName || group?.data?.leagueName || group?.data?.ccode || data?.details?.name || data?.leagueName || "Puan durumu",
        table: {
          all,
          home: normalizeRows(Array.isArray(rawTable.home) ? rawTable.home : []),
          away: normalizeRows(Array.isArray(rawTable.away) ? rawTable.away : [])
        },
        rows: all
      };
    }).filter((group: any) => group.table.all.length);
    const upcoming = allFixtures.filter((match: any) => !match?.status?.finished && !match?.status?.cancelled)
      .sort((a: any, b: any) => String(a?.status?.utcTime || "").localeCompare(String(b?.status?.utcTime || "")));
    const recent = allFixtures.filter((match: any) => match?.status?.finished)
      .sort((a: any, b: any) => String(b?.status?.utcTime || "").localeCompare(String(a?.status?.utcTime || "")));
    const fixtureList = (upcoming.length ? upcoming : recent).slice(0, 12);
    // FotMob leaderboard payloads can expose ranked entries as topThree,
    // top, players, values, or a single participant object. Normalize all
    // observed shapes instead of silently dropping valid leaderboards.
    const rawPlayers = data?.stats?.players;
    const playerCategories: any[] = Array.isArray(rawPlayers)
      ? rawPlayers
      : rawPlayers && typeof rawPlayers === "object"
        ? Object.entries(rawPlayers).map(([header, value]) => ({ header, ...(value && typeof value === "object" ? value as object : { topThree: value }) }))
        : [];
    const playerLeaders = playerCategories.map((item: any) => {
      const header = String(item?.header || item?.name || item?.title || item?.stat?.name || "");
      const ranked = item?.topThree ?? item?.top ?? item?.players ?? item?.values
        ?? (item?.participant || item?.player ? [item] : []);
      const entries = Array.isArray(ranked) ? ranked : [];
      const topThree = entries.slice(0, 3).map((entry: any) => {
        const participant = entry?.participant || entry?.player || entry;
        const statValue = entry?.value ?? entry?.statValue ?? entry?.stat?.value
          ?? participant?.value ?? participant?.stat?.value ?? null;
        return {
          id: participant?.id ?? entry?.id ?? null,
          name: participant?.name ?? entry?.name ?? "",
          teamId: participant?.teamId ?? entry?.teamId ?? participant?.team?.id ?? null,
          teamName: participant?.teamName ?? entry?.teamName ?? participant?.team?.name ?? "",
          value: statValue
        };
      }).filter((player: any) => player.name);
      return { header, topThree };
    }).filter((item: any) => item.topThree.length);
    const seasons = Array.isArray(data?.allAvailableSeasons) ? data.allAvailableSeasons :
      Array.isArray(data?.seasons) ? data.seasons.map((item: any) => typeof item === "string" ? item : item?.seasonName || item?.name).filter(Boolean) : [];
    return res.status(200).json({
      source: "FotMob",
      leagueId: Number(leagueId),
      dataLeagueId,
      details: data?.details ? { id: data.details.id, name: data.details.name, selectedSeason: data.details.selectedSeason, country: data.details.country, leagueColor: data.details.leagueColor } : (tableSource[0]?.data?.leagueName ? { id: dataLeagueId, name: tableSource[0].data.leagueName } : null),
      seasons,
      tableGroups,
      fixtures: fixtureList,
      stats: { players: playerLeaders }
    });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "Lig verisi alınamadı." });
  }
}
