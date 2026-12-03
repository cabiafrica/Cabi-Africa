import Head from 'next/head';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import BookingSection from '../components/marketing/BookingSection';

export default function BookRidePage() {
  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-50 dark:bg-surface-dark text-slate-900 dark:text-white transition-colors duration-300">
      <Head>
        <title>Book a Ride | CABI Africa</title>
        <meta
          name="description"
          content="Book your precision CABI Africa ride online with instant fare estimation, route trajectory preview, and M-Pesa / Airtel Money checkout."
        />
        <meta name="robots" content="noindex, nofollow" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <Header />

      <main id="main-content" className="flex-grow pt-20 md:pt-24">
        <BookingSection />
      </main>

      <Footer />
    </div>
  );
}
