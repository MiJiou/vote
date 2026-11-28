// 縣市長看板細到每個鄉鎮市區，並加上「與 2022 上屆比較」。
//
//   npm run detail:2026
//
// 會做這些事（重複執行是安全的）：
//   1. 「2026 直轄市長、縣市長選舉」改成以鄉鎮市區為單位：自動讀取改讀中選會開票網站上 368 個鄉鎮市區的頁面
//      （縣市總數由各區加總），點進縣市就能看到各區得票、各區領先地圖、候選人強弱區
//   2. 從中選會選舉資料庫匯入 2022 年縣市長選舉的各區結果（只供比較，不公開），設為比較對象
//   3. 立刻讀一輪各區票數，重開看板程式後不會有一段時間顯示 0
// 建議先關掉看板程式再執行，執行完再打開。
import { loadConfig } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { createCtx } from '../server/domain.ts';
import type { Election } from '../server/domain.ts';
import { cecElections, createFromCec, runSource } from '../server/sources.ts';
import type { DataSource } from '../server/sources.ts';

const NAME = '2026 直轄市長、縣市長選舉';
const PREV = '2022 直轄市長、縣市長選舉（上屆）';
const config = loadConfig();
const ctx = createCtx(openDb(config.dbPath), config);
const db = ctx.db;

const election = db.prepare('SELECT * FROM elections WHERE name = ?').get(NAME) as Election | undefined;
if (!election) {
  console.error(`找不到「${NAME}」。`);
  process.exit(1);
}

// 1. 以鄉鎮市區為單位
if (election.unit_level !== 'town') {
  db.prepare("UPDATE elections SET unit_level = 'town' WHERE id = ?").run(election.id);
  console.log('✓ 改為以鄉鎮市區為單位統計');
} else {
  console.log('✓ 已經是以鄉鎮市區為單位');
}

// 2. 上屆結果
let prev = db.prepare('SELECT * FROM elections WHERE name = ?').get(PREV) as Election | undefined;
if (!prev) {
  console.log('從中選會選舉資料庫匯入 2022 年縣市長選舉各區結果…');
  try {
    const option = (await cecElections('mayor')).find((o) => o.date.startsWith('2022'));
    if (!option) throw new Error('中選會選舉資料庫裡找不到 2022 年縣市長選舉');
    const { election: created, report } = await createFromCec(ctx, { type: 'mayor', themes: option.themes, name: PREV, date: option.date }, null);
    prev = created;
    console.log(`✓ 已匯入 ${report.applied} 個鄉鎮市區的結果（不公開，只供比較）`);
  } catch (err) {
    console.log(`✗ 匯入失敗，先略過「與上屆比較」（${(err as Error).message}）。可以稍後再執行一次。`);
  }
}
if (prev) {
  db.prepare('UPDATE elections SET compare_id = ? WHERE id = ?').run(prev.id, election.id);
  console.log(`✓ 比較對象：${prev.name}`);
}

// 3. 讀取各區票數：368 頁，每 45 秒一輪
const sources = db.prepare("SELECT * FROM data_sources WHERE election_id = ? AND kind = 'cec_live' AND enabled = 1").all(election.id) as DataSource[];
for (const s of sources) {
  db.prepare('UPDATE data_sources SET interval_sec = MAX(interval_sec, 45), last_hash = ? WHERE id = ?').run('', s.id);
  console.log(`讀取一輪各區票數（${s.name}）…`);
  const r = await runSource(ctx, { ...s, last_hash: '' } as DataSource, true);
  console.log(`  ${r.ok ? '✓' : '✗'} ${r.message}`);
}
if (!sources.length) console.log('（沒有啟用中的中選會開票網站來源；請到後台「自動讀取」確認）');
db.close();
console.log('\n完成。打開看板程式後，點進任一縣市就會看到各區得票、強弱區與 2022 比較。');
