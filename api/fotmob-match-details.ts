type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };

const HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36"
};

function readPageData(html: string): any | null {
  const script = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\\s\\S]*?)<\\/script>/i);
  if (!script?.[1]) return null;
  try {
    const nextData = JSON.parse(script[1]);
    const pageProps = nextData?.props?.pageProps;
    if (!pageProps || typeof pageProps !== "object") return null;
    const data = pageProps.match || pageProps.matchDetails || pageProps;
    return data?.general ? data : null;
  } catch {
    return null;
  }
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = Array.isArray(req.query.matchId) ? req.query.matchId[0] : req.query.matchId;
  const matchId = String(raw || "");
  if (!/^\\d{5,12}$/.test(matchId)) return res.status(400).json({ error: "Geçersiz FotMob maç kimliği." });

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=900");
  try {
    // FotMob now hydrates some match data through signed internal requests.
    // The canonical match page can still expose pre-rendered match data in __NEXT_DATA__.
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
        error: "FotMob maç sayfası açıldı ancak sunucu tarafında maç JSON verisi bulunamadı. Bu maçın verileri tarayıcıda imzalı istekle yükleniyor."
      });
    }
    return res.status(200).json({ source: "FotMob", matchId, data });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "FotMob maç detayları alınamadı." });
  }
}
