const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPortfolio, assessPackage, urlKey } = require('./newsroom-portfolio');
const now = Date.parse('2026-12-02T18:00:00Z');
const complete = (overrides = {}) => ({
  id: 'article-a', title: 'Lugia expansion', body: ['Original reporting.'], category: 'Cards',
  topicCluster: 'Pokemon', opportunityScore: 90, lastReviewedAt: '2026-12-02T12:00:00Z',
  sourceLinks: [{ url: 'https://pokemon.com/news/lugia' }],
  verification: { status: 'verified', checkedAt: '2026-12-02T12:00:00Z', sourceUrl: 'https://pokemon.com/news/lugia' },
  heroImage: '/assets/lugia.jpg', heroImageSourceUrl: 'https://pokemon.com/press',
  heroImageAlt: 'Lugia card', heroImageCredit: 'The Pokemon Company', heroImageRightsStatus: 'press-asset',
  metaDescription: 'New Lugia cards.', ...overrides,
});
test('complete metadata only qualifies for human review', () => {
  assert.equal(assessPackage(complete(), now).status, 'ready_for_editor_review');
  assert.equal(buildPortfolio({ stories: [complete()], now }).mode, 'advisory');
});
test('confidence and a high score do not substitute for verification or rights', () => {
  const result = assessPackage(complete({ verification: undefined, heroImageRightsStatus: undefined, confidence: 'Official', qaScore: 100 }), now);
  assert.equal(result.status, 'needs_review');
  assert(result.blockers.some((s) => s.includes('claims')));
  assert(result.blockers.some((s) => s.includes('rights')));
});
test('missing, invalid, future, and old dates require review', () => {
  for (const date of [undefined, 'garbage', '2026-12-03', '2026-10-01']) {
    const result = assessPackage(complete({ lastReviewedAt: date, lastUpdated: date, publishedAt: date }), now);
    assert.equal(result.freshness.needsReview, true);
  }
  assert.equal(assessPackage(complete({ verification: { status: 'verified', sourceUrl: 'https://pokemon.com', checkedAt: '2026-11-01' } }), now).status, 'needs_review');
});
test('canonical overlap recommends review of existing coverage, not automatic merging', () => {
  const result = buildPortfolio({ stories: [complete({ targetSearchIntent: 'Lugia release date' })], opportunities: [{ id: 'new', title: 'New Lugia story', primarySearchIntent: 'lugia release date', scoreCurrent: 99 }], now });
  const candidate = result.queue.find((row) => row.id === 'new');
  assert.equal(candidate.coverage[0].id, 'article-a');
  assert.equal(candidate.recommendation, 'review_existing_coverage');
  assert.equal(result.queue.find((row) => row.id === 'article-a').coverage.length, 0);
});
test('shared source normalization retains meaningful query parameters', () => {
  assert.equal(urlKey('https://pokemon.com/news/?utm_source=x#top'), 'https://pokemon.com/news');
  assert.notEqual(urlKey('https://youtube.com/watch?v=a'), urlKey('https://youtube.com/watch?v=b'));
  const result = buildPortfolio({ stories: [complete()], opportunities: [{ id: 'new', sourceLinks: [{ url: 'https://pokemon.com/news/lugia?utm_source=x' }] }], now });
  assert.equal(result.queue.find((row) => row.id === 'new').sharedSources.length, 1);
});
test('top picks diversify known topics and retain every candidate in full queue', () => {
  const opportunities = ['Pokemon', 'Pokemon', 'Xbox', 'Nintendo', 'PC'].map((topic, i) => ({ id: `s${i}`, title: `Story ${i}`, topicCluster: topic, scoreCurrent: 100 - i, lastReviewedAt: '2026-12-02' }));
  const result = buildPortfolio({ opportunities, now });
  assert.deepEqual(result.topPicks.map((s) => s.id), ['s0', 's2', 's3', 's4']);
  assert.equal(result.queue.length, 5);
  assert.equal(buildPortfolio({ opportunities, now, limit: 0 }).topPicks.length, 0);
});
test('expired and unscored candidates remain visible but cannot enter top picks', () => {
  const opportunities = [{ id: 'expired', scoreCurrent: 100, expiresAt: '2026-12-01' }, { id: 'missing' }, { id: 'zero', scoreCurrent: 0 }];
  const result = buildPortfolio({ opportunities, now });
  assert.deepEqual(result.topPicks.map((s) => s.id), ['zero']);
  assert.equal(result.queue.find((s) => s.id === 'missing').baseScore, null);
  assert.equal(result.summary.expired, 1);
});
test('unsafe source and image URLs cannot satisfy readiness', () => {
  const result = assessPackage(complete({ heroImage: 'javascript:alert(1)', sourceLinks: [{ url: 'file:///etc/passwd' }] }), now);
  assert(result.blockers.includes('Attach reporting sources.'));
  assert(result.blockers.includes('Attach a usable hero image.'));
});
test('an approved supporting image does not clear rights for a different hero', () => {
  const story = complete({ heroImageRightsStatus: undefined, media: [{ imageUrl: '/assets/other.jpg', rightsStatus: 'approved' }] });
  assert(assessPackage(story, now).blockers.includes('Confirm hero image display rights.'));
  story.media[0].imageUrl = story.heroImage;
  assert.equal(assessPackage(story, now).status, 'ready_for_editor_review');
});
test('triage does not mutate stored content', () => {
  const stories = [complete()]; const opportunities = [{ id: 'new', existingArticleId: 'article-a' }];
  const before = JSON.stringify({ stories, opportunities });
  buildPortfolio({ stories, opportunities, now });
  assert.equal(JSON.stringify({ stories, opportunities }), before);
});
test('configured cluster IDs and article cluster names share a coverage count', () => {
  const result = buildPortfolio({ stories: [complete({ topicCluster: 'Pokemon' })], opportunities: [{ id: 'new', topicClusterId: 'cluster-pokemon' }], clusters: [{ id: 'cluster-pokemon', name: 'Pokemon' }], now });
  assert.equal(result.queue.find((s) => s.id === 'new').relatedCoverageCount, 1);
});
test('verification must point to a source attached to the story', () => {
  assert.equal(assessPackage(complete({ verification: { status: 'verified', checkedAt: '2026-12-02', sourceUrl: 'https://unrelated.example/news' } }), now).status, 'needs_review');
});
test('dashboard renders blockers and escapes untrusted article titles', async () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const nodes = new Map(['#newsroom-portfolio-summary', '#newsroom-portfolio-picks', '#newsroom-portfolio-queue'].map((key) => [key, {}]));
  const context = vm.createContext({ document: { querySelector: (key) => nodes.get(key) || null }, console });
  vm.runInContext(fs.readFileSync(require('node:path').join(__dirname, '../newsroom.js'), 'utf8'), context);
  const report = buildPortfolio({ opportunities: [{ id: 'x', title: '<img src=x onerror=alert(1)>', score: 99 }], now });
  context.report = report;
  vm.runInContext('renderPortfolio(report)', context);
  assert(nodes.get('#newsroom-portfolio-picks').innerHTML.includes('&lt;img'));
  assert(!nodes.get('#newsroom-portfolio-picks').innerHTML.includes('<img'));
  assert(nodes.get('#newsroom-portfolio-queue').innerHTML.includes('Attach reporting sources.'));
});
test('ops endpoint serves portfolio and newsroom page includes dashboard', async () => {
  const { server } = require('../server');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${base}/api/newsroom/ops`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.portfolio.version, 'newsroom-portfolio-v4.1');
    assert.equal(data.portfolio.topPicks.length, 4);
    assert(data.portfolio.queue.length >= 32);
    const page = await (await fetch(`${base}/newsroom.html`)).text();
    assert(page.includes('newsroom-portfolio-title'));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
