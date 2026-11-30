type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };

const HEADERS = {
  Accept: "application/json",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36",
  Referer: "https://www.fotmob.com/"
};

const cache = new Map<string, { expires: number; payload: unknown }>();
function norm(value: unknown): string {
  return String(value || "").toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, "");
}
function addTeam(target: Map<number, { id: number; name: string; logo: string }>, team: any) {
  const id = Number(team?.id);
  const name = String(team?.name || team?.shortName || "").trim();
  if (!Number.isSafeInteger(id) || id <= 0 || !name) return;
  target.set(id, { id, name, logo: `https://images.fotmob.com/image_resources/logo/teamlogo/${id}.png` });
}
export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = Array.isArray(req.query.date) ? req.query.date[0] : req.query.date;
  const date = String(raw || "");
  if (!/^\\d{8}$/.test(date)) return res.status(400).json({ error: "Geçersiz tarih." });
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=86400");
  const cached = cache.get(date);
  if (cached && cached.expires > Date.now()) return res.status(200).json(cached.payload);
  try {
    const headers = HEADERS;
    const matchesResponse = await fetch(`https://www.fotmob.com/api/data/matches?date=${date}`, {
      headers, signal: AbortSignal.timeout(20000)
    });
    if (!matchesResponse.ok) return res.status(matchesResponse.status).json({ error: `FotMob maç kataloğu alınamadı (HTTP ${matchesResponse.status}).` });
    const matchPayload = await matchesResponse.json();
    const leagues = Array.isArray(matchPayload?.leagues) ? matchPayload.leagues : [];
    const teams = new Map<number, { id: number; name: string; logo: string }>();
    for (const league of leagues) {
      for (const match of league?.matches || []) {
        addTeam(teams, match?.home);
        addTeam(teams, match?.away);
      }
    }
    const leagueIds = [...new Set(leagues.map((league: any) => Number(league?.id ?? league?.primaryId ?? league?.tournament?.id)).filter((id: number) => Number.isSafeInteger(id) && id > 0))];
    const leagueResults = await Promise.all(leagueIds.map(async id => {
      try {
        const response = await fetch(`https://www.fotmob.com/api/data/leagues?id=${id}`, {
          headers, signal: AbortSignal.timeout(20000)
        });
        if (!response.ok) return { id, error: response.status, teams: [] as any[] };
        const payload = await response.json();
        const rows: any[] = [];
        for (const table of Array.isArray(payload?.table) ? payload.table : []) {
          const data = table?.data || table;
          const all = data?.table?.all || data?.table?.overall || [];
          rows.push(...all);
        }
        return { id, teams: rows };
      } catch {
        return { id, teams: [] as any[] };
      }
    }));
    let tableTeamCount = 0;
    for (const league of leagueResults) {
      for (const team of league.teams) {
        const before = teams.size;
        addTeam(teams, team);
        if (teams.size > before) tableTeamCount++;
      }
    }
    const payload = {
      source: "FotMob",
      date,
      teamCount: teams.size,
      tableTeamCount,
      leagueCount: leagueIds.length,
      teams: [...teams.values()]
    };
    cache.set(date, { expires: Date.now() + 6 * 60 * 60 * 1000, payload });
    return res.status(200).json(payload);
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "FotMob lig takımları alınamadı." });
  }
}
