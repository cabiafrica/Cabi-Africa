import type { GetServerSideProps } from 'next';
import { getPostSummaries } from '@/backend/services/cms';

const CANONICAL_ORIGIN = 'https://www.cabi.africa';

const STATIC_ROUTES: Array<{ path: string; changefreq: string; priority: string }> = [
    { path: '/', changefreq: 'daily', priority: '1.0' },
    { path: '/fleet', changefreq: 'weekly', priority: '0.9' },
    { path: '/about', changefreq: 'monthly', priority: '0.8' },
    { path: '/services', changefreq: 'weekly', priority: '0.9' },
    { path: '/safety', changefreq: 'monthly', priority: '0.8' },
    { path: '/drivers', changefreq: 'weekly', priority: '0.9' },
    { path: '/why-drive', changefreq: 'monthly', priority: '0.8' },
    { path: '/passengers', changefreq: 'weekly', priority: '0.9' },
    { path: '/download', changefreq: 'monthly', priority: '0.8' },
    { path: '/blog', changefreq: 'daily', priority: '0.8' },
    { path: '/faq', changefreq: 'monthly', priority: '0.7' },
    { path: '/help', changefreq: 'monthly', priority: '0.7' },
    { path: '/contact', changefreq: 'monthly', priority: '0.7' },
    { path: '/careers', changefreq: 'weekly', priority: '0.7' },
    { path: '/lost-and-found', changefreq: 'monthly', priority: '0.6' },
    { path: '/referral-program', changefreq: 'monthly', priority: '0.7' },
    { path: '/referral-details', changefreq: 'monthly', priority: '0.6' },
    { path: '/referral-terms', changefreq: 'yearly', priority: '0.5' },
    { path: '/privacy-policy', changefreq: 'yearly', priority: '0.5' },
    { path: '/terms-of-service', changefreq: 'yearly', priority: '0.5' },
];

function escapeXml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function buildSitemapXml(
    blogEntries: Array<{ slug: string; lastmod?: string }>
): string {
    const staticXml = STATIC_ROUTES.map(
        ({ path, changefreq, priority }) => `  <url>
    <loc>${escapeXml(`${CANONICAL_ORIGIN}${path}`)}</loc>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`
    );

    const blogXml = blogEntries.map(({ slug, lastmod }) => {
        const parsedDate = lastmod ? new Date(lastmod) : null;
        const isoDate =
            parsedDate && !Number.isNaN(parsedDate.getTime())
                ? parsedDate.toISOString().split('T')[0]
                : null;
        return `  <url>
    <loc>${escapeXml(`${CANONICAL_ORIGIN}/blog/${encodeURIComponent(slug)}`)}</loc>${
            isoDate ? `\n    <lastmod>${isoDate}</lastmod>` : ''
        }
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`;
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...staticXml, ...blogXml].join('\n')}
</urlset>
`;
}

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
    let blogEntries: Array<{ slug: string; lastmod?: string }> = [];

    try {
        const posts = await getPostSummaries();
        if (Array.isArray(posts)) {
            blogEntries = posts
                .map((post) => ({
                    slug: String(post.slug || post.id || '').trim(),
                    lastmod: post.publishedDate,
                }))
                .filter((entry) => entry.slug.length > 0);
        }
    } catch {
        blogEntries = [];
    }

    const xml = buildSitemapXml(blogEntries);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.write(xml);
    res.end();

    return { props: {} };
};

export default function Sitemap() {
    return null;
}
