import { useEffect, useMemo, useState } from "react";
import type { BulletinMatch } from "../types/match";
import { IDDAA_LEAGUES } from "../lib/iddaaLeagues";
import { readStandingsRows, readStandingsStat, readStandingsGoals } from "../lib/iddaaStandings";

type Match = BulletinMatch & { sourceRecords: BulletinMatch[]; liveMinute?: string | null };
type Payload = { data?: Record<string, any>; feedErrors?: Record<string, string> };
const arr = (v: any): any[] => Array.isArray(v) ? v : [];
const vals = (v: any): any[] => Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : [];
const pick = (...v: any[]) => v.find(x => x !== undefined && x !== null && x !== "");
const str = (v: any) => typeof v === "string" || typeof v === "number" ? String(v) : "";
const objName = (v: any) => str(pick(v?.name, v?._name, v?.fullname, v?.teamname, v));
const norm = (v: string) => v.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g,"i").replace(/[^a-z0-9]+/g," ").trim();
const fixtureTeam = (m: any, side: "home"|"away") => {
  const event = pick(m?.sport_event,m?.event,m), competitors = arr(event?.competitors);
  return pick(m?.teams?.[side],m?.[side]?.team,m?.[side],m?.[side === "home" ? "_home" : "_away"],m?.[side === "home" ? "team1" : "team2"],competitors.find((x:any)=>str(x?.qualifier).toLowerCase()===side),competitors[side==="home"?0:1],{});
};
const fixtureScore = (m:any, side:"home"|"away") => {
  const i=side==="home"?0:1, st=pick(m?.sport_event_status,m?.status,{});
  return pick(m?.[side]?.score,m?.[side]?.goals,m?.[side==="home"?"_homescore":"_awayscore"],m?.[side==="home"?"homeScore":"awayScore"],m?.result?.[side],m?.result?.[i],st?.[side==="home"?"home_score":"away_score"],m?.scores?.[i]?.score);
};
const dateOf = (m:any) => {
  const raw=pick(m?._dt?.uts,m?.date,m?._dt,m?.datetime,m?.starttime,m?.time,m?.sport_event?.start_time);
  if(raw==null)return "";
  const n=Number(raw), d=typeof raw==="number"||/^\d{10,13}$/.test(String(raw))?new Date(n<1e12?n*1000:n):new Date(String(raw));
  return Number.isNaN(d.getTime())?str(raw):d.toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul",day:"2-digit",month:"2-digit",year:"2-digit"});
};
function FormDots({ value }: { value:any }) {
  const raw=arr(value).length?arr(value).map((x:any)=>str(pick(x?.value,x?.result,x))).join(""):str(value);
  const items=raw.toUpperCase().split("").filter(x=>"WDLGBMY".includes(x)).slice(-5);
  return <span className="match-overview-form">{items.map((x,i)=>{const r=x==="W"||x==="G"?"G":x==="D"||x==="B"?"B":"M";return <i key={i} className={"league-form-"+r.toLowerCase()}>{r}</i>;})}{!items.length?"—":null}</span>;
}
export function MatchOverviewData({match}:{match:Match}) {
  const league = useMemo(()=>{
    const id=Number(pick(match.fields.competitionId,match.fields.tournamentId,match.fields.groupId));
    if(Number.isFinite(id)){const found=IDDAA_LEAGUES.find(x=>x.id===id);if(found)return found;}
    const label=norm(str(pick(match.fields.competitionName,match.fields.leagueCode)));
    return IDDAA_LEAGUES.find(x=>norm(x.name)===label || norm(x.slug.replace(/-/g," "))===label) || null;
  },[match.fields]);
  const [payload,setPayload]=useState<Payload|null>(null);
  const [loading,setLoading]=useState(false);
  const [mode,setMode]=useState<"total"|"home"|"away">("total");
  useEffect(()=>{
    if(!league){setPayload(null);return;}
    const controller=new AbortController();setLoading(true);
    fetch("/api/iddaa?resource=league&seasonId="+league.seasonId+"&tournamentId="+league.uniqueTournamentId+"&includeStandings="+String(league.hasStandings)+"&leagueName="+encodeURIComponent(league.name)+"&seasonName="+encodeURIComponent(league.seasonName),{signal:controller.signal})
      .then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error||"Lig verisi alınamadı");return b as Payload;})
      .then(b=>{if(!controller.signal.aborted)setPayload(b);})
      .catch(()=>{if(!controller.signal.aborted)setPayload(null);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[league?.id,league?.seasonId,league?.hasStandings]);
  const data=payload?.data||{};
  const rows=useMemo(()=>readStandingsRows(data.standings,mode),[data.standings,mode]);
  const formRows=arr(data.form?.teams);
  const findForm=(teamName:string)=>{
    const key=norm(teamName);
    const row=formRows.find((r:any)=>norm(str(pick(r?.team?.name,r?.teamname,r?.name)))===key);
    return pick(row?.form?.total,row?.form?.last5,row?.form,row?.last5,row?.recentform);
  };
  const resultRows=vals(data.results?.matches||data.results?.events||data.results?.data?.matches||data.results);
  const recent=resultRows.filter((r:any)=>{
    const h=objName(fixtureTeam(r,"home")),a=objName(fixtureTeam(r,"away"));
    return norm(h)===norm(match.homeName||"")||norm(a)===norm(match.homeName||"")||norm(h)===norm(match.awayName||"")||norm(a)===norm(match.awayName||"");
  }).sort((a:any,b:any)=>dateOf(b).localeCompare(dateOf(a))).slice(0,10);
  const stat=(r:any,keys:string[],label:string)=>str(readStandingsStat(r,mode,keys,label))||"—";
  return <div className="match-overview-data">
    <section className="info-card">
      <div className="card-heading"><span>TAKIM FORMU</span><small>{league?.name||"İddaa lig verisi"}</small></div>
      <div className="match-overview-forms"><div><b>{match.homeName}</b><FormDots value={findForm(match.homeName||"")}/></div><div><b>{match.awayName}</b><FormDots value={findForm(match.awayName||"")}/></div></div>
      {!league?<p className="match-overview-note">Bu maçın lig kimliği eşleştirilemediği için lig istatistikleri bulunamadı.</p>:loading?<p className="match-overview-note">İddaa istatistikleri yükleniyor…</p>:null}
    </section>
    {league?.hasStandings?<section className="info-card">
      <div className="card-heading"><span>PUAN DURUMU</span><small>{league.seasonName}</small></div>
      <div className="iddaa-subtabs match-overview-modes">{(["total","home","away"] as const).map((v,i)=><button type="button" key={v} className={mode===v?"active":""} onClick={()=>setMode(v)}>{["Genel","İç saha","Dış saha"][i]}</button>)}</div>
      {rows.length?<div className="league-table-scroll"><table className="league-table iddaa-standings-table"><thead><tr><th>#</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG:YG</th><th>Av</th><th>P</th></tr></thead><tbody>{rows.map((r:any,i:number)=>{
        const t=pick(r?.team,r?.participant,r?.competitor,r?.["Takım"],{}),name=objName(t)||str(r?.teamname)||"Takım",[gf,ga]=readStandingsGoals(r,mode);
        return <tr key={name}><td>{i+1}</td><td>{name}</td><td>{stat(r,["played","matches","matchplayed","_played"],"O")}</td><td>{stat(r,["won","wins","win"],"G")}</td><td>{stat(r,["drawn","draws","draw"],"B")}</td><td>{stat(r,["lost","losses","loss"],"M")}</td><td>{gf==null&&ga==null?"—":str(gf)+":"+str(ga)}</td><td>{stat(r,["goalsdiff","goaldifference","goal_diff"],"Av")}</td><td><b>{stat(r,["points","pts"],"P")}</b></td></tr>;
      })}</tbody></table></div>:<p className="match-overview-note">Puan durumu verisi bulunamadı.</p>}
    </section>:null}
    <section className="info-card">
      <div className="card-heading"><span>SON MAÇLAR</span><small>İddaa sezon sonuçları</small></div>
      {recent.length?<div className="match-overview-results">{recent.map((r:any,i:number)=>{
        const h=objName(fixtureTeam(r,"home"))||"Ev sahibi",a=objName(fixtureTeam(r,"away"))||"Deplasman",hs=fixtureScore(r,"home"),as=fixtureScore(r,"away");
        return <div key={i}><small>{dateOf(r)}</small><span>{h} – {a}</span><b>{hs==null||as==null?"—":hs+" : "+as}</b></div>;
      })}</div>:<p className="match-overview-note">{loading?"Son maçlar yükleniyor…":"İddaa kaynağında bu takımların son maçları bulunamadı."}</p>}
    </section>
    <section className="info-card">
      <div className="card-heading"><span>İKİLİ REKABET VE ORTAK RAKİPLER</span><small>Doğrulanmış veri</small></div>
      <p className="match-overview-note">İddaa'nın mevcut lig akışında bu maç için H2H ve ortak rakiplerin tam geçmiş verisi sağlanmıyor. Bu alanlar doğrulanabilir kaynak verisi gelene kadar gösterilmiyor.</p>
    </section>
  </div>;
}
