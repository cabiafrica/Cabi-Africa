import { Inter } from 'next/font/google';
import { useRouter } from 'next/router';
import Header from './Header';
import Footer from './Footer';
import Head from 'next/head';

const inter = Inter({ subsets: ['latin'] });
const CANONICAL_ORIGIN = 'https://www.cabi.africa';

interface MainLayoutProps {
    children: React.ReactNode;
    title?: string;
    description?: string;
    image?: string;
    imageAlt?: string;
    canonicalPath?: string;
}

export default function MainLayout({
    children,
    title = 'CABI - Transforming Ride-Hailing',
    description = 'Join the Cabi team and start earning on your schedule or ride with comfort.',
    image = '/images/hero-fleet.jpg',
    imageAlt = 'CABI Africa multi-tier mobility fleet including electric Boda, CabiGo, Executive Sedan, and Diplomatic XL Van',
    canonicalPath,
}: MainLayoutProps) {
    const router = useRouter();
    const rawPath = (canonicalPath ?? router.asPath ?? '/').split(/[?#]/)[0] || '/';
    const normalizedPath = rawPath === '/' ? '/' : rawPath.replace(/\/+$/, '');
    const canonicalUrl = `${CANONICAL_ORIGIN}${normalizedPath}`;
    const fullImageUrl = image.startsWith('http') ? image : `${CANONICAL_ORIGIN}${image}`;

    return (
        <>
            <Head>
                <title>{title}</title>
                <meta name="description" content={description} />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <link rel="canonical" href={canonicalUrl} />
                {/* Favicons & Browser Address Bar Icon */}
                <link rel="icon" href="/favicon.ico" sizes="32x32" />
                <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
                <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
                <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
                <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
                <link rel="manifest" href="/site.webmanifest" />
                <meta name="theme-color" content="#D4AF37" />

                {/* OpenGraph Image SEO */}
                <meta property="og:url" content={canonicalUrl} />
                <meta property="og:title" content={title} />
                <meta property="og:description" content={description} />
                <meta property="og:image" content={fullImageUrl} />
                <meta property="og:image:alt" content={imageAlt} />
                <meta property="og:image:width" content="1200" />
                <meta property="og:image:height" content="630" />
                <meta property="og:type" content="website" />

                {/* Twitter Card Image SEO */}
                <meta name="twitter:card" content="summary_large_image" />
                <meta name="twitter:title" content={title} />
                <meta name="twitter:description" content={description} />
                <meta name="twitter:image" content={fullImageUrl} />
                <meta name="twitter:image:alt" content={imageAlt} />
            </Head>
            <div className={`min-h-screen flex flex-col bg-slate-50 dark:bg-[#0a0a0a] text-slate-900 dark:text-white transition-colors duration-300 ${inter.className}`}>
                {/* Accessible Skip Link (Reveals on Tab focus) */}
                <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[200] focus:px-4 focus:py-2.5 focus:bg-brand-yellow focus:text-black focus:font-black focus:text-xs focus:uppercase focus:tracking-wider focus:rounded-xl focus:shadow-2xl focus:outline-none focus:ring-2 focus:ring-black"
                >
                    Skip to main content &darr;
                </a>
                <Header />
                <main id="main-content" className="flex-grow pt-16 md:pt-20">
                    {children}
                </main>
                <Footer />
            </div>
        </>
    );
}
