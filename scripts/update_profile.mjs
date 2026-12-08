import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OWNER = 'md1qamar';

/**
 * Escapes XML special characters for safe SVG rendering.
 * @param {string} value
 * @returns {string}
 */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Filters and sorts owned public software repositories (excluding forks and profile repo).
 * @param {Array<Record<string, any>>} repos
 * @param {string} [owner]
 */
export function selectOwnedRepos(repos, owner = DEFAULT_OWNER) {
  const lowerOwner = owner.toLowerCase();
  return (repos || [])
    .filter(
      (r) =>
        r &&
        !r.fork &&
        !r.private &&
        String(r.name || '').toLowerCase() !== lowerOwner
    )
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

/**
 * Computes summary metrics from owned public repositories.
 * @param {Array<Record<string, any>>} ownedRepos
 * @param {Record<string, any>} [userProfile]
 */
export function computeProfileStats(ownedRepos, userProfile = {}) {
  const totalStars = ownedRepos.reduce((sum, r) => sum + (Number(r.stargazers_count) || 0), 0);
  const totalForks = ownedRepos.reduce((sum, r) => sum + (Number(r.forks_count) || 0), 0);

  const langCounts = new Map();
  for (const r of ownedRepos) {
    const lang = r.language || 'Other';
    langCounts.set(lang, (langCounts.get(lang) || 0) + 1);
  }
  const totalLangRepos = ownedRepos.length || 1;
  const allLanguages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({
      name,
      count,
      percent: Number(((count / totalLangRepos) * 100).toFixed(1)),
    }));
  const topLanguages = allLanguages.slice(0, 4).map(({ name, count }) => ({ name, count }));

  const latestRepo = ownedRepos[0] || null;
  return {
    repoCount: ownedRepos.length,
    totalStars,
    totalForks,
    followers: Number(userProfile.followers) || 0,
    following: Number(userProfile.following) || 0,
    publicGists: Number(userProfile.public_gists) || 0,
    topLanguages,
    allLanguages,
    latestRepo: latestRepo
      ? {
          name: latestRepo.name,
          createdDate: String(latestRepo.created_at || '').slice(0, 10),
        }
      : null,
  };
}

/**
 * Generates the Markdown table for the auto-updated shipped repositories block.
 * @param {Array<Record<string, any>>} ownedRepos
 * @returns {string}
 */
export function buildReposTable(ownedRepos) {
  if (!ownedRepos || ownedRepos.length === 0) {
    return '_No public tool repositories published yet._';
  }

  const rows = [
    '| Repository | What It Does | Stack | License | Stars | Shipped |',
    '| --- | --- | --- | --- | ---: | --- |',
  ];

  for (const repo of ownedRepos) {
    const name = String(repo.name || '');
    const url = repo.html_url || `https://github.com/${DEFAULT_OWNER}/${name}`;
    const rawDesc = String(repo.description || 'Open-source developer utility')
      .replace(/\|/g, '\\|')
      .replace(/\s+/g, ' ')
      .trim();
    const desc = rawDesc.length > 135 ? `${rawDesc.slice(0, 132)}...` : rawDesc;
    const lang = repo.language || '—';
    const license = repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
      ? repo.license.spdx_id
      : '—';
    const stars = Number(repo.stargazers_count) || 0;
    const created = String(repo.created_at || '').slice(0, 10) || '—';

    rows.push(`| [**${name}**](${url}) | ${desc} | ${lang} | ${license} | ${stars} | ${created} |`);
  }

  return rows.join('\n');
}

/**
 * Extracts `owner/repo` from a GitHub repository API URL or HTML URL.
 * @param {Record<string, any>} item
 * @returns {string}
 */
export function extractRepoFullName(item) {
  if (item?.repository?.nameWithOwner) return String(item.repository.nameWithOwner);
  const apiUrl = String(item?.repository_url || '');
  const apiMatch = apiUrl.match(/\/repos\/([^/]+\/[^/]+)$/);
  if (apiMatch) return apiMatch[1];

  const htmlUrl = String(item?.html_url || '');
  const htmlMatch = htmlUrl.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+/);
  return htmlMatch ? htmlMatch[1] : 'unknown/repo';
}

/**
 * Computes summary counts for merged external pull requests.
 * @param {Array<Record<string, any>>} prs
 * @param {number} [totalCount]
 */
