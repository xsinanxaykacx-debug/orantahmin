type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };

const HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36"
};

function extractMatchData(pageProps: any): any | null {
  const candidates = [
    pageProps?.match,
    pageProps?.matchDetails,
    pageProps?.data?.match,
    pageProps?.data?.matchDetails,
    pageProps?.data,
    pageProps
  ];
  for (const candidate of candidates) {
    if (candidate && typeof candidate === "object" && candidate.general && (candidate.content || candidate.header)) {
      return candidate;
    }
  }
  return null;
}

function readPageData(html: string): any | null {
  const script = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!script?.[1]) return null;
  try {
    const nextData = JSON.parse(script[1]);
    const pageProps = nextData?.props?.pageProps;
    if (!pageProps || typeof pageProps !== "object") return null;
    return extractMatchData(pageProps);
  } catch {
    return null;
  }
}

function describeSections(data: any) {
  const content = data?.content || {};
  const stats = content?.stats?.Periods || {};
  const facts = content?.matchFacts || {};
  return {
    general: Boolean(data?.general),
    header: Boolean(data?.header),
    venue: Boolean(facts?.infoBox?.Stadium || facts?.infoBox?.stadium || data?.general?.venue),
    referee: Boolean(facts?.infoBox?.Referee || facts?.infoBox?.referee || data?.general?.referee),
    weather: Boolean(content?.weather),
    teamForm: Array.isArray(facts?.teamForm) && facts.teamForm.length > 0,
    headToHead: Boolean(content?.h2h),
    lineups: Boolean(content?.lineup),
    events: Boolean(facts?.events?.events?.length || data?.header?.events?.length),
    stats: Object.values(stats).some((period: any) => Array.isArray(period?.stats) && period.stats.length > 0),
    playerStats: Boolean(content?.playerStats && Object.keys(content.playerStats).length),
    shotmap: Boolean(content?.shotmap?.shots?.length),
    momentum: Boolean(content?.momentum || facts?.momentum)
  };
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = Array.isArray(req.query.matchId) ? req.query.matchId[0] : req.query.matchId;
  const matchId = String(raw || "");
  if (!/^\d{5,12}$/.test(matchId)) return res.status(400).json({ error: "Geçersiz FotMob maç kimliği." });

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=900");
  try {
    const response = await fetch(`https://www.fotmob.com/match/${encodeURIComponent(matchId)}`, {
      headers: HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) return res.status(response.status).json({ error: `FotMob maç sayfası alınamadı (HTTP ${response.status}).` });
    const html = await response.text();
    const data = readPageData(html);
    if (!data) {
      return res.status(502).json({
        error: "FotMob maç sayfası açıldı ancak gömülü maç verisi bulunamadı. Bazı maçlarda FotMob veriyi yalnızca istemci tarafında yüklüyor.",
        matchId,
        finalUrl: response.url,
        htmlBytes: new TextEncoder().encode(html).length
      });
    }
    return res.status(200).json({
      source: "FotMob",
      matchId,
      finalUrl: response.url,
      fetchedAt: new Date().toISOString(),
      sections: describeSections(data),
      data
    });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "FotMob maç detayları alınamadı." });
  }
}
