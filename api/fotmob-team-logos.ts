type Req = { method?: string; query: Record<string, string | string[] | undefined> };
type Res = { setHeader(name: string, value: string): void; status(code: number): Res; json(body: unknown): Res };

const HEADERS = {
  Accept: "application/json",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36",
  Referer: "https://www.fotmob.com/"
};

export default async function handler(req: Req, res: Res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const raw = Array.isArray(req.query.date) ? req.query.date[0] : req.query.date;
  const date = String(raw || "");
  if (!/^\\d{8}$/.test(date)) return res.status(400).json({ error: "Geçersiz tarih." });
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=86400");
  try {
    const response = await fetch(`https://www.fotmob.com/api/data/matches?date=${date}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return res.status(response.status).json({ error: `FotMob maç/takım kataloğu alınamadı (HTTP ${response.status}).` });
    const payload = await response.json();
    const teams = new Map<number, { id: number; name: string; logo: string }>();
    for (const league of payload?.leagues || []) {
      for (const match of league?.matches || []) {
        for (const team of [match?.home, match?.away]) {
          const id = Number(team?.id);
          const name = String(team?.name || "").trim();
          if (!Number.isSafeInteger(id) || id <= 0 || !name) continue;
          teams.set(id, { id, name, logo: `https://images.fotmob.com/image_resources/logo/teamlogo/${id}.png` });
        }
      }
    }
    return res.status(200).json({ source: "FotMob", date, teamCount: teams.size, teams: [...teams.values()] });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : "FotMob takım logoları alınamadı." });
  }
}
