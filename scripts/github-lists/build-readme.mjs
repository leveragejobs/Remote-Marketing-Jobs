import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';

const site = 'https://www.leveragejobs.com';
const listIds = new Set(['finance-accounting', 'remote-accounting', 'big-4', 'finance-new-grad', 'remote-marketing']);

function plain(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing feed text');
  return value.trim().replace(/\s+/gu, ' ')
    .replace(/[&<>\\|`*_\[\]~!#]/gu, char => `&#${char.codePointAt(0)};`);
}

function postedDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Invalid posted date');
  return value;
}

function applyLink(value, id) {
  const url = new URL(value);
  if (url.origin !== site || url.username || url.password || !/^\/jobs\/.+/.test(url.pathname)) {
    throw new Error('Invalid job URL');
  }
  for (const [key, val] of Object.entries({utm_source: 'github', utm_medium: 'list', utm_campaign: id})) {
    url.searchParams.set(key, val);
  }
  const target = url.href.replace(/[()|]/g, char => '%' + char.charCodeAt(0).toString(16));
  return `[Apply](${target})`;
}

function render(feed, id) {
  if (feed.list !== id || !Array.isArray(feed.jobs) || !feed.jobs.length ||
      !Number.isSafeInteger(feed.total) || feed.total < feed.jobs.length) {
    throw new Error('Empty or inconsistent feed');
  }
  if (typeof feed.updated !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/i.test(feed.updated)) {
    throw new Error('Expected a timestamp with a time zone');
  }
  const updated = new Date(feed.updated).toISOString().slice(0, 10);
  const jobs = feed.jobs.map(job => ({ ...job, posted: postedDate(job.posted) }))
    .sort((a, b) => b.posted.localeCompare(a.posted)).slice(0, 300);
  const rows = jobs.map(job => {
    const cells = [job.company, job.title, job.location, job.type].map(plain);
    return `| ${[...cells, job.posted, applyLink(job.url, id)].join(' | ')} |`;
  });
  return [
    `# ${plain(feed.title)}`, '', 'Updated daily by Leverage Jobs. Apply on leveragejobs.com.', '',
    `**Total jobs:** ${feed.total.toLocaleString('en-US')} · **Updated:** ${updated} UTC`, '',
    '## How to use', '',
    '- Browse the newest postings first.',
    '- Select **Apply** to open the job page.',
    '- Visit [Leverage Jobs](https://www.leveragejobs.com) for the full list.', '',
    '| Company | Role | Location | Type | Posted | Apply |',
    '| --- | --- | --- | --- | --- | --- |', ...rows, '',
  ].join('\n');
}

try {
  const id = process.env.LIST_ID || (await readFile('LIST_ID', 'utf8')).trim();
  if (!listIds.has(id)) throw new Error('Set LIST_ID to a supported list ID');
  const response = await fetch(`${site}/feeds/lists/${id}.json`, {
    redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
  const markdown = render(await response.json(), id);
  const temporary = `.README-${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, markdown, {flag: 'wx'});
    await rename(temporary, 'README.md');
  } finally {
    await rm(temporary, {force: true});
  }
} catch (error) {
  console.error(`README update skipped: ${error.message}`);
  process.exitCode = 1;
}