export function computeContributionStats(prs, totalCount) {
  const items = Array.isArray(prs) ? prs : [];
  const repos = new Set(items.map((pr) => extractRepoFullName(pr)).filter((r) => r !== 'unknown/repo'));
  return {
    mergedCount: typeof totalCount === 'number' && totalCount >= items.length ? totalCount : items.length,
    repoCount: repos.size,
  };
}

/**
 * Generates the Markdown table for recent merged external pull requests.
 * @param {Array<Record<string, any>>} prs
 * @param {number} [limit]
 * @returns {string}
 */
export function buildContributionsTable(prs, limit = 12) {
  const items = (Array.isArray(prs) ? prs : []).slice(0, limit);
  if (items.length === 0) {
    return '_No merged external pull requests indexed yet._';
  }

  const rows = [
    '| Project | Merged Pull Request | Date |',
    '| --- | --- | --- |',
  ];

  for (const pr of items) {
    const repo = extractRepoFullName(pr);
    const repoUrl = `https://github.com/${repo}`;
    const num = Number(pr.number) || '';
    const rawTitle = String(pr.title || 'Pull Request')
      .replace(/\|/g, '\\|')
      .replace(/\s+/g, ' ')
      .trim();
    const title = rawTitle.length > 88 ? `${rawTitle.slice(0, 85)}...` : rawTitle;
    const prUrl = pr.html_url || pr.url || `${repoUrl}/pull/${num}`;
    const mergedDate = String(pr.pull_request?.merged_at || pr.closed_at || pr.closedAt || pr.updated_at || '').slice(0, 10) || '—';

    rows.push(`| [**${repo}**](${repoUrl}) | [#${num} — ${title}](${prUrl}) | ${mergedDate} |`);
  }

  return rows.join('\n');
}

/**
 * Generates a repo-local SVG card reflecting live GitHub stats without third-party SVG hosts.
 * @param {ReturnType<typeof computeProfileStats>} stats
 * @param {string} dateStr
 * @returns {string}
 */
