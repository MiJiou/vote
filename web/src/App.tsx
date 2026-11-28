import { Suspense, lazy, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { NATION, api, useLive, useStreamStatus } from './api';
import type { AreaRow, Cand, Compare, ContestSummary, Drill, ElectionInfo, Summary, Totals } from './api';
import { dateLabel, num, pct, time } from './format';
import { TaiwanMap } from './components/TaiwanMap';
import {
  AreaTable, AreaTooltip, CandidateCards, LeadTag, OTHER_COLOR, ProgressText, RankedRows, ShareBar, Stats, StatusBadge, Swatch,
  doneLabel, leaderOf, progressOf, ranked,
} from './components/results';

const ReportPage = lazy(() => import('./pages/ReportPage'));
const TvPage = lazy(() => import('./pages/TvPage'));
const AdminPage = lazy(() => import('./admin/AdminPage'));

export function App() {
  return (
    <Suspense fallback={<p className="page muted">載入中…</p>}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/e/:id" element={<ElectionPage />} />
        <Route path="/e/:id/tv" element={<TvPage />} />
        <Route path="/e/:id/c/:cid/a/:code" element={<AreaPage />} />
        <Route path="/report/*" element={<ReportPage />} />
        <Route path="/admin/*" element={<AdminPage />} />
        <Route path="*" element={<Shell><p className="empty">找不到這個頁面。<Link to="/">回首頁</Link></p></Shell>} />
      </Routes>
    </Suspense>
  );
}

// ---------- 版面 ----------

export function Shell({ children, election, updatedAt }: { children: ReactNode; election?: ElectionInfo; updatedAt?: string | null }) {
  const streaming = useStreamStatus();
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">✓</span>
          即時開票看板
        </Link>
        {election && (
          <div className="topbar-status">
            {election.status === 'live' && (
              <span className={`conn ${streaming ? 'is-on' : ''}`}>
                <span className="conn-dot" aria-hidden="true" />
                {streaming ? '即時更新中' : '重新連線中…'}
              </span>
            )}
            {updatedAt && <span className="muted">最後更新 {time(updatedAt)}</span>}
          </div>
        )}
      </header>
      <main className="page">{children}</main>
      <footer className="footer">
        <p>
          {election?.sourceNote ? `${election.sourceNote}。` : ''}
          本看板為非官方統計，正式結果以中央選舉委員會公告為準。
        </p>
        <p>
          <Link to="/report">票數回報</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/admin">管理後台</Link>
        </p>
      </footer>
    </div>
  );
}

