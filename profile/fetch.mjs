// Reads public GitHub data for the user in config.json and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a note and exits cleanly (render.mjs then uses sample data).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(path.join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('fetch: GITHUB_TOKEN is not set, skipping. The cards will be drawn with sample data.');
  process.exit(0);
}

async function gql(query, variables = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
      body: JSON.stringify({ query, variables }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && !body.errors) return body.data;
    if (attempt >= 3) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

const login = config.username;

// 1. Profile totals.
const profile = (await gql(`query($login:String!){
  user(login:$login){
    name createdAt
    followers{ totalCount }
    pullRequests{ totalCount }
    issues{ totalCount }
    repositories(ownerAffiliations:OWNER, privacy:PUBLIC){ totalCount }
  }
}`, { login })).user;
if (!profile) throw new Error(`No GitHub user called ${login}`);

// 2. Owned public repos: stars and language sizes (forks left out of languages).
const stars = { total: 0 };
const languages = new Map();
let cursor = null;
do {
  const page = (await gql(`query($login:String!,$cursor:String){
    user(login:$login){
      repositories(first:100, after:$cursor, ownerAffiliations:OWNER, privacy:PUBLIC){
        pageInfo{ hasNextPage endCursor }
        nodes{
          isFork stargazerCount
          languages(first:30, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } }
        }
      }
    }
  }`, { login, cursor })).user.repositories;
  for (const repo of page.nodes) {
    stars.total += repo.stargazerCount;
    if (repo.isFork) continue;
    for (const { size, node } of repo.languages.edges) {
      const l = languages.get(node.name) ?? { name: node.name, color: node.color, size: 0 };
      l.size += size;
      languages.set(node.name, l);
    }
  }
  cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (cursor);

// 3. Contributions, one year window at a time, from the year the account was made.
const days = [];
let commits = 0;
const now = new Date();
for (let year = new Date(profile.createdAt).getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
  const from = `${year}-01-01T00:00:00Z`;
  const to = year === now.getUTCFullYear() ? now.toISOString() : `${year}-12-31T23:59:59Z`;
  const c = (await gql(`query($login:String!,$from:DateTime!,$to:DateTime!){
    user(login:$login){ contributionsCollection(from:$from, to:$to){
      totalCommitContributions
      contributionCalendar{ weeks{ contributionDays{ date contributionCount } } }
    } }
  }`, { login, from, to })).user.contributionsCollection;
  commits += c.totalCommitContributions;
  for (const w of c.contributionCalendar.weeks) {
    for (const d of w.contributionDays) if (d.date.startsWith(String(year))) days.push({ date: d.date, count: d.contributionCount });
  }
}

// 4. The calendar GitHub shows on the profile (last ~12 months, with its own levels).
const cal = (await gql(`query($login:String!){
  user(login:$login){ contributionsCollection{ contributionCalendar{
    totalContributions
    weeks{ contributionDays{ date contributionCount contributionLevel weekday } }
  } } }
}`, { login })).user.contributionsCollection.contributionCalendar;
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const data = {
  login,
  fetchedFor: now.toISOString().slice(0, 10),
  createdAt: profile.createdAt,
  followers: profile.followers.totalCount,
  repos: profile.repositories.totalCount,
  stars: stars.total,
  commits,
  pullRequests: profile.pullRequests.totalCount,
  issues: profile.issues.totalCount,
  languages: [...languages.values()].sort((a, b) => b.size - a.size),
  calendar: {
    total: cal.totalContributions,
    weeks: cal.weeks.map((w) => w.contributionDays.map((d) => ({
      date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0, weekday: d.weekday,
    }))),
  },
  days: days.sort((a, b) => a.date.localeCompare(b.date)),
};

await mkdir(path.join(here, 'data'), { recursive: true });
await writeFile(path.join(here, 'data', 'github.json'), JSON.stringify(data, null, 2) + '\n');
console.log(`fetch: saved data for ${login}: ${data.commits} commits, ${data.calendar.total} contributions in the last year, ${data.languages.length} languages.`);