export function buildStatsSvg(stats, dateStr) {
  const latestText = stats.latestRepo
    ? `${stats.latestRepo.name} (${stats.latestRepo.createdDate})`
    : 'None yet';
  const primaryLang = stats.topLanguages[0]?.name || 'TypeScript';
  const langBreakdown = stats.topLanguages
    .map((l) => `${l.name}: ${l.count}`)
    .join(' · ') || 'No repositories yet';

  const repoBarW = Math.min(222, Math.max(44, stats.repoCount * 28));
  const starBarW = Math.min(222, Math.max(36, stats.totalStars * 24));
  const langBarW = 196;
  const shipBarW = stats.latestRepo ? 226 : 36;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 186" width="1200" height="186" role="img" aria-label="Live GitHub Open-Source Snapshot">
  <defs>
    <style>
      @media (prefers-reduced-motion: reduce) {
        * { animation: none !important; }
      }
    </style>
    <linearGradient id="sbg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0B1120" />
      <stop offset="100%" stop-color="#111827" />
    </linearGradient>
    <linearGradient id="scan" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0" />
      <stop offset="50%" stop-color="#38BDF8" stop-opacity="0.75" />
      <stop offset="100%" stop-color="#34D399" stop-opacity="0" />
    </linearGradient>
    <clipPath id="stats-clip">
      <rect width="1200" height="186" rx="14" />
    </clipPath>
  </defs>

  <g clip-path="url(#stats-clip)">
    <rect width="1200" height="186" rx="14" fill="url(#sbg)" />
    <rect x="-240" y="0" width="240" height="2.5" fill="url(#scan)">
      <animate attributeName="x" from="-240" to="1200" dur="5s" repeatCount="indefinite" />
    </rect>
  </g>
  <rect x="0.75" y="0.75" width="1198.5" height="184.5" rx="13.5" fill="none" stroke="#1E293B" stroke-width="1.5" />

  <!-- Live pulsing radar indicator -->
  <circle cx="42" cy="29" r="4" fill="none" stroke="#34D399" stroke-width="1.4">
    <animate attributeName="r" values="4;10" dur="2.2s" repeatCount="indefinite" />
    <animate attributeName="opacity" values="0.85;0" dur="2.2s" repeatCount="indefinite" />
  </circle>
  <circle cx="42" cy="29" r="4" fill="#34D399">
    <animate attributeName="opacity" values="1;0.55;1" dur="2.2s" repeatCount="indefinite" />
  </circle>
  <text x="58" y="33" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="12" font-weight="600" letter-spacing="1.2">LIVE GITHUB TELEMETRY · SYNCED ${escapeXml(dateStr)} UTC</text>

  <!-- Card 1: Public Tools -->
  <rect x="36" y="50" width="262" height="102" rx="10" fill="#0F172A" stroke="#1E293B">
    <animate attributeName="stroke" values="#1E293B;#38BDF8;#1E293B" dur="6s" begin="0s" repeatCount="indefinite" />
  </rect>
  <text x="56" y="78" fill="#94A3B8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="13">Public Tool Repos</text>
  <text x="56" y="118" fill="#38BDF8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="32" font-weight="800">${stats.repoCount}</text>
  <rect x="56" y="134" width="222" height="4" rx="2" fill="#1E293B" />
  <rect x="56" y="134" width="0" height="4" rx="2" fill="#38BDF8">
    <animate attributeName="width" from="0" to="${repoBarW}" dur="1.1s" begin="0.1s" fill="freeze" calcMode="spline" keySplines="0.16 1 0.3 1" />
  </rect>

  <!-- Card 2: Stars -->
  <rect x="318" y="50" width="262" height="102" rx="10" fill="#0F172A" stroke="#1E293B">
    <animate attributeName="stroke" values="#1E293B;#FBBF24;#1E293B" dur="6s" begin="1.5s" repeatCount="indefinite" />
  </rect>
  <text x="338" y="78" fill="#94A3B8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="13">Total Repo Stars</text>
  <text x="338" y="118" fill="#FBBF24" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="32" font-weight="800">${stats.totalStars}</text>
  <rect x="338" y="134" width="222" height="4" rx="2" fill="#1E293B" />
  <rect x="338" y="134" width="0" height="4" rx="2" fill="#FBBF24">
    <animate attributeName="width" from="0" to="${starBarW}" dur="1.1s" begin="0.25s" fill="freeze" calcMode="spline" keySplines="0.16 1 0.3 1" />
  </rect>

  <!-- Card 3: Primary Language -->
  <rect x="600" y="50" width="262" height="102" rx="10" fill="#0F172A" stroke="#1E293B">
    <animate attributeName="stroke" values="#1E293B;#818CF8;#1E293B" dur="6s" begin="3s" repeatCount="indefinite" />
  </rect>
  <text x="620" y="78" fill="#94A3B8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="13">Primary Language</text>
  <text x="620" y="116" fill="#818CF8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="26" font-weight="700">${escapeXml(primaryLang)}</text>
  <rect x="620" y="134" width="222" height="4" rx="2" fill="#1E293B" />
  <rect x="620" y="134" width="0" height="4" rx="2" fill="#818CF8">
    <animate attributeName="width" from="0" to="${langBarW}" dur="1.1s" begin="0.4s" fill="freeze" calcMode="spline" keySplines="0.16 1 0.3 1" />
  </rect>

  <!-- Card 4: Latest Shipped -->
  <rect x="882" y="50" width="282" height="102" rx="10" fill="#0F172A" stroke="#1E293B">
    <animate attributeName="stroke" values="#1E293B;#34D399;#1E293B" dur="6s" begin="4.5s" repeatCount="indefinite" />
  </rect>
  <text x="902" y="78" fill="#94A3B8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="13">Latest Shipped Repo</text>
  <text x="902" y="114" fill="#34D399" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="18" font-weight="700">${escapeXml(latestText)}</text>
  <rect x="902" y="134" width="242" height="4" rx="2" fill="#1E293B" />
  <rect x="902" y="134" width="0" height="4" rx="2" fill="#34D399">
    <animate attributeName="width" from="0" to="${shipBarW}" dur="1.1s" begin="0.55s" fill="freeze" calcMode="spline" keySplines="0.16 1 0.3 1" />
  </rect>

  <text x="36" y="172" fill="#64748B" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11.5">Stack mix: ${escapeXml(langBreakdown)} · Auto-refreshed via GitHub Actions</text>
</svg>
`;
}

const LANG_COLORS = {
  TypeScript: '#3178C6',
  JavaScript: '#F1E05A',
  Python: '#3572A5',
  'C#': '#178600',
  Rust: '#DEA584',
  Go: '#00ADD8',
  Shell: '#89E051',
  HTML: '#E34C26',
  CSS: '#563D7C',
  Other: '#8B949E',
};

/**
 * Generates a Tokyo-Night GitHub Stats SVG card locally (replaces flaky external hosts).
 * @param {ReturnType<typeof computeProfileStats>} stats
 * @param {string} owner
 * @param {string} dateStr
 * @returns {string}
 */
export function buildGitHubStatsSvg(stats, owner = DEFAULT_OWNER, dateStr = '') {
  const rank =
    stats.totalStars >= 50 || stats.repoCount >= 25
      ? 'A+'
      : stats.repoCount >= 10
        ? 'A'
        : 'B+';
  const latest = stats.latestRepo ? `${stats.latestRepo.name}` : '—';
  const syncLabel = dateStr ? `Synced ${dateStr} UTC` : 'Live GitHub Stats';

  const rows = [
    { label: 'Total Stars Earned:', value: String(stats.totalStars), color: '#FBBF24', y: 74 },
    { label: 'Public Tool Repos:', value: String(stats.repoCount), color: '#38BDF8', y: 100 },
    { label: 'Total Forks:', value: String(stats.totalForks), color: '#A9B1D6', y: 126 },
    { label: 'Followers:', value: String(stats.followers), color: '#34D399', y: 152 },
    { label: 'Latest Shipped:', value: latest, color: '#7AA2F7', y: 178 },
  ];

  const rowsSvg = rows
    .map(
      (r) =>
        `<text x="25" y="${r.y}" fill="#A9B1D6" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="13.5" font-weight="600">${escapeXml(r.label)}</text>
  <text x="225" y="${r.y}" fill="${r.color}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" font-weight="700">${escapeXml(r.value)}</text>`
    )
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 495 195" width="495" height="195" role="img" aria-label="${escapeXml(owner)} GitHub Stats">
  <rect width="495" height="195" rx="8" fill="#1A1B27" />
  <text x="25" y="36" fill="#70A5FD" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="18" font-weight="700">${escapeXml(owner)}&apos;s GitHub Stats</text>
  <text x="470" y="35" text-anchor="end" fill="#565F89" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="10.5">${escapeXml(syncLabel)}</text>
  ${rowsSvg}
  <circle cx="408" cy="112" r="40" fill="none" stroke="#292E42" stroke-width="6" />
  <circle cx="408" cy="112" r="40" fill="none" stroke="#70A5FD" stroke-width="6" stroke-dasharray="210 252" stroke-linecap="round" transform="rotate(-90 408 112)" />
  <text x="408" y="120" text-anchor="middle" fill="#38BDF8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="24" font-weight="800">${rank}</text>
</svg>
`;
}

