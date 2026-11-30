import type { BulletinMatch } from "../types/match";
import { FotmobMatchData } from "./FotmobMatchData";

type Match = BulletinMatch & { sourceRecords: BulletinMatch[]; liveMinute?: string | null };

export function MatchOverviewData({ match }: { match: Match }) {
  return (
    <div className="match-overview-data">
      <FotmobMatchData match={match} />
    </div>
  );
}
