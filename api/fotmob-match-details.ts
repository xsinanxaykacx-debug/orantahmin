type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };

const HEADERS = {
  Accept: "application/json, text/plain, */*",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36",
  Referer: "https://www.fotmob.com/"
};

export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = Array.isArray(req.query.matchId) ? req.query.matchId[0] : req.query.matchId;
  const matchId = String(raw || "");
  if (!/^\\d{5,12}$/.test(matchId)) return res.status(400).json({ error: "Geçersiz FotMob maç kimliği." });

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=900");
  try {
    const response = await fetch(`https://www.fotmob.com/api/data/matchDetails?matchId=${encodeURIComponent(matchId)}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) return res.status(response.status).json({ error: `FotMob maç verisi alınamadı (HTTP ${response.status}).` });
    const payload = await response.json();
    if (!payload?.general || !payload?.content) return res.status(502).json({ error: "FotMob maç detay yanıtı beklenen formatta değil." });
    return res.status(200).json({ source: "FotMob", matchId, data: payload });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "FotMob maç detayları alınamadı." });
  }
}