/**
 * Generates a Tokyo-Night Top Languages compact SVG card locally.
 * @param {ReturnType<typeof computeProfileStats>} stats
 * @returns {string}
 */
export function buildTopLangsSvg(stats) {
  const langs = (stats.allLanguages || stats.topLanguages || []).slice(0, 8);
  const total = langs.reduce((s, l) => s + l.count, 0) || 1;
  const barWidth = 445;

  let cursorX = 25;
  const segments = langs
    .map((l, idx) => {
      const w = idx === langs.length - 1 ? 25 + barWidth - cursorX : Math.max(4, Math.round((l.count / total) * barWidth));
      const color = LANG_COLORS[l.name] || LANG_COLORS.Other;
      const rect = `<rect x="${cursorX}" y="54" width="${Math.max(0, w)}" height="9" fill="${color}" />`;
      cursorX += w;
      return rect;
    })
    .join('\n    ');

  const legendItems = langs
    .map((l, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = col === 0 ? 25 : 255;
      const y = 92 + row * 26;
      const pct = l.percent !== undefined ? l.percent : Number(((l.count / total) * 100).toFixed(1));
      const color = LANG_COLORS[l.name] || LANG_COLORS.Other;
      return `<circle cx="${x + 5}" cy="${y - 4}" r="5" fill="${color}" />
  <text x="${x + 17}" y="${y}" fill="#A9B1D6" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="12.5" font-weight="600">${escapeXml(l.name)} ${pct}%</text>`;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 495 195" width="495" height="195" role="img" aria-label="Most Used Languages">
  <defs>
    <clipPath id="lang-bar-clip">
      <rect x="25" y="54" width="${barWidth}" height="9" rx="4.5" />
    </clipPath>
  </defs>
  <rect width="495" height="195" rx="8" fill="#1A1B27" />
  <text x="25" y="36" fill="#70A5FD" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="18" font-weight="700">Most Used Languages</text>
  <g clip-path="url(#lang-bar-clip)">
    ${segments || `<rect x="25" y="54" width="${barWidth}" height="9" fill="#292E42" />`}
  </g>
  ${legendItems || `<text x="25" y="92" fill="#A9B1D6" font-size="13">No language data yet</text>`}
</svg>
`;
}

/**
 * Replaces content between HTML comment markers `<!-- key:start -->` and `<!-- key:end -->`.
 * @param {string} markdown
 * @param {string} markerName
 * @param {string} replacement
 * @returns {string}
 */
export function replaceMarkerBlock(markdown, markerName, replacement) {
  const startTag = `<!-- ${markerName}:start -->`;
  const endTag = `<!-- ${markerName}:end -->`;
  const startIdx = markdown.indexOf(startTag);
  const endIdx = markdown.indexOf(endTag);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Missing or malformed marker pair for "${markerName}"`);
  }

  const before = markdown.slice(0, startIdx + startTag.length);
  const after = markdown.slice(endIdx);
  return `${before}\n${replacement}\n${after}`;
}

