import Head from 'next/head';
import Header from '../../components/layout/Header';
import Footer from '../../components/layout/Footer';
import FleetMatrix from '../../components/marketing/FleetMatrix';

export default function FleetPage() {
  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-50 dark:bg-surface-dark text-slate-900 dark:text-white transition-colors duration-300">
      <Head>
        <title>Our Fleet | CABI Africa</title>
        <meta
          name="description"
          content="Explore CABI Africa's flagship fleet tiers—from electric Boda and CabiGo compact to Executive Sedans and Diplomatic XL Airport Vans."
        />
        <link rel="canonical" href="https://www.cabi.africa/fleet" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <Header />

      <main id="main-content" className="flex-grow pt-16 md:pt-20">
        <FleetMatrix />
      </main>

      <Footer />
    </div>
  );
}
