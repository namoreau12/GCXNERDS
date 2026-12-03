// Read-only editorial triage. Scores and metadata are signals, never fact verification.
const DAY = 86400000;
const APPROVED_RIGHTS = new Set(['press-asset', 'approved', 'owned', 'licensed', 'permission-granted']);
const normalize = (value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const list = (value) => Array.isArray(value) ? value : [];
function urlKey(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href.replace(/\/$/, '');
  } catch { return ''; }
}
function validImage(value) {
  return Boolean(urlKey(value)) || /^\/?assets\/[a-z0-9_./-]+\.(jpg|jpeg|png|webp|svg)$/i.test(value || '');
}
function ageDays(value, now) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now ? Math.floor((now - time) / DAY) : null;
}
function freshness(story, now) {
  const age = ageDays(story.lastReviewedAt || story.lastUpdated || story.discoveredAt || story.publishedAt, now);
  const type = normalize(story.articleType || story.articleTypeRecommended);
  const limit = type.includes('tracker') ? 7 : story.livingArticle || /guide|hub/.test(type) ? 30 : 7;
  return { ageDays: age, reviewAfterDays: limit, needsReview: age === null || age >= limit };
}
function assessPackage(story, now) {
  const blockers = [];
  if (!String(story.title || story.titleWorking || '').trim()) blockers.push('Add a headline.');
  if (!list(story.body).length) blockers.push('Add the article body.');
  if (!list(story.sourceLinks).some((source) => urlKey(source.url))) blockers.push('Attach reporting sources.');
  // An explicit human verification record is required; a confidence label is insufficient.
  const verificationAge = ageDays(story.verification?.checkedAt, now);
  if (story.verification?.status !== 'verified' || !urlKey(story.verification?.sourceUrl) || !sourceKeys(story).includes(urlKey(story.verification?.sourceUrl)) || verificationAge === null || verificationAge >= 7) {
    blockers.push('Verify the claims against a source and record a current dated check.');
  }
  const hero = story.heroImage || story.imageUrl;
  if (!validImage(hero)) blockers.push('Attach a usable hero image.');
  if (!String(story.heroImageAlt || '').trim()) blockers.push('Add hero image alt text.');
  if (!String(story.heroImageCredit || story.imageCredit || '').trim()) blockers.push('Add hero image credit.');
  if (!urlKey(story.heroImageSourceUrl)) blockers.push('Record the hero image source URL.');
  const matchingMedia = list(story.media).find((media) => (media.imageUrl === hero || media.url === hero) && APPROVED_RIGHTS.has(media.rightsStatus));
  if (!APPROVED_RIGHTS.has(story.heroImageRightsStatus) && !matchingMedia) blockers.push('Confirm hero image display rights.');
  if (!String(story.metaDescription || '').trim()) blockers.push('Add an SEO description.');
  const fresh = freshness(story, now);
  if (fresh.needsReview) blockers.push(fresh.ageDays === null ? 'Record a valid review date.' : 'Review time-sensitive information before promotion.');
  return { status: blockers.length ? 'needs_review' : 'ready_for_editor_review', blockers, freshness: fresh };
}
function score(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}
function sourceKeys(story) {
  return [...new Set(list(story.sourceLinks).map((source) => urlKey(source.url)).filter(Boolean))];
}
function overlapReasons(a, b) {
  const reasons = [];
  if (a.existingArticleId && a.existingArticleId === b.id) reasons.push('explicit_existing_article');
  if (normalize(a.primarySearchIntent || a.targetSearchIntent) && normalize(a.primarySearchIntent || a.targetSearchIntent) === normalize(b.primarySearchIntent || b.targetSearchIntent)) reasons.push('same_search_intent');
  if (normalize(a.titleWorking || a.title) && normalize(a.titleWorking || a.title) === normalize(b.titleWorking || b.title)) reasons.push('same_headline');
  return reasons;
}
function buildPortfolio({ stories = [], opportunities = [], clusters = [], now = Date.now(), limit = 4 } = {}) {
  const storyList = list(stories);
  const topicAliases = new Map();
  for (const cluster of list(clusters)) {
    const name = normalize(cluster.name || cluster.id);
    for (const alias of [cluster.id, cluster.name, cluster.slug]) if (alias) topicAliases.set(normalize(alias), name);
  }
  const topicOf = (story) => {
    const key = normalize(story.topicCluster || story.canonicalTopic || story.topicClusterId);
    return topicAliases.get(key) || key || 'unassigned';
  };
  const candidates = [...list(opportunities).map((s) => ({ ...s, kind: 'opportunity' })), ...storyList.map((s) => ({ ...s, kind: 'article' }))];
  const rows = candidates.map((story, index) => {
    const coverage = storyList.filter((other) => other !== story && !(story.kind === 'article' && other.id === story.id)).map((other) => ({ id: other.id, title: other.title, reasons: overlapReasons(story, other) })).filter((other) => other.reasons.length);
    const topic = topicOf(story);
    const sources = sourceKeys(story);
    const sharedSources = candidates.filter((other) => other !== story && !(other.kind === story.kind && other.id === story.id)).map((other) => ({ id: other.id, title: other.titleWorking || other.title, urls: sourceKeys(other).filter((url) => sources.includes(url)) })).filter((other) => other.urls.length);
    const readiness = assessPackage(story, now);
    const baseScore = score(story.scoreCurrent ?? story.score ?? story.opportunityScore);
    const priorityScore = baseScore === null ? null : Math.max(0, baseScore - (readiness.freshness.needsReview ? 20 : 0) - (coverage.length ? 15 : 0));
    const expired = Boolean(story.expiresAt && Number.isFinite(Date.parse(story.expiresAt)) && Date.parse(story.expiresAt) <= now);
    return {
      id: story.id || `unidentified-${index}`, title: story.titleWorking || story.title || 'Untitled', kind: story.kind,
      category: story.category || 'News', topic, baseScore, priorityScore, coverage, sharedSources,
      relatedCoverageCount: topic === 'unassigned' ? 0 : storyList.filter((other) => topicOf(other) === topic).length,
      readiness, expired,
      recommendation: expired ? 'skip_expired' : coverage.length ? 'review_existing_coverage' : readiness.status === 'needs_review' ? 'complete_package' : 'editor_review',
      url: story.kind === 'article' && story.id ? `article.html?id=${encodeURIComponent(story.id)}` : '',
    };
  }).sort((a, b) => Number(a.expired) - Number(b.expired) || (b.priorityScore ?? -1) - (a.priorityScore ?? -1) || a.id.localeCompare(b.id));
  // Diversify recommendations only. Never suppress the complete queue or auto-reject a topic.
  const eligible = rows.filter((row) => !row.expired && row.baseScore !== null);
  const selected = [];
  const seenTopics = new Set();
  const count = Number.isInteger(limit) ? Math.max(0, Math.min(20, limit)) : 4;
  for (const row of eligible) {
    if (selected.length >= count) break;
    if (row.topic !== 'unassigned' && seenTopics.has(row.topic)) continue;
    selected.push(row); seenTopics.add(row.topic);
  }
  for (const row of eligible) if (selected.length < count && !selected.includes(row)) selected.push(row);
  return {
    version: 'newsroom-portfolio-v4.1', generatedAt: new Date(now).toISOString(), mode: 'advisory',
    scorePolicy: 'Stored opportunity score minus 20 for stale/unknown review date and 15 for existing coverage. Scores do not establish truth or publication eligibility.',
    summary: { candidates: rows.length, readyForEditorReview: rows.filter((row) => row.readiness.status === 'ready_for_editor_review' && !row.expired).length, needsReview: rows.filter((row) => row.readiness.status === 'needs_review').length, coverageOverlap: rows.filter((row) => row.coverage.length).length, sharedSourcePackages: rows.filter((row) => row.sharedSources.length).length, expired: rows.filter((row) => row.expired).length },
    topPicks: selected, queue: rows,
    notes: ['Shared source URLs flag possible source collisions; they do not prove duplicated reporting or independent corroboration.', 'Readiness is a metadata check. Humans must verify accuracy, rights, and the rendered article.', 'This report does not publish articles or change existing publishing permissions.'],
  };
}
module.exports = { buildPortfolio, assessPackage, urlKey };