async function fetchJson(url, token) {
  const headers = {
    'User-Agent': 'md1qamar-profile-updater/1.0',
    Accept: 'application/vnd.github+json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

/**
 * Updates README.md and assets/stats-card.svg using live or fixture data.
 */
export async function updateProfileFiles({
  owner = DEFAULT_OWNER,
  rootDir = ROOT_DIR,
  fixtureData = null,
  dateStr = new Date().toISOString().slice(0, 10),
} = {}) {
  const token = process.env.GITHUB_TOKEN || '';
  const userProfile = fixtureData
    ? fixtureData.user
    : await fetchJson(`https://api.github.com/users/${encodeURIComponent(owner)}`, token);
  const allRepos = fixtureData
    ? fixtureData.repos
    : await fetchJson(
        `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&sort=updated`,
        token
      );

  const owned = selectOwnedRepos(allRepos, owner);
  const stats = computeProfileStats(owned, userProfile);
  const tableMd = buildReposTable(owned);
  const statsSummary = `<sub>Showing **${stats.repoCount}** public repositories (**${stats.totalStars}** stars total) · Auto-synced via GitHub Actions on **${dateStr} UTC**</sub>`;

  const readmePath = path.join(rootDir, 'README.md');
  let readme = fs.readFileSync(readmePath, 'utf8');
  readme = replaceMarkerBlock(readme, 'shipped-stats', statsSummary);
  readme = replaceMarkerBlock(readme, 'daily-repos', tableMd);

  let mergedPrCount = 0;
  if (readme.includes('<!-- merged-prs:start -->')) {
    const searchResult = fixtureData?.mergedPrs
      ? fixtureData.mergedPrs
      : await fetchJson(
          `https://api.github.com/search/issues?q=${encodeURIComponent(`author:${owner} type:pr is:merged -user:${owner}`)}&sort=updated&order=desc&per_page=100`,
          token
        );
    const prItems = Array.isArray(searchResult) ? searchResult : searchResult?.items || [];
    const totalCount = Array.isArray(searchResult) ? prItems.length : searchResult?.total_count;
    const contribStats = computeContributionStats(prItems, totalCount);
    mergedPrCount = contribStats.mergedCount;
    const contribSummary = `<sub>**${contribStats.mergedCount}** merged pull requests across **${contribStats.repoCount}** external open-source repositories · Auto-synced on **${dateStr} UTC**</sub>`;
    const contribTable = buildContributionsTable(prItems, 12);

    if (readme.includes('<!-- merged-prs-stats:start -->')) {
      readme = replaceMarkerBlock(readme, 'merged-prs-stats', contribSummary);
    }
    readme = replaceMarkerBlock(readme, 'merged-prs', contribTable);
  }

  fs.writeFileSync(readmePath, readme, 'utf8');

  const statsSvgPath = path.join(rootDir, 'assets', 'stats-card.svg');
  fs.mkdirSync(path.dirname(statsSvgPath), { recursive: true });
  fs.writeFileSync(statsSvgPath, buildStatsSvg(stats, dateStr), 'utf8');
  fs.writeFileSync(path.join(rootDir, 'assets', 'github-stats.svg'), buildGitHubStatsSvg(stats, owner, dateStr), 'utf8');
  fs.writeFileSync(path.join(rootDir, 'assets', 'top-langs.svg'), buildTopLangsSvg(stats), 'utf8');

  return { stats, ownedCount: owned.length, mergedPrCount };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixtureIdx = process.argv.indexOf('--fixture');
  const fixtureData =
    fixtureIdx !== -1 && process.argv[fixtureIdx + 1]
      ? JSON.parse(fs.readFileSync(process.argv[fixtureIdx + 1], 'utf8'))
      : null;

  const result = await updateProfileFiles({ fixtureData });
  console.log(JSON.stringify(result, null, 2));
}