function ElectionHeader({ election, crumbs }: { election: ElectionInfo; crumbs?: { to: string | null; label: string }[] }) {
  return (
    <div className="election-head">
      <div>
        {crumbs && (
          <nav className="crumbs" aria-label="所在位置">
            {crumbs.map((c, i) => (
              <span key={i}>
                {i > 0 && <span className="crumb-sep" aria-hidden="true">›</span>}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1>{crumbs ? crumbs[crumbs.length - 1].label : election.name}</h1>
        <p className="muted">
          {crumbs ? `${election.name} · ` : ''}
          投票日 {dateLabel(election.date)}
        </p>
      </div>
      <div className="election-actions">
        <Link className="btn btn-small" to={`/e/${election.id}/tv`}>
          轉播版面
        </Link>
        <StatusBadge status={election.status} />
      </div>
    </div>
  );
}

// ---------- 首頁 ----------

type ElectionListItem = Pick<ElectionInfo, 'id' | 'name' | 'type' | 'date' | 'status'>;

function HomePage() {
  const [list, setList] = useState<ElectionListItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<ElectionListItem[]>('/api/elections').then(setList, (e: Error) => setError(e.message));
  }, []);
  if (list?.length === 1) return <Navigate to={`/e/${list[0].id}`} replace />;
  return (
    <Shell>
      <h1>選舉開票</h1>
      {error && <p className="alert">{error}</p>}
      {!list && !error && <p className="muted">載入中…</p>}
      {list && !list.length && (
        <div className="empty">
          <p>目前沒有公開的選舉。</p>
          <p className="muted">
            請到<Link to="/admin">管理後台</Link>建立選舉，並把狀態設為「開票中」。
          </p>
        </div>
      )}
      <ul className="election-list">
        {list?.map((e) => (
          <li key={e.id}>
            <Link to={`/e/${e.id}`} className="card election-item">
              <div>
                <div className="election-name">{e.name}</div>
                <div className="muted">
                  {e.type === 'president' ? '總統副總統選舉' : e.name.includes('議員') ? '直轄市議員、縣市議員選舉' : '直轄市長、縣市長選舉'} · {dateLabel(e.date)}
                </div>
              </div>
              <StatusBadge status={e.status} />
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

// ---------- 選舉主畫面 ----------

function ElectionPage() {
  const id = Number(useParams().id);
  const [search] = useSearchParams();
  const { data, error } = useLive<Summary>(Number.isInteger(id) ? `/api/elections/${id}/summary` : null, id);
  if (error && !data) return <Shell><p className="alert">{error}</p></Shell>;
  if (!data) return <Shell><p className="muted">載入中…</p></Shell>;
  // 管理員把預設版面設為「轉播版面」時，公開連結直接開轉播版面（網址加 ?detail=1 可看詳細看板）。
  if (data.election.tv.defaultView === 'tv' && !search.has('detail')) return <Navigate to={`/e/${id}/tv`} replace />;
  const national = data.contests.length === 1 && data.contests[0].areaCode === NATION;
  return (
    <Shell election={data.election} updatedAt={data.updatedAt}>
      <ElectionHeader election={data.election} />
      {error && <p className="alert">更新失敗（{error}），畫面顯示的是上一次取得的數字。</p>}
      {!data.contests.length ? (
        <p className="empty">這場選舉還沒有設定選舉區。</p>
      ) : national ? (
        <NationalView election={data.election} contest={data.contests[0]} />
      ) : data.contests.some((c) => (c.seats ?? 1) > 1) ? (
        <CouncilView election={data.election} contests={data.contests} />
      ) : (
        <ContestsView election={data.election} contests={data.contests} />
      )}
    </Shell>
  );
}

const areaLink = (electionId: number, contestId: number, code: string) => `/e/${electionId}/c/${contestId}/a/${code}`;

/** 全國單一選舉區（總統大選）。 */
function NationalView({ election, contest }: { election: ElectionInfo; contest: ContestSummary }) {
  const navigate = useNavigate();
  const final = election.status === 'final';
  const rows = contest.children ?? [];
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const candById = new Map(contest.candidates.map((c) => [c.id, c]));
  if (!contest.candidates.length) return <p className="empty">尚未設定候選人。</p>;
  return (
    <>
      <CandidateCards candidates={contest.candidates} totals={contest.totals} lead={final ? 'win' : 'lead'} />
      <section className="card block">
        <h2 className="block-title">得票率</h2>
        <ShareBar candidates={contest.candidates} totals={contest.totals} />
      </section>
      <Stats totals={contest.totals} unitLevel={election.unitLevel} />
      <div className="split">
        <section className="card block">
          <h2 className="block-title">各縣市領先情形</h2>
          <Legend candidates={contest.candidates} />
          <TaiwanMap
            ariaLabel="各縣市領先候選人地圖"
            fill={(code) => {
              const t = byCode.get(code)?.totals;
              return t?.leaderId != null ? (candById.get(t.leaderId)?.color ?? null) : null;
            }}
            name={(code) => byCode.get(code)?.name ?? code}
            tooltip={(code) => {
              const row = byCode.get(code);
              return <AreaTooltip title={row?.name ?? code} candidates={contest.candidates} totals={row?.totals ?? null} final={final} note={<ProgressNote totals={row?.totals} unitLevel={election.unitLevel} />} />;
            }}
            onSelect={(code) => navigate(areaLink(election.id, contest.id, code))}
          />
        </section>
        <section className="card block">
          <h2 className="block-title">各縣市得票</h2>
          <AreaTable rows={rows} candidates={contest.candidates} firstColumn="縣市" unitLevel={election.unitLevel} final={final} linkOf={(r) => areaLink(election.id, contest.id, r.code)} />
        </section>
      </div>
    </>
  );
}

function ProgressNote({ totals, unitLevel }: { totals?: Totals; unitLevel: ElectionInfo['unitLevel'] }) {
  if (!totals || totals.done || !totals.valid) return null;
  const p = progressOf(totals, unitLevel);
  return (
    <div className="tip-note">
      已開出 {num(p.done)} / {num(p.total)} {p.label}
    </div>
  );
}

function Legend({ candidates, withEmpty = true }: { candidates: Cand[]; withEmpty?: boolean }) {
  return (
    <ul className="legend">
      {candidates.map((c) => (
        <li key={c.id}>
          <Swatch color={c.color} />
          {c.name}
        </li>
      ))}
      {withEmpty && (
        <li>
          <span className="swatch swatch-empty" aria-hidden="true" />
          尚未開出／平手
        </li>
      )}
    </ul>
  );
}

/** 多個選舉區（縣市長選舉）：各縣市各自一場。 */
function ContestsView({ election, contests }: { election: ElectionInfo; contests: ContestSummary[] }) {
  const navigate = useNavigate();
  const final = election.status === 'final';
  const byCounty = new Map(contests.map((c) => [c.areaCode, c]));

  // 各政黨目前領先（或當選）的縣市數。
  const parties = new Map<string, { party: string; color: string; count: number }>();
  let undecided = 0;
  let doneCount = 0;
  for (const c of contests) {
    if (c.totals.done) doneCount++;
    const lead = leaderOf(c.candidates, c.totals);
    if (!lead) {
      undecided++;
      continue;
    }
    const key = !lead.party.trim() || /無黨籍|未經政黨推薦/.test(lead.party) ? '無黨籍' : lead.party;
    const hit = parties.get(key);
    if (hit) hit.count++;
    else parties.set(key, { party: key, color: lead.color, count: 1 });
  }
  const tally = [...parties.values()].sort((a, b) => b.count - a.count);

  return (
    <>
      <section className="card block">
        <h2 className="block-title">
          各政黨{final ? '當選' : '領先'}縣市數
          <span className="block-side">
            {doneCount} / {contests.length} 縣市{final ? '開票完成' : contests.some((c) => c.totals.done && c.totals.stationsTotal === null) ? '已回報' : '已全部開出'}
          </span>
        </h2>
        {tally.length ? (
          <>
            <div className="sharebar" role="img" aria-label={tally.map((t) => `${t.party} ${t.count} 縣市`).join('、')}>
              {tally.map((t) => (
                <span key={t.party} className="seg" style={{ flexGrow: t.count, background: t.color }}>
                  <span className="seg-label">{t.count}</span>
                </span>
              ))}
              {undecided > 0 && (
                <span className="seg seg-empty" style={{ flexGrow: undecided }}>
                  <span className="seg-label">{undecided}</span>
                </span>
              )}
            </div>
            <ul className="legend">
              {tally.map((t) => (
                <li key={t.party}>
                  <Swatch color={t.color} />
                  {t.party} <strong>{t.count}</strong>
                </li>
              ))}
              {undecided > 0 && (
                <li>
                  <span className="swatch swatch-empty" aria-hidden="true" />
                  尚未開出／平手 <strong>{undecided}</strong>
                </li>
              )}
            </ul>
          </>
        ) : (
          <p className="muted">尚未開出</p>
        )}
      </section>
      <div className="split">
        <section className="card block">
          <h2 className="block-title">各縣市{final ? '當選' : '領先'}者</h2>
          <TaiwanMap
            ariaLabel="各縣市領先候選人地圖"
            only={new Set(contests.map((c) => c.areaCode))}
            fill={(code) => {
              const c = byCounty.get(code);
              return c ? (leaderOf(c.candidates, c.totals)?.color ?? null) : null;
            }}
            name={(code) => byCounty.get(code)?.areaName ?? code}
            tooltip={(code) => {
              const c = byCounty.get(code);
              return c ? <AreaTooltip title={c.areaName} candidates={c.candidates} totals={c.totals} final={final} note={<ProgressNote totals={c.totals} unitLevel={election.unitLevel} />} /> : null;
            }}
            onSelect={(code) => {
              const c = byCounty.get(code);
              if (c) navigate(areaLink(election.id, c.id, code));
            }}
          />
          <p className="muted small">顏色為各縣市領先候選人的代表色；灰色表示尚未開出或平手。</p>
        </section>
        <section className="contest-grid" aria-label="各縣市選情">
          {contests.map((c) => (
            <ContestCard key={c.id} election={election} contest={c} final={final} />
          ))}
        </section>
      </div>
    </>
  );
}

function ContestCard({ election, contest, final }: { election: ElectionInfo; contest: ContestSummary; final: boolean }) {
  const t = contest.totals;
  const top = ranked(contest.candidates, t).slice(0, 2);
  return (
    <Link to={areaLink(election.id, contest.id, contest.areaCode)} className="card contest-card">
      <div className="contest-head">
        <span className="contest-name">{contest.areaName}</span>
        <span className="muted small">
          {t.done ? doneLabel(t, final) : t.valid ? <>已開出 <ProgressText totals={t} unitLevel={election.unitLevel} final={final} /></> : '尚未開出'}
        </span>
      </div>
      {!contest.candidates.length ? (
        <p className="muted small">尚未設定候選人</p>
      ) : (
        <>
          <ul className="contest-top">
            {top.map((c) => (
              <li key={c.id}>
                <Swatch color={t.valid ? c.color : OTHER_COLOR} />
                <span className="contest-cand">{c.name}</span>
                {(c.declared || t.leaderId === c.id) && <LeadTag kind={c.declared || final ? 'win' : 'lead'} />}
                <span className="contest-votes">{t.valid ? num(t.votes[c.id] ?? 0) : '—'}</span>
                <span className="contest-pct">{t.valid ? pct(t.votes[c.id] ?? 0, t.valid, 1) : ''}</span>
              </li>
            ))}
          </ul>
          <ShareBar candidates={contest.candidates} totals={t} thin byRank />
        </>
      )}
    </Link>
  );
}

// ---------- 議員選舉：一個選舉區選出多席 ----------

/** 得票前 N 名（N = 應選席次）；還沒有票數時回傳空集合。婦女保障名額不在此計算。 */
function topSeats(c: ContestSummary): Set<number> {
  if (!c.totals.valid) return new Set();
  return new Set(ranked(c.candidates, c.totals).slice(0, c.seats ?? 1).map((k) => k.id));
}

const partyKey = (party: string) => (!party.trim() || /無黨籍|未經政黨推薦|^無$/.test(party) ? '無黨籍' : party);

function CouncilView({ election, contests }: { election: ElectionInfo; contests: ContestSummary[] }) {
  const final = election.status === 'final';
  const [search, setSearch] = useSearchParams();
  const counties: { code: string; name: string }[] = [];
  for (const c of contests) if (!counties.some((x) => x.code === c.areaCode)) counties.push({ code: c.areaCode, name: c.areaName });
  const county = counties.some((x) => x.code === search.get('county')) ? search.get('county')! : counties[0]?.code;

  // 各政黨目前得票在應選席次內（暫居當選）的席次
  const parties = new Map<string, { party: string; color: string; count: number }>();
  let seatsTotal = 0;
  let undecided = 0;
  let doneCount = 0;
  for (const c of contests) {
    seatsTotal += c.seats ?? 1;
    if (c.totals.done) doneCount++;
    const top = topSeats(c);
    undecided += (c.seats ?? 1) - top.size;
    for (const k of c.candidates) {
      if (!top.has(k.id)) continue;
      const key = partyKey(k.party);
      const hit = parties.get(key);
      if (hit) hit.count++;
      else parties.set(key, { party: key, color: key === '無黨籍' ? OTHER_COLOR : k.color, count: 1 });
    }
  }
  const tally = [...parties.values()].sort((a, b) => b.count - a.count);
  const word = final ? '當選' : '暫居當選';
  const shown = contests.filter((c) => c.areaCode === county);

  return (
    <>
      <section className="card block">
        <h2 className="block-title">
          各政黨{word}席次（共 {seatsTotal} 席）
          <span className="block-side">
            {doneCount} / {contests.length} 選舉區{final ? '開票完成' : '已全部開出'}
          </span>
        </h2>
        {tally.length ? (
          <>
            <div className="sharebar" role="img" aria-label={tally.map((t) => `${t.party} ${t.count} 席`).join('、')}>
              {tally.map((t) => (
                <span key={t.party} className="seg" style={{ flexGrow: t.count, background: t.color }}>
                  <span className="seg-label">{t.count}</span>
                </span>
              ))}
              {undecided > 0 && (
                <span className="seg seg-empty" style={{ flexGrow: undecided }}>
                  <span className="seg-label">{undecided}</span>
                </span>
              )}
            </div>
            <ul className="legend">
              {tally.map((t) => (
                <li key={t.party}>
                  <Swatch color={t.color} />
                  {t.party} <strong>{t.count}</strong>
                </li>
              ))}
              {undecided > 0 && (
                <li>
                  <span className="swatch swatch-empty" aria-hidden="true" />
                  尚未開出 <strong>{undecided}</strong>
                </li>
              )}
            </ul>
          </>
        ) : (
          <p className="muted">尚未開出</p>
        )}
        <p className="muted small">依各選舉區得票前幾名（應選席次）計算，未計入婦女保障名額；正式當選名單以中選會公告為準。</p>
      </section>
      <nav className="council-counties" aria-label="選擇縣市">
        {counties.map((x) => (
          <button
            key={x.code}
            type="button"
            className={`chip-btn${x.code === county ? ' is-on' : ''}`}
            aria-pressed={x.code === county}
            onClick={() => setSearch({ county: x.code }, { replace: true })}
          >
            {x.name}
          </button>
        ))}
      </nav>
      <section className="council-grid" aria-label="各選舉區開票結果">
        {shown.map((c) => (
          <CouncilCard key={c.id} election={election} contest={c} final={final} />
        ))}
      </section>
    </>
  );
}

function CouncilCard({ election, contest, final }: { election: ElectionInfo; contest: ContestSummary; final: boolean }) {
  const t = contest.totals;
  const top = topSeats(contest);
  const word = final || t.done ? '當選' : '暫居當選';
  return (
    <article className="card council-card">
      <div className="contest-head">
        <span className="contest-name">{contest.name.replace(contest.areaName, '')}</span>
        <span className="muted small">
          應選 {contest.seats} 席 · {t.done ? doneLabel(t, final) : t.valid ? <>已開出 <ProgressText totals={t} unitLevel={election.unitLevel} final={final} /></> : '尚未開出'}
        </span>
      </div>
      <ol className="council-list">
        {ranked(contest.candidates, t).map((c) => (
          <li key={c.id} className={top.has(c.id) ? 'is-in' : ''}>
            <span className="council-no">{c.number}</span>
            <Swatch color={c.color} />
            <span className="council-name">{c.name}</span>
            <span className="council-party muted">{partyKey(c.party)}</span>
            <span>{top.has(c.id) && <span className={`tag ${word === '當選' ? 'tag-win' : 'tag-lead'}`}>{word}</span>}</span>
            <span className="council-votes">{t.valid ? num(t.votes[c.id] ?? 0) : '—'}</span>
            <span className="council-pct">{t.valid ? pct(t.votes[c.id] ?? 0, t.valid, 1) : ''}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

// ---------- 分析：候選人強弱區、與上屆比較 ----------

const share = (t: Totals, id: number) => (t.valid ? (t.votes[id] ?? 0) / t.valid : 0);
const pp = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}`;

/** 前幾名候選人各自得票率最高與最低的幾個區（只算已有票數的區）。 */
function StrongWeak({ candidates, area, rows }: { candidates: Cand[]; area: AreaRow; rows: AreaRow[] }) {
  const counted = rows.filter((r) => r.totals.valid > 0);
  if (counted.length < 2 || !area.totals.valid) return null;
  const top = ranked(candidates, area.totals).slice(0, 3);
  const n = Math.min(3, Math.floor(counted.length / 2));
  return (
    <section className="card block">
      <h2 className="block-title">
        候選人強弱區
        <span className="block-side">依各區得票率；{counted.length} / {rows.length} 區已有票數</span>
      </h2>
      <div className="sw-grid">
        {top.map((c) => {
          const order = [...counted].sort((a, b) => share(b.totals, c.id) - share(a.totals, c.id));
          const all = share(area.totals, c.id);
          const item = (r: AreaRow) => (
            <li key={r.code}>
              <span>{r.name}</span>
              <b>{pct(r.totals.votes[c.id] ?? 0, r.totals.valid, 1)}</b>
              <span className={`sw-diff ${share(r.totals, c.id) >= all ? 'is-up' : 'is-down'}`}>{pp(share(r.totals, c.id) - all)}</span>
            </li>
          );
          return (
            <div key={c.id} className="sw-card" style={{ ['--c' as string]: c.color }}>
              <div className="sw-head">
                <Swatch color={c.color} />
                <strong>{c.name}</strong>
                <span className="muted small">全區 {pct(area.totals.votes[c.id] ?? 0, area.totals.valid, 1)}</span>
              </div>
              <p className="sw-label">最強</p>
              <ol className="sw-list">{order.slice(0, n).map(item)}</ol>
              <p className="sw-label">最弱</p>
              <ol className="sw-list">{order.slice(-n).reverse().map(item)}</ol>
            </div>
          );
        })}
      </div>
      <p className="muted small">右邊的數字是該區得票率比全縣市高（＋）或低（−）幾個百分點。開票初期票數少，強弱區可能還會變動。</p>
    </section>
  );
}

const keyOf = (party: string) => (!party.trim() || /無黨籍|未經政黨推薦|^無$/.test(party.trim()) ? '無黨籍' : party.trim().replace(/臺/g, '台'));

function sharesOf(candidates: Cand[], t: Totals): Record<string, number> {
  const out: Record<string, number> = {};
  if (!t.valid) return out;
  for (const c of candidates) out[keyOf(c.party)] = (out[keyOf(c.party)] ?? 0) + (t.votes[c.id] ?? 0) / t.valid;
  return out;
}

const PARTY_COLOR: Record<string, string> = { 民主進步黨: '#1B9431', 中國國民黨: '#2A66D6', 台灣民眾黨: '#12A3B5', 無黨籍: '#8A8983' };
const SHORT: Record<string, string> = { 民主進步黨: '民進黨', 中國國民黨: '國民黨', 台灣民眾黨: '民眾黨', 時代力量: '時力' };
const shortParty = (k: string) => SHORT[k] ?? k;

/** 與上屆比較：整體政黨得票率增減，以及各區領先政黨是否翻轉、主要政黨增減。 */
function CompareSection({ compare, candidates, area, rows }: { compare: Compare; candidates: Cand[]; area: AreaRow; rows: AreaRow[] }) {
  const now = sharesOf(candidates, area.totals);
  const before = compare.area?.shares ?? {};
  const year = compare.date.slice(0, 4);
  const colorOf = (k: string) => PARTY_COLOR[k] ?? candidates.find((c) => keyOf(c.party) === k)?.color ?? '#8A8983';
  const parties = [...new Set([...Object.keys(now), ...Object.keys(before)])].sort((a, b) => Math.max(now[b] ?? 0, before[b] ?? 0) - Math.max(now[a] ?? 0, before[a] ?? 0));
  // 各區表格看兩個主要政黨（以今年得票率排序）
  const main = parties.filter((k) => k !== '無黨籍').slice(0, 2);
  const leaderNow = (t: Totals) => {
    const c = candidates.find((k) => k.id === t.leaderId);
    return c ? keyOf(c.party) : null;
  };
  const counted = rows.filter((r) => r.totals.valid > 0 && compare.children[r.code]);
  const flipped = counted.filter((r) => leaderNow(r.totals) && compare.children[r.code]?.leader && leaderNow(r.totals) !== compare.children[r.code].leader);
  if (!area.totals.valid) {
    return (
      <section className="card block">
        <h2 className="block-title">與 {year} 上屆比較</h2>
        <p className="muted">開出票數後就會顯示政黨得票率的增減。</p>
      </section>
    );
  }
  return (
    <section className="card block">
      <h2 className="block-title">
        與 {year} 上屆比較
        <span className="block-side">政黨得票率（百分點）</span>
      </h2>
      <table className="table cmp-table">
        <thead>
          <tr>
            <th scope="col">政黨</th>
            <th scope="col" className="num">{year}</th>
            <th scope="col" className="num">今年</th>
            <th scope="col" className="num">增減</th>
          </tr>
        </thead>
        <tbody>
          {parties.map((k) => {
            const d = (now[k] ?? 0) - (before[k] ?? 0);
            return (
              <tr key={k}>
                <th scope="row">
                  <Swatch color={colorOf(k)} /> {k}
                </th>
                <td className="num">{before[k] !== undefined ? `${((before[k] ?? 0) * 100).toFixed(1)}%` : '—'}</td>
                <td className="num">{now[k] !== undefined ? `${((now[k] ?? 0) * 100).toFixed(1)}%` : '—'}</td>
                <td className={`num ${d >= 0 ? 'is-up' : 'is-down'}`}>
                  <span className="cmp-bar" style={{ ['--w' as string]: `${Math.min(100, Math.abs(d) * 400)}%`, ['--c' as string]: colorOf(k) }} />
                  {pp(d)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {counted.length > 0 && (
        <>
          <h3 className="cmp-sub">
            各區變化
            <span className="muted small">
              {flipped.length ? `${flipped.length} 區領先政黨與上屆不同` : '各區領先政黨都與上屆相同'}（{counted.length} 區已有票數）
            </span>
          </h3>
          <div className="table-wrap">
            <table className="table cmp-table">
              <thead>
                <tr>
                  <th scope="col">鄉鎮市區</th>
                  <th scope="col">{year} 領先</th>
                  <th scope="col">今年領先</th>
                  {main.map((k) => (
                    <th key={k} scope="col" className="num">{shortParty(k)}增減</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {counted.map((r) => {
                  const prev = compare.children[r.code];
                  const lead = leaderNow(r.totals);
                  const cur = sharesOf(candidates, r.totals);
                  return (
                    <tr key={r.code} className={lead && prev.leader && lead !== prev.leader ? 'is-flip' : ''}>
                      <th scope="row">{r.name}</th>
                      <td>{prev.leader ? <><Swatch color={colorOf(prev.leader)} /> {shortParty(prev.leader)}</> : '—'}</td>
                      <td>
                        {lead ? <><Swatch color={colorOf(lead)} /> {shortParty(lead)}</> : '—'}
                        {lead && prev.leader && lead !== prev.leader && <span className="tag tag-lead cmp-flip">翻轉</span>}
                      </td>
                      {main.map((k) => {
                        const d = (cur[k] ?? 0) - (prev.shares[k] ?? 0);
                        return (
                          <td key={k} className={`num ${d >= 0 ? 'is-up' : 'is-down'}`}>
                            {pp(d)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="muted small">以各候選人推薦之政黨合計；無黨籍候選人合併計算。開票初期只開出部分投開票所，增減可能還會變動。</p>
    </section>
  );
}

// ---------- 下鑽頁：縣市／鄉鎮市區 ----------

function AreaPage() {
  const params = useParams();
  const id = Number(params.id);
  const cid = Number(params.cid);
  const code = params.code ?? '';
  const navigate = useNavigate();
  const { data, error } = useLive<Drill>(`/api/elections/${id}/contests/${cid}/areas/${code}`, id);
  if (error && !data) return <Shell><p className="alert">{error}</p><p><Link to={`/e/${id}`}>回到選舉總覽</Link></p></Shell>;
  if (!data) return <Shell><p className="muted">載入中…</p></Shell>;

  const { election, contest, area, children, childLevel } = data;
  const final = election.status === 'final';
  const national = contest.areaCode === NATION;
  const crumbs = [
    { to: `/e/${election.id}`, label: national ? '全國' : election.name },
    ...data.path
      .filter((p) => p.code !== NATION)
      .map((p) => ({ to: p.code === area.code ? null : areaLink(election.id, contest.id, p.code), label: national ? p.name : p.code === contest.areaCode ? contest.name : p.name })),
  ];
  const byCode = new Map(children.map((r) => [r.code, r]));
  const candById = new Map(contest.candidates.map((c) => [c.id, c]));
  const canDrill = (row: AreaRow) => row.level === 'county' || (row.level === 'town' && election.unitLevel === 'station');
  const firstColumn = childLevel === 'station' ? '投開票所' : childLevel === 'county' ? '縣市' : '鄉鎮市區';

  return (
    <Shell election={election} updatedAt={area.totals.updatedAt}>
      <ElectionHeader election={election} crumbs={crumbs} />
      {error && <p className="alert">更新失敗（{error}），畫面顯示的是上一次取得的數字。</p>}
      <section className="card block">
        <h2 className="block-title">{area.name} 得票</h2>
        <ShareBar candidates={contest.candidates} totals={area.totals} byRank />
        <RankedRows
          candidates={contest.candidates}
          totals={area.totals}
          whole={area.code === contest.areaCode}
          lead={area.code !== contest.areaCode ? (final ? 'top' : 'lead') : final ? 'win' : 'lead'}
        />
      </section>
      <Stats totals={area.totals} unitLevel={election.unitLevel} />
      {children.length > 0 && (
        <div className={childLevel === 'town' ? 'split' : ''}>
          {childLevel === 'town' && (
            <section className="card block">
              <h2 className="block-title">各鄉鎮市區領先情形</h2>
              <Legend candidates={ranked(contest.candidates, area.totals).slice(0, 5)} />
              <TaiwanMap
                county={area.code}
                ariaLabel={`${area.name}各鄉鎮市區領先候選人地圖`}
                fill={(c) => {
                  const t = byCode.get(c)?.totals;
                  return t?.leaderId != null ? (candById.get(t.leaderId)?.color ?? null) : null;
                }}
                name={(c) => byCode.get(c)?.name ?? c}
                tooltip={(c) => {
                  const row = byCode.get(c);
                  return <AreaTooltip title={row?.name ?? c} candidates={contest.candidates} totals={row?.totals ?? null} final={final} note={<ProgressNote totals={row?.totals} unitLevel={election.unitLevel} />} />;
                }}
                onSelect={election.unitLevel === 'station' ? (c) => navigate(areaLink(election.id, contest.id, c)) : undefined}
              />
            </section>
          )}
          <section className="card block">
            <h2 className="block-title">各{firstColumn}得票</h2>
            <AreaTable
              rows={children}
              candidates={contest.candidates}
              firstColumn={firstColumn}
              unitLevel={election.unitLevel}
              final={final}
              linkOf={(r) => (canDrill(r) ? areaLink(election.id, contest.id, r.code) : null)}
            />
          </section>
        </div>
      )}
      {childLevel === 'town' && <StrongWeak candidates={contest.candidates} area={area} rows={children} />}
      {data.compare && <CompareSection compare={data.compare} candidates={contest.candidates} area={area} rows={children} />}
    </Shell>
  );
}
