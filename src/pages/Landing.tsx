import Navbar from '@/components/Navbar';
import Hero from '@/components/Hero';
import Features from '@/components/Features';
import Pricing from '@/components/Pricing';
import FAQ from '@/components/FAQ';
import SignupForm from '@/components/SignupForm';
import Footer from '@/components/Footer';

export default function Landing() {
  return (
    <div className="min-h-screen bg-bone font-sans text-coal antialiased">
      <Navbar />
      <main>
        <Hero />
        <Features />
        <Pricing />
        <FAQ />
        <SignupForm />
      </main>
      <Footer />
    </div>
  );
}
